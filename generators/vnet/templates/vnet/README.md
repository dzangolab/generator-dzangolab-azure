# <%= projectName %>

Provisions an Azure virtual network: one virtual network for each stack, with these resources:

* NAT gateway and its public IP address, for the outbound traffic of the private subnets
* Network security groups: one for the private subnets, and one for the public subnets
* Private and public subnets

The project also chooses an SSH port for the virtual machines in the virtual network. Other projects read this port from the stack outputs.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* Membership of an Entra group with the role Contributor or Network Contributor on the resource group. The project gives no one a role. If you don't set `location`, you also need permission to read the resource group.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name.

* Run `pulumi up`

### To destroy the virtual network

```bash
pulumi destroy
```

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `location` | string | The location of the resource group | Azure region of the resources. |
| `name` | string | `<stack>` | Prefix of the names of the resources. |
| `privateSubnetPrefixes` | list of strings | `10.0.0.0/19`, `10.0.64.0/19`, `10.0.128.0/19` | Address ranges of the private subnets: one subnet per range. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `publicSubnetPrefixes` | list of strings | `10.0.32.0/21`, `10.0.96.0/21`, `10.0.160.0/21` | Address ranges of the public subnets: one subnet per range. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `sshPort` | number | random | SSH port of the virtual machines. Without it, the project chooses a random port from 1024 to 49151, once, and keeps it. |
| `tags` | map | None | Azure tags for all the resources, except the subnets. |
| `virtualNetworkName` | string | `name`, plus a random suffix | Name of the virtual network in Azure. Set it to choose the exact name. |
| `vnetAddressPrefix` | string | `10.0.0.0/16` | Address space of the virtual network. |

The subnet ranges must be in `vnetAddressPrefix`. If you change `vnetAddressPrefix`, also change `privateSubnetPrefixes` and `publicSubnetPrefixes`.

Both network security groups block outbound traffic to the internet, except DNS, HTTP, HTTPS, WireGuard, STUN and SMTP (rule `deny-internet-out`, priority 4000). A service that needs another port to the internet needs its own rule, with a priority below 4000.

## Stack outputs

| Output | Description |
|--------|-------------|
| `location` | Region of the virtual network. |
| `natPublicIp` | Public IP address of the NAT gateway. The outbound traffic of the private subnets comes from this address. |
| `privateNetworkSecurityGroupId` | Azure resource ID of the private network security group. |
| `privateSubnetIds` | Azure resource IDs of the private subnets, as a list, in the order of `privateSubnetPrefixes`. |
| `publicNetworkSecurityGroupId` | Azure resource ID of the public network security group. |
| `publicSubnetIds` | Azure resource IDs of the public subnets, as a list, in the order of `publicSubnetPrefixes`. |
| `sshPort` | The SSH port. |
| `virtualNetworkName` | Name of the virtual network in Azure: the `virtualNetworkName` setting, or the name Pulumi gave it. |
| `vnetId` | Azure resource ID of the virtual network. |

The other projects of the swarm read these outputs through their `vnetStack` setting.
