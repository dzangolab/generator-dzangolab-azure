import { RoleAssignment } from "@pulumi/azure-native/authorization";
import { DirectoryRoleAssignment, Group, getUser } from "@pulumi/azuread";
import { log } from "@pulumi/pulumi";

import { getConfig } from "./config";

// Azure built-in role definition IDs
const AZURE_ROLES: Record<string, string> = {
  "Contributor": "b24988ac-6180-42a0-ab88-20f7382dd24c",
  "Key Vault Administrator": "00482a5a-887f-4fb3-b363-3b7fe8e74483",
  "Key Vault Crypto Officer": "14b46e9e-c2b7-41b4-b07b-48a6ebf60603",
  "Key Vault Secrets Officer": "b86a8fe4-44ce-4948-aee5-eccb2c155cd7",
  "Key Vault Secrets User": "4633458b-17de-408a-b874-0445c86b69e6",
  "Role Based Access Control Administrator": "f58310d9-a9f6-439a-9e8d-f62e7b41a168",
  "Storage Blob Data Contributor": "ba92f5b4-2d11-453d-a403-e96b0029c9fe",
};

// Entra directory role template IDs
const DIRECTORY_ROLES: Record<string, string> = {
  "Directory Readers": "88d8e3e3-8f55-4a1e-953a-9b9898b8876b",
  "Groups Administrator": "fdd7a751-b60b-444a-984c-02652fe8fa1c",
};

const lookup = (table: Record<string, string>, name: string): string => {
  if (!table[name]) {
    throw new Error(`Unknown role "${name}". Use one of: ${Object.keys(table).join(", ")}`);
  }

  return table[name];
};

// The Entra provider's two messages for an email with no user. Any other failure, such as a refused sign-in or a
// missing program, must stop the project: skipping the email would remove that person from the group.
const NO_USER_MESSAGE = /User with UPN .* was not found|User not found with mail/;

// The user principal name first, then the mail address, which finds guest accounts.
const findUserId = async (email: string): Promise<string | undefined> => {
  for (const query of [{ userPrincipalName: email }, { mail: email }]) {
    try {
      return (await getUser(query)).objectId;
    } catch (error) {
      if (!NO_USER_MESSAGE.test((error as Error).message)) {
        throw error;
      }
    }
  }

  return undefined;
};

// Limits a Role Based Access Control Administrator to assigning and removing the given roles
const delegationCondition = (roleIds: string[]): string => {
  const ids = roleIds.join(", ");

  return [
    `((!(ActionMatches{'Microsoft.Authorization/roleAssignments/write'})) OR (@Request[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${ids}}))`,
    `((!(ActionMatches{'Microsoft.Authorization/roleAssignments/delete'})) OR (@Resource[Microsoft.Authorization/roleAssignments:RoleDefinitionId] ForAnyOfAnyValues:GuidEquals {${ids}}))`,
  ].join(" AND ");
};

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  // Every role name is checked before anything is declared.
  const directoryRoles = config.directoryRoles.map((role) => ({ role, roleId: lookup(DIRECTORY_ROLES, role) }));
  const roleAssignments = config.roleAssignments.map(({ role, assignableRoles }) => {
    const roleId = lookup(AZURE_ROLES, role);

    if (role === "Role Based Access Control Administrator" && !assignableRoles?.length) {
      throw new Error(`"${role}" needs assignableRoles, otherwise it can give any role, Owner included`);
    }

    return { assignableRoleIds: assignableRoles?.map((name) => lookup(AZURE_ROLES, name)), role, roleId };
  });

  const { group: groupConfig } = config;
  const { displayName } = groupConfig;

  const findUsers = (emails: string[]) =>
    Promise.all(emails.map(async (email) => ({ email, objectId: await findUserId(email) })));
  const [users, owners] = await Promise.all([findUsers(groupConfig.members ?? []), findUsers(groupConfig.owners ?? [])]);

  const memberIds = users.flatMap(({ objectId }) => (objectId ? [objectId] : []));
  const ownerIds = owners.flatMap(({ objectId }) => (objectId ? [objectId] : []));

  const group = new Group(
    displayName,
    {
      displayName,
      mailEnabled: false,
      mailNickname: groupConfig.mailNickname ?? displayName,
      securityEnabled: true,
      ...(memberIds.length > 0 && { members: memberIds }),
      ...(ownerIds.length > 0 && { owners: ownerIds }),
    },
    { ...options, ...(groupConfig.objectId && { import: `/groups/${groupConfig.objectId}` }) },
  );

  if (config.resourceGroupName) {
    const subscription = `/subscriptions/${config.subscriptionId}`;

    for (const { assignableRoleIds, role, roleId } of roleAssignments) {
      new RoleAssignment(
        `${displayName}-${role}`,
        {
          principalId: group.objectId,
          principalType: "Group",
          roleDefinitionId: `${subscription}/providers/Microsoft.Authorization/roleDefinitions/${roleId}`,
          scope: `${subscription}/resourceGroups/${config.resourceGroupName}`,
          ...(assignableRoleIds?.length && {
            condition: delegationCondition(assignableRoleIds),
            conditionVersion: "2.0",
          }),
        },
        options,
      );
    }
  } else if (roleAssignments.length > 0) {
    log.warn("roleAssignments is ignored: set resourceGroupName or resourceGroupStack to give the group its roles.");
  }

  // Given to each member: only a role-assignable group can hold directory roles.
  for (const { email, objectId } of users) {
    if (!objectId) {
      continue;
    }

    for (const { role, roleId } of directoryRoles) {
      const importId = config.importDirectoryRoleAssignments[`${email}/${role}`];

      new DirectoryRoleAssignment(
        `${displayName}-${role}-${email}`,
        { principalObjectId: objectId, roleId },
        { ...options, ...(importId && { import: importId }) },
      );
    }
  }

  const unknownEmails = new Set([...owners, ...users].filter(({ objectId }) => !objectId).map(({ email }) => email));

  for (const email of unknownEmails) {
    log.error(`No user has the email ${email}. Create the account or correct the email, then run pulumi up again.`);
  }

  return {
    group: {
      displayName: group.displayName,
      objectId: group.objectId,
    },
    roleAssignments: config.roleAssignments,
  };
};
