# <%= projectName %>

Provisions an Azure resource group: one resource group for each stack.

The project gives no one a role on the resource group. Whoever runs it needs the permissions of an Entra group that already exists.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`.

* Run `pulumi up`

### To destroy the resource group

```bash
pulumi destroy
```

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `location` | string | `germanywestcentral` | Azure region of the resource group. |
| `name` | string | `<stack>` | Pulumi name of the resource group. |
| `protect` | boolean | `false` | Protect the resource group from deletion. |
| `resourceGroupName` | string | `name`, plus a random suffix | Name of the resource group in Azure. |
| `retainOnDelete` | boolean | `false` | Keep the resource group in Azure when it is deleted from the stack. |
| `tags` | map | None | Azure tags put on the resource group. |

## Stack outputs

| Output | Description |
|--------|-------------|
| `id` | Azure resource ID of the resource group. |
| `location` | Region of the resource group. |
| `name` | Pulumi name of the resource group: the `name` setting. |
| `resourceGroupName` | Name of the resource group in Azure: the `resourceGroupName` setting, or the name Pulumi gave it. |

The other Azure projects read `resourceGroupName` from this project's stack.
