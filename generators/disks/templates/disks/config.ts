import { Config, getOrganization, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";
import { getResourceGroupOutput } from "@pulumi/azure-native/resources";

const DEFAULT_DISK_SIZE = 100;

export const getConfig = async () => {
  const stackConfig = new Config();

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const count = stackConfig.getNumber("count") ?? 1;
  const rawSizes = stackConfig.getObject<number | number[]>("diskSizesGb");

  // A single number sizes every disk. A list sizes each disk at its position: a shorter list leaves
  // the other disks at the default size, and the sizes past `count` are ignored.
  const diskSizesGb = Array.from({ length: count }, (_, i) => {
    if (rawSizes === undefined) { return DEFAULT_DISK_SIZE; }
    if (typeof rawSizes === "number") { return rawSizes; }
    return rawSizes[i] ?? DEFAULT_DISK_SIZE;
  });

  return {
    count,
    // A disk with no entry here is named by Pulumi: its Pulumi name, plus a random suffix.
    diskNames: stackConfig.getObject<string[]>("diskName") ?? [],
    diskSizesGb,
    location: stackConfig.get("location")
      ?? getResourceGroupOutput({ resourceGroupName }).apply(rg => rg.location),
    name: stackConfig.get("name") || getStack(),
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    sku: stackConfig.get("sku") || "Premium_LRS",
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
