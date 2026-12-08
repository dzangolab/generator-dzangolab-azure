import { NatGateway, NetworkSecurityGroup, PublicIPAddress, Subnet, VirtualNetwork } from "@pulumi/azure-native/network";
import { output } from "@pulumi/pulumi";
import type { Input } from "@pulumi/pulumi";
import { RandomInteger } from "@pulumi/random";

import { getConfig } from "./config";

const ANY = "*";
const INTERNET = "Internet";

type SecurityRule = {
  access?: "Allow" | "Deny";
  direction: "Inbound" | "Outbound";
  name: string;
  port: Input<string>;
  priority: number;
  protocol: typeof ANY | "Tcp" | "Udp";
  remoteAddress: Input<string>;
};

const SHARED_RULES: SecurityRule[] = [
  { direction: "Outbound", name: "allow-dns-tcp-out", port: "53", priority: 100, protocol: "Tcp", remoteAddress: ANY },
  { direction: "Outbound", name: "allow-dns-udp-out", port: "53", priority: 110, protocol: "Udp", remoteAddress: ANY },
  { direction: "Outbound", name: "allow-http-out", port: "80", priority: 130, protocol: "Tcp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-https-out", port: "443", priority: 140, protocol: "Tcp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-wg-out", port: "51820", priority: 150, protocol: "Udp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-stun-out", port: "3478", priority: 160, protocol: "Udp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-smtp-out-465", port: "465", priority: 170, protocol: "Tcp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-smtp-out-587", port: "587", priority: 180, protocol: "Tcp", remoteAddress: INTERNET },
  { direction: "Outbound", name: "allow-smtp-out-2465", port: "2465", priority: 190, protocol: "Tcp", remoteAddress: INTERNET },
  { access: "Deny", direction: "Outbound", name: "deny-internet-out", port: ANY, priority: 4000, protocol: ANY, remoteAddress: INTERNET },
  { direction: "Inbound", name: "allow-netbird-in", port: "51820", priority: 200, protocol: "Udp", remoteAddress: INTERNET },
];

const toAzureSecurityRule = ({ access = "Allow", direction, name, port, priority, protocol, remoteAddress }: SecurityRule) => ({
  access,
  destinationAddressPrefix: direction === "Inbound" ? ANY : remoteAddress,
  destinationPortRange: port,
  direction,
  name,
  priority,
  protocol,
  sourceAddressPrefix: direction === "Inbound" ? remoteAddress : ANY,
  sourcePortRange: ANY,
});

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const vnet = new VirtualNetwork(
    config.name,
    {
      ...(config.virtualNetworkName && { virtualNetworkName: config.virtualNetworkName }),
      addressSpace: { addressPrefixes: [config.vnetAddressPrefix] },
      location: config.location,
      resourceGroupName: config.resourceGroupName,
      tags: config.tags,
    },
    options
  );

  // From 1024 to 49151: not a well-known port (0 to 1023), and not an ephemeral one (49152 to 65535).
  const sshPort = config.sshPort ?? new RandomInteger(`${config.name}-ssh-port`, { max: 49151, min: 1024 }, options).result;

  const publicRules: SecurityRule[] = [
    { direction: "Inbound", name: "http", port: "80", priority: 100, protocol: "Tcp", remoteAddress: INTERNET },
    { direction: "Inbound", name: "https", port: "443", priority: 110, protocol: "Tcp", remoteAddress: INTERNET },
    { direction: "Inbound", name: "ssh", port: output(sshPort).apply(String), priority: 120, protocol: "Tcp", remoteAddress: INTERNET },
  ];

  const privateRules: SecurityRule[] = [
    { direction: "Inbound", name: "allow-vnet-inbound", port: ANY, priority: 100, protocol: ANY, remoteAddress: config.vnetAddressPrefix },
    { direction: "Inbound", name: "allow-http-in", port: "80", priority: 110, protocol: "Tcp", remoteAddress: INTERNET },
    { direction: "Inbound", name: "allow-https-in", port: "443", priority: 120, protocol: "Tcp", remoteAddress: INTERNET },
  ];

  const createNetworkSecurityGroup = (networkSecurityGroupName: string, rules: SecurityRule[]) =>
    new NetworkSecurityGroup(
      networkSecurityGroupName,
      {
        location: config.location,
        networkSecurityGroupName,
        resourceGroupName: config.resourceGroupName,
        securityRules: [...rules, ...SHARED_RULES].map(toAzureSecurityRule),
        tags: config.tags,
      },
      options
    );

  const publicNetworkSecurityGroup = createNetworkSecurityGroup(`${config.name}-public-nsg`, publicRules);
  const privateNetworkSecurityGroup = createNetworkSecurityGroup(`${config.name}-private-nsg`, privateRules);

  const natPublicIp = new PublicIPAddress(
    `${config.name}-nat-ip`,
    {
      location: config.location,
      publicIPAllocationMethod: "Static",
      publicIpAddressName: `${config.name}-nat-ip`,
      resourceGroupName: config.resourceGroupName,
      sku: { name: "Standard" },
      tags: config.tags,
    },
    options
  );

  const natGateway = new NatGateway(
    `${config.name}-nat`,
    {
      location: config.location,
      natGatewayName: `${config.name}-nat`,
      publicIpAddresses: [{ id: natPublicIp.id }],
      resourceGroupName: config.resourceGroupName,
      sku: { name: "Standard" },
      tags: config.tags,
    },
    options
  );

  const createSubnets = (
    kind: "private" | "public",
    addressPrefixes: string[],
    networkSecurityGroup: NetworkSecurityGroup,
    natGateway?: NatGateway
  ) =>
    addressPrefixes.map((addressPrefix, index) => {
      const subnetName = `${config.name}-${kind}-${index + 1}`;

      return new Subnet(
        subnetName,
        {
          ...(natGateway && { natGateway: { id: natGateway.id } }),
          addressPrefix,
          networkSecurityGroup: { id: networkSecurityGroup.id },
          resourceGroupName: config.resourceGroupName,
          subnetName,
          virtualNetworkName: vnet.name,
        },
        { ...options, parent: vnet }
      );
    });

  const privateSubnets = createSubnets("private", config.privateSubnetPrefixes, privateNetworkSecurityGroup, natGateway);
  const publicSubnets = createSubnets("public", config.publicSubnetPrefixes, publicNetworkSecurityGroup);

  return {
    location: vnet.location,
    natPublicIp: natPublicIp.ipAddress,
    privateNetworkSecurityGroupId: privateNetworkSecurityGroup.id,
    privateSubnetIds: privateSubnets.map((subnet) => subnet.id),
    publicNetworkSecurityGroupId: publicNetworkSecurityGroup.id,
    publicSubnetIds: publicSubnets.map((subnet) => subnet.id),
    sshPort: output(sshPort),
    virtualNetworkName: vnet.name,
    vnetId: vnet.id,
  };
};
