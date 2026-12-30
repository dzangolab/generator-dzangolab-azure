# <%= projectName %>

Provisions the manager nodes of a Docker swarm on Azure: one virtual machine scale set of Ubuntu virtual machines for each stack, its autoscale setting, and its access to the key vault. Each virtual machine sets itself up at first boot, and joins the swarm as a manager.

The cloud-init template of the virtual machines is `nunjucks/cloud-init.ubuntu.njx`, with the files it includes. The project renders it with the stack's settings, and passes the result to the virtual machines as their custom data.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. Without either, the project fails.
* The stack of the vnet project, given by `vnetStack`. The project reads the region of the scale set from its output `location`: there is no setting for the region.
* The stack of the key vault project, given by `keyVaultStack`.
* A running swarm. If the original leader is the only node of the swarm, it must be running. See [Joining the swarm](#joining-the-swarm).
* The join token of the managers, in the key vault, as the secret `swarm-manager-token`. The original leader writes it at first boot.
* The stack of the load balancer project, given by `loadBalancerStack`, with its internal load balancer: `enableInternalLb` set to `true`. Without it, the outputs this project reads don't exist, and the project fails. After you enable it, run `pulumi up` on the load balancer. If the original leader exists, run `pulumi up` on the swarm leader project. The original leader then joins the internal load balancer. Then run this project.
* The stacks named in `disks`, if any, such as the stack of the NFS project.
* A public SSH key for each user in `users`, in the `ssh-keys` folder next to this project's folder. See [Users and groups](#users-and-groups).
* Optionally, a [NetBird](https://netbird.io/) setup key. See [NetBird](#netbird).
* An SMTP relay, to send the virtual machines' email.
* Membership of an Entra group with these permissions:

| To | You need |
|----|----------|
| Create the scale set and its autoscale setting, and put its virtual machines in the subnet and the load balancers' backend pools | Contributor on the resource group. |
| Give the scale set's identity its role on the key vault | The right to assign roles on the key vault, such as Owner, User Access Administrator or Role Based Access Control Administrator. |

You also need permission to read the stacks the project reads.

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

* Set the required settings

```bash
pulumi config set alertEmail devops@example.com
pulumi config set smtpFrom noreply@example.com
pulumi config set smtpHost smtp.example.com
pulumi config set smtpUser acme
pulumi config set --secret smtpPassword
pulumi config set --path 'users[0].name' alice
```

* Optionally, set the NetBird setup key. See [NetBird](#netbird).

```bash
pulumi config set --secret netbirdSetupKey
```

* Run `pulumi up`

### To destroy the managers

`protect` and `retainOnDelete` are `true`. To delete the scale set, set `protect` to `false`, run `pulumi up`, then run:

```bash
pulumi destroy
```

With `retainOnDelete` set to `true`, the resources stay in Azure: delete them there yourself.

To remove all the managers for a while instead, see [Autoscaling](#autoscaling).

## Settings

```yaml
config:
  <%= projectName %>:alertEmail: devops@example.com
  <%= projectName %>:disks:
    - stack: organization/<%= projectName.split("-")[0] %>-nfs/<%= stackName %>
      mountPath: /mnt/nfs
      type: nfs
  <%= projectName %>:maxCount: 3
  <%= projectName %>:minCount: 3
  <%= projectName %>:name: <%= stackName %>
  <%= projectName %>:netbirdSetupKey:
    secure: <encrypted>
  <%= projectName %>:protect: "true"
  <%= projectName %>:resourceGroupStack: <%= resourceGroupProjectName %>
  <%= projectName %>:retainOnDelete: "true"
  <%= projectName %>:smtpFrom: noreply@example.com
  <%= projectName %>:smtpHost: smtp.example.com
  <%= projectName %>:smtpPassword:
    secure: <encrypted>
  <%= projectName %>:smtpUser: acme
  <%= projectName %>:tags:
    env: <%= stackName %>
  <%= projectName %>:users:
    - name: alice
    - name: bob
      groups: sshusers
  <%= projectName %>:vmSize: Standard_D4as_v6
```

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `alertEmail` | string | None | Required. Email address the virtual machines send their alerts to. |
| `cloudInitTemplate` | string | `./nunjucks/cloud-init.ubuntu.njx` | Path of the cloud-init template, from the folder Pulumi runs in. |
| `disks` | list of objects | None | Disks to mount on each virtual machine. See [Disks](#disks). |
| `groups` | list of objects | `sshusers`, `admins`, `data` | Linux groups to create, each as `{ name, ssh, sudo }`. See [Users and groups](#users-and-groups). |
| `imageOffer` | string | `ubuntu-26_04-lts` | Offer of the virtual machines' image. |
| `imagePublisher` | string | `Canonical` | Publisher of the virtual machines' image. |
| `imageSku` | string | `server` | SKU of the virtual machines' image. |
| `imageVersion` | string | `latest` | Version of the virtual machines' image. |
| `keyVaultStack` | string | `<organization>/<prefix>-key-vault/<stack>` | Reference to the key vault's stack, with the default outputs `id` and `vaultName`. |
| `loadBalancerStack` | string | `<organization>/<prefix>-load-balancer/<stack>` | Reference to the load balancer's stack, with the default outputs `backendAddressPoolId`, `internalLbBackendAddressPoolId` and `internalLbPrivateIp`. |
| `maxCount` | number | `3` | Maximum number of managers. See [Autoscaling](#autoscaling). |
| `minCount` | number | `3` | Minimum number of managers, and the number the scale set starts with. See [Autoscaling](#autoscaling). |
| `name` | string | `<stack>` | Pulumi name of the scale set, and prefix of the names of the other resources. |
| `netbirdManagementUrl` | string | NetBird's cloud | URL of a self-hosted NetBird management server, such as `https://netbird.example.com`. Only if you set `netbirdSetupKey`. |
| `netbirdSetupKey` | string | None | Secret. NetBird setup key. The virtual machines use it to join the NetBird network. If you don't set it, the virtual machines don't use NetBird. See [NetBird](#netbird). |
| `osDiskSizeGb` | number | `30` | Size of each virtual machine's OS disk, in GiB. |
| `packages` | list of strings | None | Extra apt packages to install on the virtual machines. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. When set, `resourceGroupStack` is not read. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `smtpFrom` | string | None | Required. Sender address of the virtual machines' email. |
| `smtpHost` | string | None | Required. Host name of the SMTP relay. |
| `smtpPassword` | string | None | Required, secret. Password of the SMTP relay. |
| `smtpPort` | number | `465` | Port of the SMTP relay. The connection uses TLS from the start, without STARTTLS. |
| `smtpUser` | string | None | Required. User name on the SMTP relay. |
| `sshPort` | number | The `sshPort` output of the vnet's stack | SSH port of the virtual machines. |
| `swapFile` | string | `/swapfile` | Path of the swap file. |
| `swapSize` | number | `0` | Size of the swap file, in MB. `0` means no swap. |
| `tags` | map | None | Azure tags put on the scale set and its autoscale setting. |
| `users` | list of objects | None | Required. Users to create on the virtual machines, each as `{ name, groups }`. See [Users and groups](#users-and-groups). |
| `vmScaleSetName` | string | `name`, plus a random suffix | Name of the scale set in Azure. Set it to choose the name exactly. |
| `vmSize` | string | `Standard_B4ms` | Size of the virtual machines. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, with the default outputs `location`, `privateNetworkSecurityGroupId`, `privateSubnetIds` and `sshPort`. |

In the defaults, `<prefix>` is the part of this project's name before its first hyphen, such as `acme` for `acme-managers`. `<organization>` and `<stack>` are the organization and stack of this project.

A reference is `[<organization>/]<project>[/<stack>][:<output>[,<output>]]`. Names after `:` replace the default outputs, in the same order.

The generated stack config sets `protect` and `retainOnDelete` to `true`, and `minCount` and `maxCount` to your answer to *How many managers?*.

### Users and groups

Each entry of `users` creates a Linux user with Bash as its shell and no password, in the groups given by `groups`, a comma-separated list: `admins` when not set. Every user is also added to the groups `docker` and `data`.

The project reads each user's public SSH keys from the `ssh-keys` folder next to this project's folder. For a user named `alice`, it reads every file named `alice.pub`, or starting with `alice@` or `alice-` and ending in `.pub`. A user with no key file is created, but can't log in.

Each entry of `groups` creates a Linux group. `ssh: true` lets its members log in through SSH. `sudo: true` lets them run any command as root, without a password. The default groups are:

| Group | SSH | Sudo |
|-------|-----|------|
| `admins` | Yes | Yes |
| `data` | No | No |
| `sshusers` | Yes | No |

Setting `groups` replaces all three. Keep a group named `data`: the cloud-init template adds every user to it.

Azure requires an administrator account on each virtual machine. The project creates it as `azureadmin`, with a public SSH key that has no private key, no shell and a locked password: nobody can log in as `azureadmin`.

### NetBird

If you set `netbirdSetupKey`, each virtual machine installs [NetBird](https://netbird.io/) at first boot, and joins the NetBird network with this key. It joins NetBird's cloud, or the self-hosted server in `netbirdManagementUrl`.

If you don't set `netbirdSetupKey`, the virtual machines don't install NetBird. The project ignores `netbirdManagementUrl`.

### Disks

Each entry of `disks` mounts a disk on every virtual machine, at `mountPath`. An NFS share, with `type: nfs`, is given by one of:

* `stack`: a reference to the stack of an NFS project, with the default output `mountPath`.
* `id`: the share itself, as `<host>:/<path>`.

The share is mounted with NFS 4.1. Entries with another type, or no type, are managed disks, given by `id` or by `stack` and `index`: see [Known issues](#known-issues). An entry with neither `id` nor `stack` makes the project fail. An entry whose `mountPath` is already used is skipped, with a warning.

Each mount point belongs to `azureadmin` and the group `data`, which every user is in.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Virtual machine scale set | `vmScaleSetName` | Ubuntu virtual machines of size `vmSize`, in the region of the vnet, with a system-assigned managed identity. Its Pulumi name is `name`. |
| Autoscale setting | `<name>-managers-autoscale` | Keeps the number of managers between `minCount` and `maxCount`. See [Autoscaling](#autoscaling). |
| Role assignment | `<name>-managers-kv-role` | Key Vault Secrets User, on the key vault, for the scale set's managed identity: it lets the managers read the swarm's join token. |

Each virtual machine has:

* A computer name in Azure that starts with `manager-`.
* An OS disk of `osDiskSizeGb` GiB, Premium SSD.
* One network interface, `<name>-managers-nic`, in the first private subnet of the vnet, with the vnet's private network security group, and no public IP address.
* Membership of two backend pools: the public load balancer's, which sends it HTTP and HTTPS, and the internal load balancer's, which other nodes join the swarm through.

The scale set's upgrade policy is manual: a change to the virtual machines' configuration, such as `vmSize` or the cloud-init template, only applies to virtual machines created after the change. Reimage or replace the existing ones to apply it to them.

## Setting up the virtual machines

At first boot, cloud-init sets up each virtual machine:

* It installs Docker, fail2ban and msmtp, upgrades the system's packages, and installs `packages`.
* It names the host `<prefix>-manager-<n>`, where `<n>` is the virtual machine's index in the scale set plus 1, on three digits: `<%= projectName.split("-")[0] %>-manager-001`.
* It sets up SSH on `sshPort`, with key authentication only, for the groups with `ssh: true`.
* It sets up msmtp to send email through the SMTP relay.
* If you set `netbirdSetupKey`, it joins the NetBird network with this key, with NetBird's SSH server allowed.
* It mounts the entries of `disks`, and adds a swap file when `swapSize` is not `0`.
* It starts a service that sends an email to `alertEmail` whenever the virtual machine opens a new outbound connection.
* It limits the size of Docker's logs, and starts a timer that prunes Docker's unused containers, images, volumes and build cache every day.
* It joins the swarm as a manager. See [Joining the swarm](#joining-the-swarm).

## Joining the swarm

Each virtual machine joins the swarm in these steps:

1. It gets an access token for its managed identity.
2. It uses the access token to read the secret `swarm-manager-token` from the key vault.
3. It joins the swarm with the join token, through the private IP address of the internal load balancer, on port 2377. The internal load balancer sends the request to a running manager.

The managers don't depend on the original leader, or on the stack of the swarm leader project. After the first managers join the swarm, you can destroy the original leader. The swarm then elects one of the managers as its leader.

Leaving the swarm is just as automatic:

* Azure warns a virtual machine 5 minutes before deleting it, such as when the scale set scales in. On that warning, the virtual machine demotes itself to a worker, then leaves the swarm.
* Every 10 minutes, each manager removes the nodes whose status is `Down` from the swarm, such as the ones deleted before they could leave. Only the swarm's current leader can remove them.

## Autoscaling

The autoscale setting has a single profile, with no rule: it keeps the scale set at `minCount` managers. `maxCount` is the upper bound of the profile, but no rule ever scales out to it. To change the number of managers, change `minCount`, and `maxCount` if needed, then run `pulumi up`.

A swarm stays available while a majority of its managers is up, so give it an odd number of managers. Include the original leader while it exists.

To remove all the managers for a while, without destroying the scale set, set `minCount` and `maxCount` to `0`, then run `pulumi up`. Each manager leaves the swarm before it is deleted. The scale set, its identity and its role assignment remain.

## Stack outputs

| Output | Description |
|--------|-------------|
| `vmScaleSetName` | Name of the scale set in Azure: the `vmScaleSetName` setting, or the name Pulumi gave it. |
| `vmssId` | Azure resource ID of the scale set. |

No other project reads these outputs.

## Known issues

* Managed disks in `disks`, with a type other than `nfs`, are not attached to the virtual machines: the scale set has no data disks. Each virtual machine waits 120 seconds for each such disk, then stops setting up its disks. A managed disk can't be shared by the virtual machines of a scale set anyway: use NFS shares.
* The role assignment is created after the scale set, so the first virtual machines may boot before they are allowed to read the join token. Such a virtual machine doesn't join the swarm, and doesn't try again: reimage it once the role assignment exists.
