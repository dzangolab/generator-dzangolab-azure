# <%= projectName %>

Provisions the original leader of a Docker swarm on Azure: one Ubuntu virtual machine for each stack, in the first private subnet of the vnet, behind the load balancer. At first boot, the virtual machine installs Docker, initializes the swarm, and writes the swarm's join tokens to the key vault, where the managers and workers read them.

The original leader initializes the swarm, and is its first leader. It is necessary only to start the swarm. No other project depends on it, or on the stack of this project.

After you provision the managers, destroy the original leader. The swarm then elects one of the managers as its leader.

The `nunjucks` folder holds the [Nunjucks](https://mozilla.github.io/nunjucks/) templates of the virtual machine's cloud-init data: `cloud-init.ubuntu.njx`, and the files it includes, such as the SSH server's configuration.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`. Pulumi also runs it to unmount the disks before it deletes the virtual machine, when `disks` has a managed disk.
* An Azure subscription

The project creates none of these. They must exist before it runs:

* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. Without either, the project fails.
* The stack of the vnet project, given by `vnetStack`. The project reads `location`, `privateNetworkSecurityGroupId`, `privateSubnetIds` and `sshPort` from it. There is no setting for the region.
* The stack of the key vault project, given by `keyVaultStack`. The project reads the key vault's `id` and `vaultName` from it. The key vault must use Azure role-based access control, as the key vault project's does.
* The stack of the load balancer project, given by `loadBalancerStack`. The project reads `backendAddressPoolId` from it, and `internalLbBackendAddressPoolId` when the load balancer has an internal one. The leader joins these backend pools, so provision the load balancer before the leader.
* The stacks named in `disks`, if any, such as those of the disks and NFS projects.
* The public SSH key of each user in `users`, in the `ssh-keys` folder next to this project's folder. See [Users and SSH keys](#users-and-ssh-keys).
* Optionally, a [NetBird](https://netbird.io/) setup key. See [NetBird](#netbird).
* An SMTP relay to send the system's email.
* Membership of an Entra group with the permissions in [Permissions](#permissions).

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`, `vnetStack`, `keyVaultStack` and `loadBalancerStack` to the projects of the same swarm named the same way, and `disks` mounts the NFS share of the project `<%= nfsProjectName %>` at `/mnt/nfs`: change them if your projects have other names, and remove `disks` if you have no NFS share.

* Set the required settings that the generated stack config does not have. List the users, each as `{ name, groups }`, under `users` in `Pulumi.<%= stackName %>.yaml`. Then run:

```bash
pulumi config set alertEmail <address>
pulumi config set smtpFrom <address>
pulumi config set smtpHost <host>
pulumi config set smtpUser <user>
pulumi config set --secret smtpPassword <password>
```

* Optionally, set the NetBird setup key. See [NetBird](#netbird).

```bash
pulumi config set --secret netbirdSetupKey <setup key>
```

* Run `pulumi up`

### To follow cloud-init

The virtual machine has no public IP address. If you set `netbirdSetupKey`, reach it over NetBird, at the address NetBird gives it, on the SSH port. Or use a bastion. To follow cloud-init from your machine:

```bash
az vm run-command invoke --resource-group <resource group> --name <vmName> \
  --command-id RunShellScript --scripts "cloud-init status; tail -100 /var/log/cloud-init-output.log"
```

### To destroy the swarm leader

```bash
pulumi destroy
```

If `protect` is `true`, set it to `false` and run `pulumi up` first.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `alertEmail` | string | None | **Required.** Address that the virtual machine sends its alerts to. |
| `cloudInitTemplate` | string | `./nunjucks/cloud-init.ubuntu.njx` | Nunjucks template of the cloud-init data. |
| `disks` | list of objects | None | Managed disks to attach, and NFS shares to mount. See [Disks and NFS shares](#disks-and-nfs-shares). |
| `dockerNetworks` | list of strings | `public`, `private` | Attachable overlay networks to create in the swarm. |
| `groups` | list of objects | `sshusers`, `admins`, `data` | Groups of the operating system, each as `{ name, ssh, sudo }`. See [Users and SSH keys](#users-and-ssh-keys). |
| `imageOffer` | string | `ubuntu-26_04-lts` | Offer of the virtual machine's image. |
| `imagePublisher` | string | `Canonical` | Publisher of the virtual machine's image. |
| `imageSku` | string | `server` | SKU of the virtual machine's image. |
| `imageVersion` | string | `latest` | Version of the virtual machine's image. |
| `keyVaultStack` | string | `<organization>/<prefix>-key-vault/<stack>` | Reference to the key vault's stack, with the default outputs `id` and `vaultName`. |
| `loadBalancerStack` | string | `<organization>/<prefix>-load-balancer/<stack>` | Reference to the load balancer's stack, with the default outputs `backendAddressPoolId` and `internalLbBackendAddressPoolId`. |
| `name` | string | `<stack>` | Pulumi name of the virtual machine, and prefix of the names of the other resources. |
| `netbirdManagementUrl` | string | NetBird's cloud | URL of a self-hosted NetBird management server, such as `https://netbird.example.com:443`. Only if you set `netbirdSetupKey`. |
| `netbirdSetupKey` | string | None | Secret. Setup key that registers the virtual machine with NetBird. If you don't set it, the virtual machine doesn't use NetBird. See [NetBird](#netbird). |
| `osDiskSizeGb` | number | `30` | Size of the OS disk, in GB. |
| `packages` | list of strings | None | Extra packages to install at first boot. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. When set, `resourceGroupStack` is not read. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `smtpFrom` | string | None | **Required.** Sender address of the system's email. |
| `smtpHost` | string | None | **Required.** Host name of the SMTP relay. |
| `smtpPassword` | string | None | **Required.** Password on the SMTP relay. A secret. |
| `smtpPort` | number | `465` | Port of the SMTP relay. The connection uses TLS from the start. |
| `smtpUser` | string | None | **Required.** User name on the SMTP relay. |
| `sshPort` | number | The `sshPort` output of the vnet's stack | Port of the SSH server. |
| `swapFile` | string | `/swapfile` | Path of the swap file. Used only when `swapSize` is more than 0. |
| `swapSize` | number | `0` | Size of the swap file, in bytes. `0` means no swap. |
| `tags` | map | None | Azure tags put on the virtual machine and its network interface. |
| `users` | list of objects | None | **Required.** User accounts to create, each as `{ name, groups }`. See [Users and SSH keys](#users-and-ssh-keys). |
| `vmName` | string | `name`, plus a random suffix | Name of the virtual machine in Azure. Set it to choose the name exactly. It is also the virtual machine's computer name. |
| `vmSize` | string | `Standard_D4as_v6` | Size of the virtual machine. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, with the default outputs `location`, `privateNetworkSecurityGroupId`, `privateSubnetIds` and `sshPort`. |

In the defaults, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

A reference is `[<organization>/]<project>[/<stack>][:<output>[,<output>...]]`. Names after `:` replace the default outputs, in the same order.

`protect` and `retainOnDelete` apply to every resource of the project.

### NetBird

If you set `netbirdSetupKey`, the virtual machine installs [NetBird](https://netbird.io/) at first boot, and joins the NetBird network with this key. It joins NetBird's cloud, or the self-hosted server in `netbirdManagementUrl`.

If you don't set `netbirdSetupKey`, the virtual machine doesn't install NetBird. The project ignores `netbirdManagementUrl`. To connect to the virtual machine, use a bastion.

### Disks and NFS shares

Each entry of `disks` is either a managed disk, attached to the virtual machine, or an NFS share, mounted over the network. Without `disks`, the virtual machine has neither.

| Key | Description |
|-----|-------------|
| `id` | For a managed disk, its Azure resource ID. For an NFS share, its mount source, such as `host:/share`. |
| `index` | For a managed disk read from `stack`: its position in the stack's `disks` output, from 0. Default: `0`. |
| `mountPath` | **Required.** Folder where the disk or share is mounted. |
| `stack` | Reference to a disks or NFS stack. Default output: `disks` for a managed disk, `mountPath` for an NFS share. |
| `type` | `ext4`, `xfs` or `nfs`. Default: `ext4`. |

Each entry needs either `id` or `stack`: without both, the project fails. An entry whose `mountPath` is already used by an earlier entry is skipped, with a warning.

```yaml
  <%= projectName %>:disks:
    - stack: organization/acme-disks/staging
      mountPath: /mnt/data
    - stack: organization/acme-disks/staging
      index: 1
      mountPath: /mnt/backups
      type: xfs
    - stack: organization/acme-nfs/staging
      mountPath: /mnt/nfs
      type: nfs
```

### Users and SSH keys

Each entry of `users` creates an account, with Bash as its shell and no password: its users log in with their SSH keys only.

* `name`: the account's name. Its public SSH keys are read from the files of the `ssh-keys` folder next to this project's folder named `<name>.pub`, or starting with `<name>@` or `<name>-`, and ending in `.pub`.
* `groups`: the account's groups, comma-separated. Default: `admins`. Every account is also added to the `docker` and `data` groups.

```yaml
  <%= projectName %>:users:
    - name: alice
    - name: bob
      groups: sshusers
```

Each entry of `groups` creates a group of the operating system:

* `name`: the group's name.
* `ssh`: whether the group's members may log in over SSH.
* `sudo`: whether the group's members may run any command with `sudo`, without a password.

| Default group | `ssh` | `sudo` |
|---------------|-------|--------|
| `admins` | `true` | `true` |
| `data` | `false` | `false` |
| `sshusers` | `true` | `false` |

Azure requires an administrator account. The project creates it as `azureadmin`, with a public key whose private key does not exist, and cloud-init gives it no login shell: nobody can log in as `azureadmin`. It owns the mounted disks and shares.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Network interface | `<name>-swarm-leader-nic` | In the first private subnet, with a dynamic private IP address and the private network security group. It is in the backend pool of the public load balancer and, when the load balancer has one, in that of the internal load balancer. |
| Virtual machine | `vmName` | Of size `vmSize`, from the image given by the `image…` settings, with a Premium SSD OS disk of `osDiskSizeGb` GB, deleted with the virtual machine. It has the managed disks of `disks`, a system-assigned managed identity, and boot diagnostics. Its Pulumi name is `name`. |
| Role assignment | `<name>-swarm-leader-kv-role` | Gives the virtual machine's identity the Key Vault Secrets Officer role on the key vault, so that it can write the join tokens. |
| Local command | `<name>-unmount-disks` | Only when `disks` has a managed disk. Before the virtual machine is deleted, unmounts the disks on it through `az vm run-command`. |
| Random string | `<name>-vm-name-suffix` | Only when `vmName` is not set. The random suffix of the virtual machine's name. |

The network interface's name in Azure is its Pulumi name, plus a random suffix.

The cloud-init data is read only when the virtual machine is created. Changing a setting that goes into it, such as `users` or `packages`, does not change an existing virtual machine: Pulumi ignores the change. Use the Ansible folder to change a running leader.

## First boot

At first boot, cloud-init:

1. updates and upgrades the packages, rebooting if needed, and installs `curl`, `fail2ban`, `msmtp` (to send email through the SMTP relay), `nfs-common` when there are NFS shares, and `packages`;
2. creates the swap file, when `swapSize` is more than 0;
3. creates the groups and the users, with their SSH keys;
4. configures the SSH server: it listens on the SSH port, accepts keys only, and lets in only the members of the groups whose `ssh` is `true`;
5. if you set `netbirdSetupKey`, installs NetBird and registers the virtual machine with this key, allowing NetBird's SSH;
6. starts a service that emails `alertEmail` whenever a new outbound connection appears;
7. disables services the virtual machine doesn't use, such as ModemManager and rpcbind, and stops automatic upgrades;
8. installs Docker, configures its logs (`json-file` driver, at most five files of 10 MB per container, and a daily, seven-day rotation), and enables a timer that prunes unused containers, images, volumes and build cache every night;
9. adds each user to the `docker` and `data` groups;
10. initializes the swarm, advertising its private IP address, with `192.168.0.0/16` as the default address pool;
11. creates an attachable overlay network for each entry of `dockerNetworks`;
12. writes the swarm's join tokens to the key vault, as the secrets `swarm-manager-token` and `swarm-worker-token`, using the virtual machine's managed identity;
13. formats each managed disk that has no file system, mounts it at its `mountPath`, and mounts each NFS share, adding them to `/etc/fstab`. The mount folders belong to `azureadmin` and the `data` group.

## Stack outputs

| Output | Description |
|--------|-------------|
| `privateIp` | Private IP address of the virtual machine. |
| `vmId` | Azure resource ID of the virtual machine. |
| `vmName` | Name of the virtual machine in Azure: the `vmName` setting, or the name the project gave it. |

No other project reads these outputs. The managers and workers join the swarm through the internal load balancer, not through the original leader.

## Permissions

| To | You need |
|----|----------|
| Create the network interface and the virtual machine, and join the subnet, the network security group and the load balancer's backend pools | Virtual Machine Contributor and Network Contributor, or Contributor, on the resource group. |
| Give the virtual machine its role on the key vault | Owner, User Access Administrator or Role Based Access Control Administrator on the key vault. |
| Read the stacks that the project refers to | Read access to those stacks. |

## Known issues

* The join tokens are written once, without retrying. If the virtual machine's role on the key vault has not taken effect yet when cloud-init reaches that step, the tokens are not written. Write them by hand, with `docker swarm join-token -q manager` and `docker swarm join-token -q worker` on a manager of the swarm. If the original leader is the only node, use the original leader.
