# <%= projectName %>

Provisions a static public IP address on Azure. Each stack of the project provisions one address. The load balancer of a swarm sends HTTP and HTTPS traffic from this address to the nodes of the swarm.

The address has its own project, so that it stays when the load balancer changes. If you destroy the load balancer and create it again, the address stays the same. The DNS records that point to the address also stay correct.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* The stack of the vnet project, in `vnetStack`. The project reads the region of the address from its output `location`. There is no setting for the region.
* Membership of an Entra group with one of these roles on the resource group: Contributor, or Network Contributor. The group must exist before you run `pulumi up`. The project doesn't give a role to anyone.
* Permission to read the stacks of the resource group and the vnet.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. `vnetStack` refers to the project `<%= vnetProjectName %>`: change it if your vnet project has another name.

* Run `pulumi up`

### To destroy the address

The generated stack config sets `protect` and `retainOnDelete` to `true`, so `pulumi destroy` alone fails.

1. Set `protect` to `false` in `Pulumi.<%= stackName %>.yaml`.
2. Run `pulumi up`, so that the stack records the change.
3. Run `pulumi destroy`.

The address stays in Azure, and stays billed, until you delete it yourself in the Azure portal or the Azure CLI. To delete it with the stack, also set `retainOnDelete` to `false` before step 2.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `name` | string | `<stack>` | Pulumi name of the address. |
| `protect` | boolean | `false` | Protect the address from deletion. |
| `publicIpAddressName` | string | `name`, plus a random suffix | Name of the address in Azure: the Pulumi input of the same name. Set it to choose the exact name. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the stack of the resource group, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the address in Azure when it is deleted from the stack. |
| `tags` | map | None | Azure tags for the address. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the stack of the vnet, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `location`. |

In the default of `vnetStack`, `<prefix>` is the part of the name of this project before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

The generated stack config sets `protect` and `retainOnDelete` to `true`, because DNS records point to the address. Then, if you destroy the stack by mistake, the address stays.

Azure allocates the address at the first `pulumi up`. The address stays the same while the resource exists. If you change `name` or `publicIpAddressName`, Pulumi replaces the resource, and the address changes.

## Stack outputs

| Output | Description |
|--------|-------------|
| `id` | Azure resource ID of the address. |
| `ipAddress` | The IP address. Point the DNS records to it. |
| `publicIpAddressName` | Name of the address in Azure: the `publicIpAddressName` setting, or the name that Pulumi gave it. |

The load balancer reads `id` through its `staticIpStack` setting. Its default is `<organization>/<prefix>-static-ip/<stack>`, with the organization and stack of the load balancer project.

The default name of this project is `<folder>-static-ip`. With this name, the load balancer finds its stack if the names of the two projects start with the same prefix.
