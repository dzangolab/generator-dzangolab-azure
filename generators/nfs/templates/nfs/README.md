# <%= projectName %>

Provisions an NFS file share on Azure: one storage account for each stack, with an NFS file share, reached from the virtual network through a private endpoint. The nodes of the swarm mount the share, so that the swarm's services keep their data on it whichever node they run on.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupStack` to the stack of the resource group project that provisions it, or set both `resourceGroupName` and `location`. Without either, the project fails.
* The stack of the vnet project, given by `vnetStack`. The project reads the virtual network's ID and its first private subnet from the outputs `vnetId` and `privateSubnetIds`.
* Membership of an Entra group with, on the resource group, the role Contributor, or the roles Storage Account Contributor, Network Contributor and Private DNS Zone Contributor. The project gives no one a role. You also need permission to read the stacks of the resource group and the vnet.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`:
  * `accountName` is `<%= accountName %>`. It must be unique across all of Azure: change it if it is taken.
  * `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name.
  * `vnetStack` refers to the project `<%= vnetProjectName %>`: change it if your vnet project has another name.

* Run `pulumi up`

### To destroy the share

```bash
pulumi destroy
```

With `protect` set to `true`, `pulumi destroy` fails. With `retainOnDelete` set to `true`, the resources stay in Azure.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `accountName` | string | `name`, plus a random suffix | Name of the storage account in Azure. Set it to choose the name exactly. See [Storage account name](#storage-account-name). |
| `location` | string | The `location` output of the resource group's stack | Azure region of the storage account and the private endpoint. |
| `name` | string | `<stack>` | Pulumi name of the storage account, and prefix of the names of the other resources. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>,<output>]`, with the default outputs `resourceGroupName` and `location`. Required unless you set both `resourceGroupName` and `location`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `shareName` | string | `nfs` | Name of the file share. It is also part of the path the nodes mount. |
| `shareQuotaGiB` | number | `100` | Size of the file share, in GiB. Premium file shares start at 100 GiB, and are billed for their size, not for the data they hold. |
| `tags` | map | None | Azure tags put on the storage account, the private DNS zone, its link to the virtual network, and the private endpoint. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, `[<organization>/]<project>[/<stack>][:<output>,<output>]`, with the default outputs `vnetId` and `privateSubnetIds`. |

In the default of `vnetStack`, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

The generated stack config sets `protect` and `retainOnDelete` to `true`. They apply to every resource, and keep the share, and the swarm's data, if someone destroys the stack by mistake.

### Storage account name

A storage account's name is part of its address, `<accountName>.file.core.windows.net`, so it must be unique across all of Azure. It must also be 3 to 24 characters long, with lowercase letters and digits only. A `name` with hyphens, such as `acme-staging`, doesn't fit: set `accountName` instead.

Changing `accountName` or `name` replaces the storage account, and the data on the share is lost.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Storage account | `accountName` | Premium, locally redundant, of kind `FileStorage`, in `location`. Its Pulumi name is `name`. Public network access is disabled, and so is public access to blobs. |
| File share | `shareName` | NFS file share of `shareQuotaGiB` GiB, in the storage account. |
| Private DNS zone | `privatelink.file.core.windows.net` | Resolves the storage account's address to its private endpoint. Its Pulumi name is `<name>-file-dns`. |
| Virtual network link | `<name>-file-dns-link` | Links the private DNS zone to the virtual network, without registering the virtual machines' names. |
| Private endpoint | `<name>-file-pe` | In the first private subnet of the virtual network, for the storage account's `file` service. |
| Private DNS zone group | `default` | Adds the private endpoint's address to the private DNS zone. |

The share is only reached from the virtual network: inside it, the storage account's address resolves to the private endpoint. The storage account accepts traffic other than HTTPS, because NFS doesn't encrypt its traffic: that traffic stays inside the virtual network.

The private DNS zone has a fixed name, so a resource group holds only one. Two stacks of the project in the same resource group conflict.

## Stack outputs

| Output | Description |
|--------|-------------|
| `accountName` | Name of the storage account in Azure: the `accountName` setting, or the name Pulumi gave it. |
| `fileShareName` | Name of the file share. |
| `mountHost` | Address of the storage account's file service, `<accountName>.file.core.windows.net`. |
| `mountPath` | What the nodes mount, `<accountName>.file.core.windows.net:/<accountName>/<shareName>`. |
| `privateEndpointId` | Azure resource ID of the private endpoint. |
| `storageAccountId` | Azure resource ID of the storage account. |

The swarm leader, managers and workers projects read `mountPath` through an entry of their `disks` setting whose `type` is `nfs`. The entry gives a reference to this project's stack in `stack`, and the folder to mount the share on in `mountPath`, such as `/mnt/nfs`. The nodes mount the share with NFS 4.1.
