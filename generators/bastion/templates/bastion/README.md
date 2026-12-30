# <%= projectName %>

Provisions a bastion on Azure: one hardened Ubuntu Spot virtual machine for each stack, in the first public subnet of the vnet, with a static public IP address. You connect to the bastion through SSH. From the bastion, you connect to the virtual machines in the private subnets.

At first boot, cloud-init configures the bastion. The bastion sends an email alert for each new network connection, and one every hour while it runs.

The `nunjucks` folder holds the [Nunjucks](https://mozilla.github.io/nunjucks/) templates of the virtual machine's cloud-init data: `cloud-init.ubuntu.njx`, and the files it includes, such as the SSH server's configuration.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* `ssh-keyscan`, on the computer that runs `pulumi up`. The project uses it to add the host keys of the bastion to `~/.ssh/known_hosts`.
* An Azure subscription, with a quota for Spot virtual machines of the size `vmSize` in the region

The project creates none of these. They must exist before it runs:

* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. Without either, the project fails.
* The stack of the vnet project, given by `vnetStack`. The project reads `location`, `publicSubnetIds`, `publicNetworkSecurityGroupId` and `sshPort` from it. There is no setting for the region, the subnet or the network security group.
* The public SSH key of each user in `users`, in the `ssh-keys` folder next to this project's folder. See [Users and SSH keys](#users-and-ssh-keys).
* An SMTP account, to send the alerts.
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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your project has another name. `vnetStack` refers to the project `<%= vnetProjectName %>`: change it if your vnet project has another name.

* Set the required settings that the generated stack config does not have. List the users, each as `{ name, groups }`, under `users` in `Pulumi.<%= stackName %>.yaml`. Then run:

```bash
pulumi config set alertEmail <address>
pulumi config set smtpFrom <address>
pulumi config set smtpHost <host>
pulumi config set smtpUser <user>
pulumi config set --secret smtpPassword <password>
```

* Run `pulumi up`

### To connect through the bastion

Connect to the bastion at `publicIp`, on the SSH port, with your user name. From the bastion, connect to the virtual machines in the private subnets, at their private IP addresses. Use the bastion as a jump host. Don't use agent forwarding: the bastion doesn't allow it. For example, in `~/.ssh/config`:

```
Host <%= stackName %>-bastion
    HostName <publicIp>
    Port <sshPort>
    User alice

Host <%= stackName %>-leader
    HostName <private IP address of the leader>
    Port <sshPort>
    User alice
    ProxyJump <%= stackName %>-bastion
```

Your user and your key must exist on the bastion and on the virtual machine that you connect to.

### To follow cloud-init

```bash
az vm run-command invoke --resource-group <resource group> --name <vmName> \
  --command-id RunShellScript --scripts "cloud-init status; tail -100 /var/log/cloud-init-output.log"
```

### To destroy the bastion

```bash
pulumi destroy
```

If `protect` is `true`, set it to `false` and run `pulumi up` first.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `alertEmail` | string | None | **Required.** Address that receives the alerts. |
| `cloudInitTemplate` | string | `./nunjucks/cloud-init.ubuntu.njx` | Nunjucks template of the cloud-init data. |
| `groups` | list of objects | `sshusers`, `admins` | Groups of the operating system, each as `{ name, ssh, sudo }`. See [Users and SSH keys](#users-and-ssh-keys). |
| `imageOffer` | string | `ubuntu-26_04-lts` | Offer of the virtual machine's image. |
| `imagePublisher` | string | `Canonical` | Publisher of the virtual machine's image. |
| `imageSku` | string | `server` | SKU of the virtual machine's image. |
| `imageVersion` | string | `latest` | Version of the virtual machine's image. |
| `name` | string | `<stack>` | Pulumi name of the virtual machine, and prefix of the names of the other resources. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. When set, `resourceGroupStack` is not read. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `smtpFrom` | string | None | **Required.** Sender address of the alerts. |
| `smtpHost` | string | None | **Required.** Host name of the SMTP server. |
| `smtpPassword` | secret | None | **Required.** Password of the SMTP account. |
| `smtpPort` | number | `465` | Port of the SMTP server. The connection uses TLS from the start. |
| `smtpUser` | string | None | **Required.** User name of the SMTP account. |
| `sshPort` | number | The `sshPort` output of the vnet's stack | Port of the SSH server of the bastion. |
| `tags` | map | None | Azure tags for the resources. |
| `users` | list of objects | None | **Required.** User accounts to create, each as `{ name, groups }`. See [Users and SSH keys](#users-and-ssh-keys). |
| `vmName` | string | `name`, plus a random suffix | Name of the virtual machine in Azure. Set it to choose the name exactly. |
| `vmSize` | string | `Standard_F1als_v7` | Size of the virtual machine: 1 vCPU and 2 GB of memory, enough for a jump host. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, with the default outputs `location`, `publicSubnetIds`, `publicNetworkSecurityGroupId` and `sshPort`. |

In the defaults, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

A reference is `[<organization>/]<project>[/<stack>][:<output>[,<output>...]]`. Names after `:` replace the default outputs, in the same order.

`protect` and `retainOnDelete` apply to every resource of the project, except the entry in `~/.ssh/known_hosts`.

Azure can't resize a Spot virtual machine in place. If you change `vmSize`, Pulumi destroys the virtual machine and creates it again.

### Users and SSH keys

Each entry of `users` creates an account, with Bash as its shell and no password: its users log in with their SSH keys only.

* `name`: the account's name. Its public SSH keys are read from the files of the `ssh-keys` folder next to this project's folder named `<name>.pub`, or starting with `<name>@` or `<name>-`, and ending in `.pub`. A user with no key file gets an account, but can't log in.
* `groups`: the account's groups, comma-separated. Default: `admins`.

```yaml
  <%= projectName %>:users:
    - name: alice
    - name: bob
      groups: sshusers
```

Each entry of `groups` creates a group of the operating system. If you set `groups`, it replaces both default groups.

* `name`: the group's name.
* `ssh`: whether the group's members may log in over SSH.
* `sudo`: whether the group's members may run any command as root, without a password.

| Default group | `ssh` | `sudo` |
|---------------|-------|--------|
| `admins` | `true` | `true` |
| `sshusers` | `true` | `false` |

Azure requires an administrator account. The project creates it as `azureadmin`, with a public key whose private key does not exist: nobody can log in as `azureadmin`.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Public IP address | `<name>-bastion-ip` | Standard SKU, static. |
| Network interface | `<name>-bastion-nic` | In the first public subnet of the vnet, with the public network security group and the public IP address. Its private IP address is dynamic. |
| Virtual machine | `vmName` | A Spot virtual machine with no maximum price, of size `vmSize`, from the image given by the `image…` settings, with a Premium SSD OS disk, in the region of the vnet. Its Pulumi name is `name`, and its computer name `<name>-bastion`. |
| Local command | `<name>-bastion-known-hosts` | Runs on the computer that runs `pulumi up`. See [Host keys](#host-keys). |

Azure can evict the Spot virtual machine if it needs the capacity. Azure then deletes the virtual machine and its OS disk. The public IP address and the network interface stay. To create the virtual machine again, run `pulumi up`.

The cloud-init data is read only when the virtual machine is created. Changing a setting that goes into it, such as `users`, `groups`, `sshPort` or the SMTP settings, does not change an existing virtual machine: Pulumi ignores the change. To apply it, create the virtual machine again, for example with `pulumi up --replace` and the URN of the virtual machine.

## First boot

At first boot, cloud-init:

1. installs `mailutils`, `msmtp` and `msmtp-mta`;
2. creates the groups and the users, with their SSH keys, and lets the members of each group with `sudo: true` run any command as root, without a password;
3. configures the SSH server: it listens on the SSH port, accepts keys only, and lets in only the members of the groups whose `ssh` is `true`. It allows TCP forwarding, but not agent forwarding, X11 forwarding or tunnels;
4. configures `msmtp` to send email through the SMTP account;
5. starts the two [alerts](#alerts);
6. generates new SSH host keys, ed25519 and RSA.

### Alerts

The bastion sends both alerts to `alertEmail`:

* **New connections.** Every 20 seconds, the `monitor-outbound` service checks the connections of the bastion. It sends an alert with the remote addresses that were not in the previous check, inbound ones included, such as the SSH session of a user. To see its log, run `journalctl -t monitor-outbound -f`.
* **Uptime.** Every hour after boot, the `vm-uptime-alert` timer sends an alert with the time since boot, as a reminder to stop the bastion when you don't use it.

## Host keys

After Azure creates the virtual machine, the command `<name>-bastion-known-hosts` scans the SSH host keys of the bastion on the SSH port, and adds them to `~/.ssh/known_hosts` on the computer that runs `pulumi up`. It tries up to 30 times, at 10-second intervals. If the bastion doesn't answer, the command fails. When you destroy the stack, the command removes the lines of the bastion from that file.

When Azure replaces the virtual machine, for example after a change of `vmSize`, the command removes the old lines and scans the new host keys.

Other computers don't get the host keys. Their users accept the keys when they first connect.

## Stack outputs

| Output | Description |
|--------|-------------|
| `privateIp` | Private IP address of the bastion, in the public subnet. |
| `publicIp` | Public IP address of the bastion. Connect to this address. |
| `vmId` | Azure resource ID of the virtual machine. |
| `vmName` | Name of the virtual machine in Azure: the `vmName` setting, or the name Pulumi gave it. |

No other project reads these outputs. Use `publicIp` in your SSH config.

## Permissions

| To | You need |
|----|----------|
| Create the public IP address, the network interface and the virtual machine, and join the subnet and the network security group | Virtual Machine Contributor and Network Contributor, or Contributor, on the resource group. |
| Read the stacks that the project refers to | Read access to those stacks. |

The project doesn't give a role to anyone.

## Known issues

* Cloud-init generates new host keys at the end of the first boot, after the SSH server starts. The command `<name>-bastion-known-hosts` can scan the host keys before that. `~/.ssh/known_hosts` then holds the old keys, and SSH refuses to connect. Remove the lines of the bastion from the file, and connect again.
* On macOS, when you destroy the stack, a backup of `~/.ssh/known_hosts` stays, named `known_hosts-e`. The cause is `sed -i -e`, which macOS reads differently from Linux.
