import { Secret } from "@pulumi/azure-native/keyvault";
import type { Output } from "@pulumi/pulumi";
import { RandomPassword } from "@pulumi/random";

import { getConfig } from "./config";

export = async () => {
  const config = await getConfig();

  const options = {
    protect: config.protect,
    retainOnDelete: config.retainOnDelete,
  };

  const secrets: { [name: string]: Output<string> } = {};
  const passwords: { [name: string]: Output<string> } = {};

  // The secret's name in Azure is its key, exactly: services and playbooks fetch secrets by name.
  const createSecret = (name: string, value: Output<string>) =>
    new Secret(
      name,
      {
        properties: { value },
        resourceGroupName: config.resourceGroupName,
        secretName: name,
        tags: config.tags,
        vaultName: config.vaultName,
      },
      options
    );

  for (const name of config.secretNames) {
    secrets[name] = createSecret(name, config.secrets.apply((values) => values[name])).id;
  }

  for (const [name, constraints] of Object.entries(config.passwords)) {
    const password = new RandomPassword(
      name,
      {
        keepers: { timestamp: config.timestamp },
        length: config.passwordLength,
        ...constraints,
      },
      options
    );

    secrets[name] = createSecret(name, password.result).id;
    passwords[name] = password.result;
  }

  return { passwords, secrets };
};
