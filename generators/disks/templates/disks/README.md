# <%= projectName %>

Provisions empty Azure managed disks: one or more disks for each stack. The swarm leader project attaches them to its virtual machine, and formats and mounts them on first boot.

The disks have their own project, so they don't depend on the virtual machine. If you destroy the swarm leader and create it again, the disks and their data stay.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* Membership of an Entra group with the role Contributor or Virtual Machine Contributor on the resource group. The project gives no one a role. If you don't set `resourceGroupName`, you also need permission to read the stack of the resource group.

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

### To destroy the disks

```bash
pulumi destroy
```

With `protect` set to `true`, `pulumi destroy` fails. With `retainOnDelete` set to `true`, the disks stay in Azure.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `count` | number | `1` | Number of disks. |
| `diskName` | list of strings | `<name>-<n>`, plus a random suffix | Names of the disks in Azure, in the order of the disks. A disk with no name in the list gets the default. |
| `diskSizesGb` | number, or list of numbers | `100` for each disk | Size of the disks, in GB. See [Disk sizes](#disk-sizes). |
| `location` | string | The location of the resource group | Azure region of the disks. |
| `name` | string | `<stack>` | Prefix of the Pulumi names of the disks. |
| `protect` | boolean | `false` | Protect the disks from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the disks in Azure when they are deleted from the stack. |
| `sku` | string | `Premium_LRS` | Storage type of all the disks, such as `Premium_LRS`, `StandardSSD_LRS` or `Standard_LRS`. |
| `tags` | map | None | Azure tags for the disks. |

The generated stack config sets `protect` and `retainOnDelete` to `true`. They keep the disks, and their data, if someone destroys the stack by mistake.

### Disk sizes

`diskSizesGb` is either a single number or a list:

* A single number gives every disk that size.
* A list gives each disk the size at its position. If the list is shorter than `count`, the other disks get 100 GB. If the list is longer, the project ignores the extra sizes.

```yaml
# 3 disks of 100 GB each
<%= projectName %>:count: 3
<%= projectName %>:diskSizesGb: 100

# 3 disks of 100, 200 and 100 GB
<%= projectName %>:count: 3
<%= projectName %>:diskSizesGb:
  - 100
  - 200
```

You can increase the size of a disk, but you can't decrease it: Azure refuses to make a managed disk smaller. When the disk grows, its file system doesn't grow. Extend the file system on the virtual machine.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Managed disk | The disk's entry in `diskName` | One per disk, numbered from 0, with the Pulumi name `<name>-<n>`. Empty, with the size from `diskSizesGb` and the storage type `sku`, in `location`. |

If you decrease `count`, Pulumi deletes the last disks and their data. If you set `protect` or `retainOnDelete`, the disks stay.

If you change `name`, or the name of a disk in `diskName`, Pulumi replaces the disk, and you lose its data.

## Stack outputs

| Output | Description |
|--------|-------------|
| `diskName` | Names of the disks in Azure, as a list, in the order of the disks: the `diskName` setting, or the names Pulumi gave them. |
| `disks` | The disks, as a list of `{ id, name }`, in the order of the disks. `id` is the Azure resource ID, and `name` the name in Azure. |

The swarm leader project reads `disks` through the entries of its `disks` setting. An entry gives a reference to this project's stack in `stack`, and the position of the disk in `disks`, from 0, in `index`.
