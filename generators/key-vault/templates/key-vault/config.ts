import { getClientConfig } from "@pulumi/azure-native/authorization";
import { Config, getOrganization, getProject, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";

export const getConfig = async () => {
  const stackConfig = new Config();
  const clientConfig = await getClientConfig();

  const prefix = getProject().split("-")[0];

  const resourceGroupNameSetting = stackConfig.get("resourceGroupName");
  const locationSetting = stackConfig.get("location");

  const [resourceGroupNameOutput, locationOutput] =
    resourceGroupNameSetting && locationSetting
      ? []
      : ((await getOutputs("resourceGroupStack", ["resourceGroupName", "location"])) ?? []);

  const resourceGroupName = resourceGroupNameSetting ?? resourceGroupNameOutput;
  const location = locationSetting ?? locationOutput;

  if (!resourceGroupName || !location) {
    throw new Error(
      "Set resourceGroupName and location, or resourceGroupStack to the stack of the resource group project",
    );
  }

  return {
    adminGroups: stackConfig.getObject<string[]>("adminGroups") ?? [prefix],
    adminUsers: stackConfig.getObject<string[]>("adminUsers") ?? [],
    enableSoftDelete: stackConfig.getBoolean("enableSoftDelete") ?? true,
    location,
    name: stackConfig.get("name") || getStack(),
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    softDeleteRetentionInDays: stackConfig.getNumber("softDeleteRetentionInDays") ?? 30,
    subscriptionId: clientConfig.subscriptionId,
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    tenantId: clientConfig.tenantId,
    vaultName: stackConfig.get("vaultName"),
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
