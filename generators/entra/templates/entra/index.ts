import { getClientToken, RoleAssignment } from "@pulumi/azure-native/authorization";
import { Group, getUser } from "@pulumi/azuread";
import { log } from "@pulumi/pulumi";

import { getConfig } from "./config";
import { checkAssignableRole, checkRole, getRoleDefinition, RBAC_ADMINISTRATOR } from "./roles";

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

  const subscription = `/subscriptions/${config.subscriptionId}`;
  const scope = `${subscription}/resourceGroups/${config.resourceGroupName}`;

  // Every role is read from Azure and checked before anything is declared.
  const { token } = await getClientToken();
  const roleAssignments = await Promise.all(
    config.roleAssignments.map(async ({ role, assignableRoles = [] }) => {
      if (role === RBAC_ADMINISTRATOR && assignableRoles.length === 0) {
        throw new Error(`"${role}" needs assignableRoles, otherwise it can give any role, Owner included`);
      }

      const definition = await getRoleDefinition(role, scope, token);
      const assignableDefinitions = await Promise.all(
        assignableRoles.map((name) => getRoleDefinition(name, scope, token)),
      );

      checkRole(definition);
      assignableDefinitions.forEach(checkAssignableRole);

      return { assignableRoleIds: assignableDefinitions.map(({ name }) => name), role, roleId: definition.name };
    }),
  );

  const { group: groupConfig } = config;
  const { displayName } = groupConfig;

  const findUsers = (emails: string[]) =>
    Promise.all(emails.map(async (email) => ({ email, objectId: await findUserId(email) })));
  const [members, owners] = await Promise.all([findUsers(groupConfig.members ?? []), findUsers(groupConfig.owners ?? [])]);

  const memberIds = members.flatMap(({ objectId }) => (objectId ? [objectId] : []));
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

  for (const { assignableRoleIds, role, roleId } of roleAssignments) {
    new RoleAssignment(
      `${displayName}-${role}`,
      {
        principalId: group.objectId,
        principalType: "Group",
        roleDefinitionId: `${subscription}/providers/Microsoft.Authorization/roleDefinitions/${roleId}`,
        scope,
        ...(assignableRoleIds.length > 0 && {
          condition: delegationCondition(assignableRoleIds),
          conditionVersion: "2.0",
        }),
      },
      options,
    );
  }

  const unknownEmails = new Set([...owners, ...members].filter(({ objectId }) => !objectId).map(({ email }) => email));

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
