import { Config, getOrganization, getProject, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";

export const getConfig = async () => {
  const stackConfig = new Config();

  // The project's prefix: the part of its name before the first hyphen, as `acme` in `acme-load-balancer`.
  const prefix = getProject().split("-")[0];

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const [location, privateSubnetIds] = (await getOutputs<unknown>(
    "vnetStack",
    ["location", "privateSubnetIds"],
    `${prefix}-vnet`
  )) as [string, string[]];

  const [publicIpId] = (await getOutputs("staticIpStack", ["id"], `${prefix}-static-ip`)) as [string];

  return {
    // Only a swarm with managers or workers needs it: they join the swarm through it.
    enableInternalLb: stackConfig.getBoolean("enableInternalLb") ?? false,
    loadBalancerName: stackConfig.get("loadBalancerName"),
    location,
    name: stackConfig.get("name") || getStack(),
    ports: stackConfig.getObject<number[]>("ports") ?? [80, 443],
    privateSubnetId: privateSubnetIds[0],
    protect: stackConfig.getBoolean("protect"),
    publicIpId,
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
  };
};

const SELF_MANAGED_BACKEND_ORGANIZATION = "organization";

const stackReferences: { [stackName: string]: StackReference } = {};

function getValue<T>(outputDetails: StackReferenceOutputDetails, outputName: string): T {
  const value = outputDetails.value ?? outputDetails.secretValue;

  if (value === undefined) {
    throw new Error(`${outputName} has no value`);
  }

  return value;
}

async function getOutputs<T = string>(
  settingName: string,
  defaultOutputNames: string[],
  defaultReference?: string
): Promise<T[] | undefined> {
  const reference = new Config().get(settingName) ?? defaultReference;

  if (!reference) {
    return undefined;
  }

  const [stackPath, outputNamesSetting] = reference.split(":");
  const outputNames = outputNamesSetting ? outputNamesSetting.split(",") : defaultOutputNames;
  const stackName = toStackName(stackPath);

  stackReferences[stackName] ??= new StackReference(stackName);

  return Promise.all(
    outputNames.map(async (outputName) =>
      getValue<T>(await stackReferences[stackName].getOutputDetails(outputName), `${stackName}:${outputName}`)
    )
  );
}

function toStackName(stackPath: string): string {
  const organization = getOrganization();
  const parts = stackPath.split("/");

  switch (parts.length) {
    case 1:
      return `${organization}/${stackPath}/${getStack()}`;
    case 2:
      return organization === SELF_MANAGED_BACKEND_ORGANIZATION
        ? `${organization}/${stackPath}`
        : `${stackPath}/${getStack()}`;
    case 3:
      return stackPath;
    default:
      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);
  }
}
