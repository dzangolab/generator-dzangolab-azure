# <%= projectName %>

Provisions an Azure key vault: one key vault for each stack. The project gives the Key Vault Administrator role on the vault to the users and groups that you list.

The vault holds the secrets of a swarm: the join tokens of the swarm, and the passwords of the Secrets project. The vault is empty when the project creates it. The Secrets project adds its passwords, and the swarm leader writes the join tokens on its first boot.

The project gives no role to the virtual machines. The swarm leader, managers and workers projects give their own managed identities access to the vault.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you don't set `location`, also set `resourceGroupStack`. The project reads the location from the stack of the resource group.
* The users and groups of `adminUsers` and `adminGroups`, in the Entra tenant of the subscription. If the project can't find one of them, it fails.
* Membership of an Entra group with these permissions:

| To | You need |
|----|----------|
| Create the vault | Contributor or Key Vault Contributor on the resource group. |
| Give the administrators their role | User Access Administrator on the resource group, or Role Based Access Control Administrator with Key Vault Administrator in its `assignableRoles`. |
| Find the users and groups of `adminUsers` and `adminGroups` in Entra | The Directory Readers directory role. |

Unless you set both `location` and `resourceGroupName`, you also need permission to read the stack of the resource group.

## Usage

* Install the dependencies

```bash
npm install
```

* To use the Pulumi backend `<%= backendName %>`, copy `.env.example` to `.env`, here or once in a parent folder, and check its values. [direnv](https://direnv.net/) loads `.env` if `load_dotenv` is turned on in `~/.config/direnv/direnv.toml`. Then run:

```bash
direnv allow
```

* Set the default organization

```bash
pulumi org set-default {your organization}
```

* Create the stack. Its config, `Pulumi.<%= stackName %>.yaml`, is already generated. `--secrets-provider` encrypts its secrets with the backend's key: if `PULUMI_SECRETS_PROVIDER` is not set, a self-managed backend uses a passphrase instead.

```bash
pulumi stack init --secrets-provider="$PULUMI_SECRETS_PROVIDER" <%= stackName %>
```

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. `adminGroups` names the Entra group `<%- adminGroup %>`: change it if your administrators' group has another name.

* Run `pulumi up`

### To destroy the key vault

`protect` and `retainOnDelete` are `true`: the vault holds secrets that you can't create again, such as the join tokens of the swarm. To delete the vault, set `protect` to `false`, run `pulumi up`, then run:

```bash
pulumi destroy
```

With `retainOnDelete` set to `true`, the vault stays in Azure: delete it there yourself.

With soft delete, Azure keeps a deleted vault for `softDeleteRetentionInDays`, and nobody can use its name. Until then, you can't create a vault with the same `vaultName`. To use the name again before that, purge the deleted vault:

```bash
az keyvault purge --name <vaultName>
```

Purge protection is off, so you can purge a deleted vault at any time.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `adminGroups` | list of strings | `[<prefix>]` | Display names of the Entra groups that get the Key Vault Administrator role on the vault. For no group, set it to `[]`. |
| `adminUsers` | list of strings | `[]` | User principal names of the users that get the Key Vault Administrator role on the vault. |
| `enableSoftDelete` | boolean | `true` | If `true`, Azure keeps deleted secrets and the deleted vault for `softDeleteRetentionInDays`, before it purges them. Azure no longer lets a key vault disable soft delete: if you set it to `false`, Azure rejects it. Keep it `true`. |
| `location` | string | The `location` output of the resource group's stack | Azure region of the vault. |
| `name` | string | `<stack>` | Pulumi name of the vault, and prefix of the names of the role assignments. |
| `protect` | boolean | `false` | Protect the vault and the role assignments from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>[,<output>]]`, with the default outputs `resourceGroupName` and `location`. Required unless you set both `resourceGroupName` and `location`. |
| `retainOnDelete` | boolean | `false` | Keep the vault and the role assignments in Azure when they are deleted from the stack. |
| `softDeleteRetentionInDays` | number | `30` | Number of days that Azure keeps deleted secrets and the deleted vault, from 7 to 90. You can't change it after Azure creates the vault. |
| `tags` | map | None | Azure tags for the vault. |
| `vaultName` | string | `name`, plus a random suffix | Name of the vault in Azure. Set it to choose the exact name. |

In the default of `adminGroups`, `<prefix>` is the part of this project's name before its first hyphen, such as `acme` for `acme-key-vault`.

The generated stack config sets `protect` and `retainOnDelete` to `true`. Keep them `true`: the vault holds secrets that you can't create again.

### The vault's name

The name of a key vault is part of its URI: `https://<vaultName>.vault.azure.net/`. So the name must be unique in all of Azure, not only in the subscription. The name must follow these rules:

* 3 to 24 characters
* Only letters, digits and hyphens
* A letter at the start
* A letter or a digit at the end
* No two hyphens in a row

Without `vaultName`, the random suffix makes the name unique. But the suffix is part of the 24 characters. Keep `name` short, or set `vaultName`.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Key vault | `vaultName` | Standard SKU, in `location`, in the tenant of the subscription, with the Pulumi name `name`. Azure roles give access to its data, not access policies. |
| Role assignment | `<name>-kv-admin-<user>` | Key Vault Administrator on the vault, for each user of `adminUsers`. |
| Role assignment | `<name>-kv-admin-group-<group>` | Key Vault Administrator on the vault, for each group of `adminGroups`. |

## Stack outputs

| Output | Description |
|--------|-------------|
| `id` | Azure resource ID of the vault. |
| `uri` | URI of the vault, as `https://<vaultName>.vault.azure.net/`. |
| `vaultName` | Name of the vault in Azure: the `vaultName` setting, or the name Pulumi gave it. |

The other projects of the swarm read these outputs through their `keyVaultStack` setting. Its default is `<organization>/<prefix>-key-vault/<stack>`: they find this project's stack if their names start with the same prefix as this project's.
