import { Provider } from "@pulumi/azure-native";
import { ManagementLockByScope, RoleAssignment } from "@pulumi/azure-native/authorization";
import { Key, Vault } from "@pulumi/azure-native/keyvault";
import { getResourceGroup } from "@pulumi/azure-native/resources";
import { BlobContainer, BlobServiceProperties, StorageAccount } from "@pulumi/azure-native/storage";
import { Group, getUser, Provider as EntraProvider } from "@pulumi/azuread";
import { local } from "@pulumi/command";
import { Input, interpolate, Output, Resource } from "@pulumi/pulumi";

import { getConfig, UsersGroupConfig } from "./config";

// The built-in roles given to the backend's groups.
const KEY_VAULT_CRYPTO_USER_ROLE_ID = "12338af0-0e69-4776-bea7-57ae8d297424";
const STORAGE_BLOB_DATA_CONTRIBUTOR_ROLE_ID = "ba92f5b4-2d11-453d-a403-e96b0029c9fe";

// Run when the container is deleted: refuses to delete a container that holds state, unless
// forceDestroy is true. Lists the blobs with the storage account's key, which whoever runs the
// project can read, since they have no data-plane role.
const CONTAINER_DELETION_CHECK = `
if [ "$FORCE_DESTROY" = "true" ]; then
  exit 0
fi

blobs=$(az storage blob list --subscription "$SUBSCRIPTION_ID" --account-name "$ACCOUNT_NAME" \\
  --container-name "$CONTAINER_NAME" --auth-mode key --num-results 1 --query "[].name" --output tsv) || exit 1

if [ -n "$blobs" ]; then
  echo "The container $CONTAINER_NAME holds state: set forceDestroy to true and run pulumi up before deleting it" >&2
  exit 1
fi
`;

export = async () => {
  const config = await getConfig();

  const provider = new Provider("azure", {
    subscriptionId: config.subscriptionId,
    tenantId: config.tenantId,
  });

  await checkResourceGroup(config.resourceGroupName, provider);

  // Declares the group only once every email is found, before any other resource.
  const createUsersGroup = async ({ displayName, members = [], owners = [] }: UsersGroupConfig) => {
    const entraProvider = new EntraProvider("entra", { tenantId: config.tenantId });
    const [memberIds, ownerIds] = await Promise.all([
      findUserIds(members, entraProvider),
      findUserIds(owners, entraProvider),
    ]);

    return new Group(
      `${config.name}-backend-users`,
      {
        displayName,
        securityEnabled: true,
        ...(memberIds.length > 0 && { members: memberIds }),
        ...(ownerIds.length > 0 && { owners: ownerIds }),
      },
      { protect: config.protect, provider: entraProvider, retainOnDelete: config.retainOnDelete }
    );
  };

  const usersGroup = config.usersGroup && (await createUsersGroup(config.usersGroup));

  const options = {
    protect: config.protect,
    provider,
    retainOnDelete: config.retainOnDelete,
  };

  // `name` ends the names of the group's role assignments: an object ID, or "users" for the project's own group.
  const groups: { name: string; principalId: Input<string> }[] = [
    ...config.groups.map((objectId) => ({ name: objectId, principalId: objectId })),
    ...(usersGroup ? [{ name: "users", principalId: usersGroup.objectId }] : []),
  ];

  const roleDefinitionId = (roleId: string) =>
    `/subscriptions/${config.subscriptionId}/providers/Microsoft.Authorization/roleDefinitions/${roleId}`;

  const storageAccount = new StorageAccount(
    config.name,
    {
      accountName: config.storageAccountName,
      allowBlobPublicAccess: false,
      kind: "StorageV2",
      location: config.location,
      minimumTlsVersion: "TLS1_2",
      resourceGroupName: config.resourceGroupName,
      sku: { name: "Standard_LRS" },
    },
    options
  );

  const blobServiceProperties = new BlobServiceProperties(
    config.name,
    {
      accountName: storageAccount.name,
      blobServicesName: "default",
      containerDeleteRetentionPolicy: { days: config.containerDeleteRetentionDays, enabled: true },
      deleteRetentionPolicy: { days: config.blobDeleteRetentionDays, enabled: true },
      resourceGroupName: config.resourceGroupName,
    },
    options
  );

  const container = new BlobContainer(
    config.name,
    {
      containerName: config.containerName,
      accountName: storageAccount.name,
      publicAccess: "None",
      resourceGroupName: config.resourceGroupName,
    },
    { ...options, dependsOn: [blobServiceProperties] }
  );

  const containerRoleAssignments = groups.map(
    ({ name, principalId }) =>
      new RoleAssignment(
        `${config.name}-backend-${name}`,
        {
          principalId,
          principalType: "Group",
          roleDefinitionId: roleDefinitionId(STORAGE_BLOB_DATA_CONTRIBUTOR_ROLE_ID),
          scope: container.id,
        },
        options
      )
  );

  // Depends on the container and its role assignments, so that it is deleted before them.
  const lock = config.lock
    ? new ManagementLockByScope(
        `${config.name}-backend-lock`,
        {
          level: "CanNotDelete",
          lockName: `${config.name}-backend-lock`,
          notes: "Pulumi backend: deleting the storage account deletes the state of every stack stored in it",
          scope: storageAccount.id,
        },
        { ...options, dependsOn: [container, ...containerRoleAssignments] }
      )
    : undefined;

  // No Azure resource: checks the container when it is deleted, before the lock and the container.
  new local.Command(
    `${config.name}-backend-container-check`,
    {
      delete: CONTAINER_DELETION_CHECK,
      environment: {
        ACCOUNT_NAME: storageAccount.name,
        CONTAINER_NAME: container.name,
        FORCE_DESTROY: String(config.forceDestroy),
        SUBSCRIPTION_ID: config.subscriptionId,
      },
    },
    {
      dependsOn: [container, ...(lock ? [lock] : [])] as Resource[],
      protect: config.protect,
      retainOnDelete: config.retainOnDelete,
    }
  );

  const pulumiBackendUrl = interpolate`azblob://${container.name}`;

  const outputs: { [key: string]: Output<string> } = {
    containerName: container.name,
    pulumiBackendLoginCommand: interpolate`pulumi logout && pulumi login ${pulumiBackendUrl}`,
    pulumiBackendUrl,
    storageAccountName: storageAccount.name,
  };

  switch (config.secretsProvider) {
    case "azurekv": {
      const vault = new Vault(
        config.name,
        {
          location: config.location,
          properties: {
            enableRbacAuthorization: true,
            enableSoftDelete: true,
            sku: { family: "A", name: "standard" },
            softDeleteRetentionInDays: config.keyDeletionWindow,
            tenantId: config.tenantId,
          },
          resourceGroupName: config.resourceGroupName,
          vaultName: config.vaultName,
        },
        options
      );

      for (const { name, principalId } of groups) {
        new RoleAssignment(
          `${config.name}-backend-kv-${name}`,
          {
            principalId,
            principalType: "Group",
            roleDefinitionId: roleDefinitionId(KEY_VAULT_CRYPTO_USER_ROLE_ID),
            scope: vault.id,
          },
          options
        );
      }

      const key = new Key(
        `${config.name}-backend-key`,
        {
          keyName: `${config.name}-backend-key`,
          properties: { keySize: 2048, kty: "RSA" },
          resourceGroupName: config.resourceGroupName,
          vaultName: vault.name,
        },
        options
      );

      const pulumiSecretsProviderUrl = interpolate`azurekeyvault://${vault.name}.vault.azure.net/keys/${key.name}`;

      outputs.pulumiSecretsProviderUrl = pulumiSecretsProviderUrl;
      outputs.pulumiStackInitCommand =
        interpolate`pulumi stack init --secrets-provider='${pulumiSecretsProviderUrl}' <project>.<stack>`;
      break;
    }

    case "passphrase":
      outputs.pulumiStackInitCommand = interpolate`pulumi stack init --secrets-provider=passphrase <project>.<stack>`;
      break;
  }

  return outputs;
};

// The Entra provider's two messages for an email with no user.
const NO_USER_MESSAGE = /User with UPN .* was not found|User not found with mail/;

// The user principal name first, then the mail address, which finds guest accounts.
async function findUserId(email: string, provider: EntraProvider): Promise<string> {
  for (const query of [{ userPrincipalName: email }, { mail: email }]) {
    try {
      return (await getUser(query, { provider })).objectId;
    } catch (error) {
      if (!NO_USER_MESSAGE.test((error as Error).message)) {
        throw error;
      }
    }
  }

  throw new Error(`No user has the email ${email}: create the account, or correct usersGroup`);
}

const findUserIds = (emails: string[], provider: EntraProvider) =>
  Promise.all(emails.map((email) => findUserId(email, provider)));

// Fails, before any resource is created, when the resource group does not exist: the project
// does not create it.
async function checkResourceGroup(resourceGroupName: string, provider: Provider): Promise<void> {
  try {
    await getResourceGroup({ resourceGroupName }, { provider });
  } catch (error) {
    if (String(error).includes("ResourceGroupNotFound")) {
      throw new Error(
        `The resource group ${resourceGroupName} does not exist: it must exist before the project runs. Create it, or set resourceGroupName.`,
      );
    }

    throw error;
  }
}
