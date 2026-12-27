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

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  const roleAssignments = stackConfig.getObject<RoleAssignmentConfig[]>("roleAssignments") ?? [];

  // Without roles to give on it, the resource group may not exist yet.
  if (!resourceGroupName && roleAssignments.length > 0) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const group = stackConfig.requireObject<GroupConfig>("group");

  // The setting's former name: ignoring it would leave the group without its members.
  if ("users" in group) {
    throw new Error("group.users is now group.members: rename it in the stack config");
  }

  return {
    group,
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    roleAssignments,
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
