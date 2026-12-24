import { getClientConfig } from "@pulumi/azure-native/authorization";
import { Config, getOrganization, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";

export type GroupConfig = {
  displayName: string;
  members?: string[];
  mailNickname?: string;
  // Object ID of an existing group to import
  objectId?: string;
  owners?: string[];
};

export type RoleAssignmentConfig = {
  role: string;
  // For "Role Based Access Control Administrator": the only roles the members may assign or remove
  assignableRoles?: string[];
};

export const getConfig = async () => {
  const stackConfig = new Config();
  const clientConfig = await getClientConfig();

  const resourceGroupNameSetting = stackConfig.get("resourceGroupName");
  const [resourceGroupNameOutput] = resourceGroupNameSetting
    ? []
    : ((await getOutputs("resourceGroupStack", ["resourceGroupName"])) ?? []);

  return {
    directoryRoles: stackConfig.getObject<string[]>("directoryRoles") ?? ["Directory Readers"],
    group: stackConfig.requireObject<GroupConfig>("group"),
    // "<email>/<directory role>" to the ID of an existing assignment to import
    importDirectoryRoleAssignments: stackConfig.getObject<Record<string, string>>("importDirectoryRoleAssignments") ?? {},
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName: resourceGroupNameSetting ?? resourceGroupNameOutput,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    roleAssignments: stackConfig.getObject<RoleAssignmentConfig[]>("roleAssignments") ?? [],
    subscriptionId: clientConfig.subscriptionId,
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
