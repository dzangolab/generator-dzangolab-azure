import { getClientConfig } from "@pulumi/azure-native/authorization";
import { LoadBalancer } from "@pulumi/azure-native/network";
import { interpolate } from "@pulumi/pulumi";
import type { Input } from "@pulumi/pulumi";
import { RandomString } from "@pulumi/random";

import { getConfig } from "./config";

const FRONTEND_NAME = "frontend";

// The management port of Docker swarm: only the managers, the leader included, listen on it.
const SWARM_JOIN_PORT = 2377;

type LoadBalancerParts = {
  backendPoolName: string;
  frontend: {
    privateIPAllocationMethod?: string;
    publicIPAddress?: { id: Input<string> };
    subnet?: { id: Input<string> };
  };
  ports: number[];
  probeName: string;
  probePort: number;
};

export = async () => {
  const config = await getConfig();
  const { subscriptionId } = await getClientConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  // Each load balancer has one frontend, one backend pool and one probe, declared in the load balancer itself.
  // Its rules refer to them by their Azure resource IDs, which hold the load balancer's name.
  const createLoadBalancer = (
    pulumiName: string,
    loadBalancerName: Input<string>,
    { backendPoolName, frontend, ports, probeName, probePort }: LoadBalancerParts
  ) => {
    const partId = (type: string, name: string) =>
      interpolate`/subscriptions/${subscriptionId}/resourceGroups/${config.resourceGroupName}/providers/Microsoft.Network/loadBalancers/${loadBalancerName}/${type}/${name}`;

    const loadBalancer = new LoadBalancer(
      pulumiName,
      {
        backendAddressPools: [{ name: backendPoolName }],
        frontendIPConfigurations: [{ name: FRONTEND_NAME, ...frontend }],
        loadBalancerName,
        loadBalancingRules: ports.map((port) => ({
          backendAddressPool: { id: partId("backendAddressPools", backendPoolName) },
          backendPort: port,
          enableFloatingIP: false,
          frontendIPConfiguration: { id: partId("frontendIPConfigurations", FRONTEND_NAME) },
          frontendPort: port,
          idleTimeoutInMinutes: 4,
          name: `port-${port}`,
          probe: { id: partId("probes", probeName) },
          protocol: "Tcp",
        })),
        location: config.location,
        probes: [{ intervalInSeconds: 15, name: probeName, numberOfProbes: 2, port: probePort, protocol: "Tcp" }],
        resourceGroupName: config.resourceGroupName,
        sku: { name: "Standard" },
        tags: config.tags,
      },
      options
    );

    return { backendAddressPoolId: partId("backendAddressPools", backendPoolName), loadBalancer };
  };

  // The rules need the name before the load balancer exists, so the random suffix is drawn here rather than by Pulumi.
  const publicLoadBalancerName = config.loadBalancerName
    ?? interpolate`${config.name}${new RandomString(
      `${config.name}-suffix`,
      { length: 8, lower: true, numeric: true, special: false, upper: false },
      options
    ).result}`;

  const publicLb = createLoadBalancer(config.name, publicLoadBalancerName, {
    backendPoolName: "swarm",
    frontend: { publicIPAddress: { id: config.publicIpId } },
    ports: config.ports,
    probeName: "http",
    // Always port 80, whatever the ports: a node that doesn't listen on it gets no traffic on any port.
    probePort: 80,
  });

  const internalLoadBalancerName = `${config.name}-internal-lb`;

  const internalLb = config.enableInternalLb
    ? createLoadBalancer(internalLoadBalancerName, internalLoadBalancerName, {
        backendPoolName: "swarm-internal",
        frontend: { privateIPAllocationMethod: "Dynamic", subnet: { id: config.privateSubnetId } },
        ports: [SWARM_JOIN_PORT],
        probeName: "swarm-join",
        probePort: SWARM_JOIN_PORT,
      })
    : undefined;

  return {
    backendAddressPoolId: publicLb.backendAddressPoolId,
    ...(internalLb && {
      internalLbBackendAddressPoolId: internalLb.backendAddressPoolId,
      internalLbId: internalLb.loadBalancer.id,
      internalLbPrivateIp: internalLb.loadBalancer.frontendIPConfigurations.apply(
        (frontends) => frontends![0].privateIPAddress!
      ),
    }),
    lbId: publicLb.loadBalancer.id,
    loadBalancerName: publicLb.loadBalancer.name,
    publicIpId: config.publicIpId,
  };
};
