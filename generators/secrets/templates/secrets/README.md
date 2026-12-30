# <%= projectName %>

Stores secrets in an Azure key vault: random passwords that the project generates, and values that you give it. One set of secrets for each stack.

The `docker-secrets` playbook of the Ansible folder reads the secrets from the key vault, and creates the swarm's Docker secrets from them. The Traefik playbook reads `traefik-dashboard-password`.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group of the key vault. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* The key vault, provisioned by the key vault project of `keyVaultStack`.
* Membership of an Entra group with the role Contributor or Key Vault Contributor on the key vault or its resource group. The project creates the secrets through Azure Resource Manager, so a role on the key vault's data alone, such as Key Vault Administrator, is not enough. You also need to read the stacks of the resource group and the key vault. The project gives no one a role.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. `keyVaultStack` refers to the project `<%= keyVaultProjectName %>`: change it if your key vault project has another name. Add the passwords and the values the stack needs: see [Passwords](#passwords) and [Given values](#given-values).

* Run `pulumi up`

### To destroy the secrets

```bash
pulumi destroy
```

The stack config sets `protect` and `retainOnDelete` to `true`: set `protect` to `false` and run `pulumi up` first. With `retainOnDelete`, the secrets stay in the key vault.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `keyVaultStack` | string | `<organization>/<prefix>-key-vault/<stack>` | Reference to the key vault's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `vaultName`. |
| `passwordLength` | number | `36` | Length of the random passwords, unless a password sets its own `length`. |
| `passwords` | map | None | The random passwords: the name of each secret, and the rules of its password. Required: use `{}` for no password. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the key vault's resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `secrets` | map, secret | None | The secrets whose values you give: the name of each secret, and its value. |
| `tags` | map | None | Azure tags put on the secrets. |
| `timestamp` | string | None | Any value. Changing it generates new values for all the passwords. Required. |

In the default of `keyVaultStack`, `<prefix>` is the part of this project's name before its first hyphen, and `<organization>` and `<stack>` are those of this project.

`protect` and `retainOnDelete` apply to every resource, the random passwords included. Keep both `true`: they keep the secrets, and the values that services already use, if the stack is destroyed by mistake.

### Passwords

Each password in `passwords` takes these optional rules, the inputs of Pulumi's [`RandomPassword`](https://www.pulumi.com/registry/packages/random/api-docs/randompassword/#inputs):

| Rule | Type | Description |
|------|------|-------------|
| `length` | number | Length of the password, instead of `passwordLength`. |
| `lower` | boolean | Whether to use lowercase letters. Default: `true`. |
| `minLower` | number | Minimum number of lowercase letters. |
| `minNumeric` | number | Minimum number of digits. |
| `minSpecial` | number | Minimum number of special characters. |
| `minUpper` | number | Minimum number of uppercase letters. |
| `numeric` | boolean | Whether to use digits. Default: `true`. |
| `overrideSpecial` | string | The special characters to use, instead of Pulumi's default set. |
| `special` | boolean | Whether to use special characters. Default: `true`. |
| `upper` | boolean | Whether to use uppercase letters. Default: `true`. |

Use `{}` to accept all the defaults. Set `special: false` for a password that goes where special characters cause trouble, such as a URL or the basic authentication of Traefik's dashboard.

```yaml
  <%= projectName %>:passwords:
    postgres-password: {}
    traefik-dashboard-password:
      special: false
```

### Given values

`secrets` holds values that the project can't generate, such as an API key. Set each one as a secret, with its name as the path:

```bash
pulumi config set --secret --path 'secrets.smtp-password' '<value>'
```

The stack config then holds the value encrypted, never in clear.

### Secret names

Each secret's name in Azure is its key in `passwords` or `secrets`, exactly, with no random suffix. Services and playbooks fetch secrets by these names.

* A name holds 1 to 127 letters, digits and hyphens.
* A name must not be in both `passwords` and `secrets`: the project then fails.
* Renaming a secret deletes it and creates a new one. Whatever reads the old name must change too.

## Rotating the passwords

Change `timestamp` to any new value, and run `pulumi up`. Every password gets a new value, which the key vault stores as a new version of its secret. To rotate one password alone, replace its random password:

```bash
pulumi stack --show-urns
pulumi up --replace '<urn>'
```

A new value in the key vault does not reach the services that already use the old one, because a Docker secret can't be changed. Create a new Docker secret with the `docker-secrets` playbook, then point the services to it.

## Stack outputs

| Output | Description |
|--------|-------------|
| `passwords` | The random passwords, as a map from the secret's name to its value. A Pulumi secret: show it with `pulumi stack output passwords --show-secrets`. |
| `secrets` | Azure resource IDs of all the secrets, as a map from the secret's name to its ID. |

No other project reads these outputs: the Ansible playbooks read the secrets from the key vault, by name.

## Known issues

* The key vault keeps a deleted secret, soft deleted, for its retention period. Until then, a secret of the same name can't be created. Recover or purge it first, with `az keyvault secret recover` or `az keyvault secret purge`.
* Regenerating the project overwrites the stack config with a new `timestamp`, which rotates every password on the next `pulumi up`. When Yeoman asks to overwrite `Pulumi.<%= stackName %>.yaml`, keep it, or keep its `timestamp`.
