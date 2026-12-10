# <%= projectName %>

Provisions a static public IP address on Azure: one address for each stack. The load balancer of a swarm sends HTTP and HTTPS from this address to the swarm's nodes.

The address has a project of its own so that it outlives the load balancer: destroying and recreating the load balancer keeps the address, and the DNS records that point to it.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* The stack of the vnet project, given by `vnetStack`. The project reads the region of the address from its output `location`: there is no setting for the region.
* Membership of an Entra group with the role Contributor or Network Contributor on the resource group. The project gives no one a role. You also need permission to read the stacks of the resource group and the vnet.

## Usage

* Install the dependencies

```bash
npm install
```

* Set the default organization

```bash
pulumi org set-default {your organization}
```

* Create the stack. Its config, `Pulumi.<%= stackName %>.yaml`, is already generated.

```bash
pulumi stack init <%= stackName %>
```

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. `vnetStack` is not in the file: add it if your vnet project is not named `<prefix>-vnet` (see [Settings](#settings)).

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
| `publicIpAddressName` | string | `name`, plus a random suffix | Name of the address in Azure. Set it to choose the exact name. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the address in Azure when it is deleted from the stack. |
| `tags` | map | None | Azure tags put on the address. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `location`. |

In the default of `vnetStack`, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

The generated stack config sets `protect` and `retainOnDelete` to `true`: they keep the address when the stack is destroyed by mistake, so the DNS records that point to it stay correct.

Changing `name` or `publicIpAddressName` replaces the address, and so changes it.

## Stack outputs

| Output | Description |
|--------|-------------|
| `id` | Azure resource ID of the address. |
| `ipAddress` | The address itself: the one to point DNS records to. |
| `publicIpAddressName` | Name of the address in Azure: the `publicIpAddressName` setting, or the name Pulumi gave it. |

The load balancer reads `id` through its `staticIpStack` setting.
