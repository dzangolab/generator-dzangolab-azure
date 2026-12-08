import { getResourceGroupOutput } from "@pulumi/azure-native/resources";
import { Config, getOrganization, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";

export const getConfig = async () => {
  const stackConfig = new Config();

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  return {
    location: stackConfig.get("location")
      || getResourceGroupOutput({ resourceGroupName }).apply((resourceGroup) => resourceGroup.location),
    name: stackConfig.get("name") || getStack(),
    privateSubnetPrefixes: stackConfig.getObject<string[]>("privateSubnetPrefixes")
      || ["10.0.0.0/19", "10.0.64.0/19", "10.0.128.0/19"],
    protect: stackConfig.getBoolean("protect"),
    publicSubnetPrefixes: stackConfig.getObject<string[]>("publicSubnetPrefixes")
      || ["10.0.32.0/21", "10.0.96.0/21", "10.0.160.0/21"],
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    sshPort: stackConfig.getNumber("sshPort"),
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    virtualNetworkName: stackConfig.get("virtualNetworkName"),
    vnetAddressPrefix: stackConfig.get("vnetAddressPrefix") || "10.0.0.0/16",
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

async function getOutputs<T = string>(settingName: string, defaultOutputNames: string[]): Promise<T[] | undefined> {
  const reference = new Config().get(settingName);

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
