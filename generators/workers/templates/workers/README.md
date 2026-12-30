# <%= projectName %>

Provisions the worker nodes of a Docker swarm on Azure: for each stack, a virtual machine scale set of Ubuntu virtual machines, its autoscale setting, and its access to the key vault. Each virtual machine joins the swarm as a worker when it boots, and leaves it before Azure deletes it.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription

The project creates none of these: they must exist before it runs.

* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. Without either, the project fails.
* The stack of the vnet project, given by `vnetStack`. The scale set goes in its first private subnet, with its private network security group, in its region.
* The stack of the key vault project, given by `keyVaultStack`.
* A running swarm. If the original leader is the only node of the swarm, it must be running. See [Joining the swarm](#joining-the-swarm).
* The join token of the workers, in the key vault, as the secret `swarm-worker-token`. The original leader writes it at first boot.
* The stack of the load balancer project, given by `loadBalancerStack`, with its internal load balancer enabled (`enableInternalLb: "true"`). Without the internal load balancer, the outputs this project reads don't exist, and the project fails.
* The stacks named in `disks`, if any: NFS or Disks projects.
* A public SSH key file for each user in `users`, in the `ssh-keys` folder next to this project's folder. See [Users and SSH access](#users-and-ssh-access).
* Optionally, a [NetBird](https://netbird.io/) setup key. See [NetBird](#netbird).
* An SMTP relay to send alerts through.
* Membership of an Entra group with these permissions:
  * Contributor on the resource group, or Virtual Machine Contributor, Network Contributor and Monitoring Contributor.
  * The right to assign roles on the key vault, such as Role Based Access Control Administrator, User Access Administrator or Owner, for the role assignment of the scale set.
  * Reading the stacks the project reads.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. The other settings ending in `Stack` refer to the other projects of the swarm, named the same way: change them if those projects have other names.

* Set the required settings that the generated stack config doesn't hold:

```bash
pulumi config set alertEmail <email address>
pulumi config set smtpFrom <email address>
pulumi config set smtpHost <host name>
pulumi config set smtpUser <user name>
pulumi config set --secret smtpPassword <password>
pulumi config set --path 'users[0].name' <user name>
```

* Optionally, set the NetBird setup key. See [NetBird](#netbird).

```bash
pulumi config set --secret netbirdSetupKey <setup key>
```

* Run `pulumi up`

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `alertEmail` | string | None | Email address the virtual machines send their alerts to. Required. |
| `cloudInitTemplate` | string | `./nunjucks/cloud-init.ubuntu.njx` | Path of the cloud-init template, relative to the project folder. |
| `defaultCount` | number | `minCount` | Number of workers the scale set starts with, and the default of the autoscale setting. Between `minCount` and `maxCount`. See [Number of workers](#number-of-workers). |
| `disks` | list | None | Disks and NFS shares to mount on each virtual machine. See [Disks](#disks). |
| `groups` | list | `sshusers`, `admins` and `data` | Groups of users, each with `name`, `ssh` and `sudo`. See [Users and SSH access](#users-and-ssh-access). |
| `imageOffer` | string | `ubuntu-26_04-lts` | Offer of the virtual machines' image. |
| `imagePublisher` | string | `Canonical` | Publisher of the virtual machines' image. |
| `imageSku` | string | `server` | SKU of the virtual machines' image. |
| `imageVersion` | string | `latest` | Version of the virtual machines' image. |
| `keyVaultStack` | string | `<organization>/<prefix>-key-vault/<stack>` | Reference to the key vault's stack, with the default outputs `id` and `vaultName`. |
| `loadBalancerStack` | string | `<organization>/<prefix>-load-balancer/<stack>` | Reference to the load balancer's stack, with the default outputs `backendAddressPoolId`, `internalLbBackendAddressPoolId` and `internalLbPrivateIp`. |
| `maxCount` | number | `8` | Maximum number of workers, in the autoscale setting. |
| `minCount` | number | `3` | Minimum number of workers, in the autoscale setting. |
| `name` | string | `<stack>` | Pulumi name of the scale set, and prefix of the names of the other resources. |
| `netbirdManagementUrl` | string | NetBird's cloud | URL of a self-hosted NetBird management server, such as `https://netbird.acme.com`. Only if you set `netbirdSetupKey`. |
| `netbirdSetupKey` | secret | None | NetBird setup key. The virtual machines use it to join the NetBird network. If you don't set it, the virtual machines don't use NetBird. See [NetBird](#netbird). |
| `osDiskSizeGb` | number | `30` | Size of each virtual machine's OS disk, in GB. |
| `packages` | list of strings | None | Extra apt packages to install on each virtual machine. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. When set, `resourceGroupStack` is not read. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `smtpFrom` | string | None | Sender address of the virtual machines' email. Required. |
| `smtpHost` | string | None | Host name of the SMTP relay. Required. |
| `smtpPassword` | secret | None | Password on the SMTP relay. Required. |
| `smtpPort` | number | `465` | Port of the SMTP relay. The connection uses TLS from the start. |
| `smtpUser` | string | None | User name on the SMTP relay. Required. |
| `sshPort` | number | The `sshPort` output of the vnet's stack | Port of the SSH server on the virtual machines. |
| `swapFile` | string | `/swapfile` | Path of the swap file. |
| `swapSize` | number | `0` | Size of the swap file, in bytes. `0` adds no swap. |
| `tags` | map | None | Azure tags put on the scale set and its autoscale setting. |
| `users` | list | None | Users to create on each virtual machine, each with `name` and, optionally, `groups`. Required. See [Users and SSH access](#users-and-ssh-access). |
| `vmScaleSetName` | string | `name`, plus a random suffix | Name of the scale set in Azure. Set it to choose the name exactly. |
| `vmSize` | string | `Standard_B4ms` | Size of the virtual machines. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, with the default outputs `location`, `privateNetworkSecurityGroupId`, `privateSubnetIds` and `sshPort`. |

A reference to a stack is `[<organization>/]<project>[/<stack>][:<output>[,<output>]]`. In the defaults of the settings ending in `Stack`, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

`protect` and `retainOnDelete` apply to every resource.

### NetBird

If you set `netbirdSetupKey`, each virtual machine installs [NetBird](https://netbird.io/) at first boot, and joins the NetBird network with this key. It joins NetBird's cloud, or the self-hosted server in `netbirdManagementUrl`.

If you don't set `netbirdSetupKey`, the virtual machines don't install NetBird. The project ignores `netbirdManagementUrl`.

### Disks

Each entry of `disks` mounts a share or a disk at the same path on every virtual machine:

| Field | Description |
|-------|-------------|
| `id` | The source itself: for an NFS share, its mount path, as `<host>:/<path>`; for a managed disk, its Azure resource ID. Either `id` or `stack` is required. |
| `index` | For a managed disk read from a stack: its position in the stack's `disks` output, from 0. Default: `0`. |
| `mountPath` | Path the share or disk is mounted at. Required. |
| `stack` | Reference to an NFS or Disks stack. Default output: `mountPath` for an NFS share, `disks` for a managed disk. |
| `type` | `nfs` for an NFS share. For a managed disk, the file system it is formatted with, such as `ext4`, the default. |

An entry whose `mountPath` is already used by an earlier entry is skipped, with a warning. Mounted folders belong to the group `data`.

Only NFS shares work: see [Known issues](#known-issues).

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Virtual machine scale set | `vmScaleSetName` | The workers, in the region of the vnet. Its Pulumi name is `name`. |
| Autoscale setting | `<name>-workers-autoscale` | Keeps the number of workers between `minCount` and `maxCount`. |
| Role assignment | `<name>-workers-kv-role` | Gives the scale set's managed identity the role Key Vault Secrets Officer on the key vault, so that the workers can read the join token. |

### The scale set

* Each virtual machine's computer name in Azure starts with `<prefix>-worker-`.
* Each virtual machine has a system-assigned managed identity, an OS disk of `osDiskSizeGb` on Premium SSD, and one network interface, `<name>-workers-nic`.
* The network interface is in the vnet's first private subnet, with its private network security group, and has no public IP address. It is in the backend pool of the public load balancer, which sends it HTTP and HTTPS, and in the backend pool of the internal load balancer.
* The upgrade policy is manual: changing the image, the cloud-init template or a setting it uses only affects virtual machines created afterwards.
* Azure warns each virtual machine 5 minutes before deleting it, so that it can leave the swarm first.

### Number of workers

The scale set starts with `defaultCount` workers, which is also the default of the autoscale setting. The autoscale setting has a single profile, without rules: Azure keeps the number of workers between `minCount` and `maxCount`, but does not add or remove workers on its own, for example when the load rises. `defaultCount` must lie between `minCount` and `maxCount`: if it doesn't, the project fails.

To change the number of workers, change `defaultCount`, and `minCount` or `maxCount` if needed, then run `pulumi up`. To remove every worker for a while, set all three to `0`: each virtual machine leaves the swarm before it is deleted, and the scale set, its load balancer pools and its access to the key vault are kept.

## Setting up the virtual machines

The cloud-init template in the `nunjucks` folder, rendered with the stack settings, sets up each virtual machine when it first boots:

* Updates and upgrades the packages, and installs fail2ban, msmtp and the `packages`, and nfs-common when `disks` has an NFS share.
* Sets the hostname to `<prefix>-worker-<n>`, where `<n>` is the instance number in the scale set, from `001`.
* Creates the groups and users: see [Users and SSH access](#users-and-ssh-access).
* Hardens the SSH server, which listens on `sshPort`.
* If you set `netbirdSetupKey`, joins the NetBird network with this key.
* Installs Docker, with log rotation and a daily prune of unused containers, images, volumes and build cache.
* Sends email through the SMTP relay, and emails `alertEmail` each time a new outbound connection is seen.
* Adds a swap file, when `swapSize` is not `0`.
* Mounts the `disks`.
* Joins the swarm: see [Joining the swarm](#joining-the-swarm).

## Joining the swarm

At its first boot, each virtual machine:

1. Gets an access token for the key vault from its managed identity.
2. Reads the secret `swarm-worker-token` from the key vault, where the original leader wrote it.
3. Joins the swarm as a worker, through the internal load balancer's private IP address, on port 2377. The internal load balancer sends the request to a running manager.

The workers don't depend on the original leader, or on the stack of the swarm leader project.

A service on each virtual machine then watches Azure's scheduled events. When Azure is about to delete or evict the virtual machine, for example when the scale set shrinks, the service makes it leave the swarm.

The workers are not added to the Ansible inventory: add their NetBird addresses to it by hand.

## Users and SSH access

The virtual machines only accept SSH keys: password logins are disabled.

Each user in `users` gets an account with the public keys of their name, read from the `ssh-keys` folder next to this project's folder. For a user named `alice`, the files `alice.pub`, `alice@<anything>.pub` and `alice-<anything>.pub` are read. A user without `groups` is in the group `admins`. Every user is also in the groups `docker` and `data`.

Each group in `groups` has three fields:

| Field | Description |
|-------|-------------|
| `name` | Name of the group. |
| `ssh` | Whether the group's members can log in over SSH. |
| `sudo` | Whether the group's members can run any command as root, without a password. |

The default groups are:

| Group | SSH | Sudo |
|-------|-----|------|
| `admins` | Yes | Yes |
| `data` | No | No |
| `sshusers` | Yes | No |

Azure requires an administrator account: it is `azureadmin`, with a public key that has no matching private key, and no login shell. Nobody can log in with it.

## Stack outputs

| Output | Description |
|--------|-------------|
| `vmScaleSetName` | Name of the scale set in Azure: the `vmScaleSetName` setting, or the name Pulumi gave it. |
| `vmssId` | Azure resource ID of the scale set. |

No other project reads these outputs.

## Known issues

* Managed disks in `disks` don't work. The cloud-init template formats and mounts them, but the scale set does not attach them, so each virtual machine waits 2 minutes for the disk, then gives up. A managed disk can't be attached to several virtual machines anyway. Use NFS shares.
* With `netbirdManagementUrl` set, the virtual machines join the self-hosted server, but the NetBird configuration file written at boot still names NetBird's cloud.
* The workers run the timer that removes the swarm nodes left down, which only works on a manager: on a worker, it does nothing.
* The scale set's managed identity gets Key Vault Secrets Officer, which can also write and delete secrets, where reading the join token needs only Key Vault Secrets User.
