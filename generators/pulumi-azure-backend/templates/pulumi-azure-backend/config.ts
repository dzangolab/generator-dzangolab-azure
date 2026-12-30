import { Config, getStack } from "@pulumi/pulumi";

const SECRETS_PROVIDERS = ["azurekv", "passphrase"];

// Storage account and key vault names are global to Azure, and limited to 24 characters.
const MAX_NAME_LENGTH = 24;

export type UsersGroupConfig = {
  displayName: string;
  members?: string[];
  owners?: string[];
};

export const getConfig = async () => {
  const stackConfig = new Config();

  const name = stackConfig.get("name") || getStack();

  return {
    blobDeleteRetentionDays: getNumberBetween(stackConfig, "blobDeleteRetentionDays", 7, 1, 365),
    containerDeleteRetentionDays: getNumberBetween(stackConfig, "containerDeleteRetentionDays", 7, 1, 365),
    // The name itself, so that the other projects can make the backend's URL from its name.
    containerName: stackConfig.get("containerName") || name,
    forceDestroy: stackConfig.getBoolean("forceDestroy") ?? false,
    groups: stackConfig.getObject<string[]>("groups") ?? [],
    keyDeletionWindow: getNumberBetween(stackConfig, "keyDeletionWindow", 30, 7, 90),
    location: stackConfig.get("location") || "germanywestcentral",
    lock: stackConfig.getBoolean("lock") ?? false,
    name,
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName: stackConfig.get("resourceGroupName") || "pulumi-backends",
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    secretsProvider: stackConfig.get("secretsProvider", { allowedValues: SECRETS_PROVIDERS }) || "azurekv",
    storageAccountName:
      stackConfig.get("storageAccountName") ||
      name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, MAX_NAME_LENGTH),
    subscriptionId: getEnvironmentVariable("AZURE_SUBSCRIPTION_ID"),
    tenantId: getEnvironmentVariable("AZURE_TENANT_ID"),
    usersGroup: getUsersGroup(stackConfig),
    vaultName: stackConfig.get("vaultName") || name.slice(0, MAX_NAME_LENGTH),
  };
};

function getUsersGroup(stackConfig: Config): UsersGroupConfig | undefined {
  const usersGroup = stackConfig.getObject<UsersGroupConfig>("usersGroup");

  if (usersGroup && !usersGroup.displayName) {
    throw new Error("usersGroup.displayName is not set");
  }

  return usersGroup;
}

function getEnvironmentVariable(variableName: string): string {
  const value = process.env[variableName];

  if (!value) {
    throw new Error(`${variableName} is not set: set it in .env, then run direnv reload`);
  }

  return value;
}

function getNumberBetween(
  stackConfig: Config,
  settingName: string,
  defaultValue: number,
  min: number,
  max: number,
): number {
  const value = stackConfig.getNumber(settingName) ?? defaultValue;

  if (!Number.isInteger(value) || value < min || value > max) {
    throw new Error(`${settingName} must be a number of days from ${min} to ${max}`);
  }

  return value;
}
