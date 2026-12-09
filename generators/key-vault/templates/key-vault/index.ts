import { RoleAssignment } from "@pulumi/azure-native/authorization";
import { Vault } from "@pulumi/azure-native/keyvault";
import { getGroup, getUser } from "@pulumi/azuread";

import { getConfig } from "./config";

// The built-in role Key Vault Administrator.
const KEY_VAULT_ADMINISTRATOR_ROLE_ID = "00482a5a-887f-4fb3-b363-3b7fe8e74483";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const vault = new Vault(
    config.name,
    {
      ...(config.vaultName && { vaultName: config.vaultName }),
      location: config.location,
      properties: {
        enableRbacAuthorization: true,
        enableSoftDelete: config.enableSoftDelete,
        sku: { family: "A", name: "standard" },
        softDeleteRetentionInDays: config.softDeleteRetentionInDays,
        tenantId: config.tenantId,
      },
      resourceGroupName: config.resourceGroupName,
      tags: config.tags,
    },
    options
  );

  const roleDefinitionId =
    `/subscriptions/${config.subscriptionId}/providers/Microsoft.Authorization/roleDefinitions/${KEY_VAULT_ADMINISTRATOR_ROLE_ID}`;

  // getUser and getGroup fail when Entra has no such user or group, and so does the project.
  for (const userPrincipalName of config.adminUsers) {
    const user = await getUser({ userPrincipalName });

    new RoleAssignment(
      `${config.name}-kv-admin-${userPrincipalName}`,
      { principalId: user.objectId, principalType: "User", roleDefinitionId, scope: vault.id },
      options
    );
  }

  for (const displayName of config.adminGroups) {
    const group = await getGroup({ displayName });

    new RoleAssignment(
      `${config.name}-kv-admin-group-${displayName}`,
      { principalId: group.objectId, principalType: "Group", roleDefinitionId, scope: vault.id },
      options
    );
  }

  return {
    id: vault.id,
    uri: vault.properties.vaultUri,
    vaultName: vault.name,
  };
};
