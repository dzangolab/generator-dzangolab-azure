# <%= projectName %> / <%= stackName %>

Ansible resources to configure and manage the Docker swarm of the `<%= stackName %>` stack, after you provision its nodes. This folder is not a Pulumi project: it provisions no resources.

## Requirements

The folder creates none of these. They must exist before you run the playbooks:

* The key vault, from the key vault project. It must hold the secret `traefik-dashboard-password`. The secrets project creates it if it is in the `passwords` setting.
* The nodes of the swarm, from the managers and workers projects. The original leader, from the swarm leader project, is optional. Your machine must connect to them through SSH, for example through a VPN or the bastion host.
* On your machine: [Ansible](https://docs.ansible.com/), the [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), `htpasswd` and [just](https://just.systems/). Run `az login` as a user who can read the secrets of the key vault.

## Placeholders

Replace these values before you run the playbooks:

| File | Variable | Value |
|------|----------|-------|
| `group_vars/all.yml` | `azure_keyvault_name` | The name of the key vault, if it is `KEY_VAULT_NAME`. Run `pulumi stack output vaultName --stack <%= stackName %>` in the key vault project's folder. |
| `group_vars/all.yml` | `domain` | The domain that Portainer and Traefik use. |
| `group_vars/all.yml` | `ssh_keys` | The names of the keys in `ssh-keys`, without `.pub`, that `just ssh-keys` gives to `deploy_user`. |
| `group_vars/all.yml` | `users__list` | The user accounts. Keep it the same as the `users` setting of the managers and workers projects. |
| `group_vars/traefik.yml` | `traefik__acme_email` | The email that Let's Encrypt sends certificate notices to. |
| `plays/sshd.yml` | `sshd_template` | The folder of the managers project, if it is `MANAGERS_FOLDER`. |

Put the public SSH key of each user in `ssh-keys`, as `<user>.pub`.

## Inventory

The `hosts` file holds no addresses and no personal user names.

* The original leader is the host `swarm_leader`, in `swarm_managers`. In `~/.ssh/config`, map the alias `<%= stackName %>-leader` to its address, such as the `privateIp` output of the swarm leader project, and to your user name.
* The managers and workers are scale sets. After you deploy them, copy the example line under `swarm_managers` and `swarm_workers` for each node.
* `portainer` and `traefik` are the first host of `swarm_managers`. `plays/groups.yml` builds them on each run.

After you destroy the original leader, remove `swarm_leader` from `hosts`. The first host of `swarm_managers` is then a manager node. Run `just docker-labels` again, so that Portainer and Traefik run on the new host.

## Usage

Run `just install` before any other recipe. Run `just` to list the recipes. The recipes pass extra arguments to `ansible-playbook`, for example `just traefik --check`.

After the swarm runs, use the playbooks in this order:

1. `just traefik`
2. `just portainer`
3. Deploy your application stacks. For each application stack, add a playbook and a recipe.

| Recipe | Does |
|--------|------|
| `apt-update` | Updates the apt packages of all hosts. |
| `docker` | Configures the Docker nodes of the swarm: all that the `docker-*` recipes do, plus container log rotation and a daily `docker system prune` on every node. |
| `docker-labels` | Labels the `portainer` and `traefik` nodes, so that their services run there. |
| `docker-networks` | Creates the private and public overlay networks. |
| `docker-nfs` | Makes Docker wait for the NFS share at boot. Docker still starts if the share is missing. |
| `docker-secrets` | Creates a Docker secret from each secret of the key vault in `docker_secrets`. See [Docker secrets](#docker-secrets). |
| `host-services` | Stops and masks host services that the nodes don't use: ModemManager, rpcbind and udisks2. |
| `install` | Installs the collections and roles in `requirements.yml`. |
| `portainer` | Deploys Portainer on the `portainer` hosts. |
| `portainer-down` | Stops Portainer. |
| `ssh-keys` | Sets the SSH keys of `deploy_user` to `ssh_keys`, and removes the other keys. |
| `sshd` | Writes the SSH hardening settings on all the nodes of the swarm. Keeps their SSH port and groups. Reads its template, `nunjucks/sshd_config.njk`, from the managers project. |
| `traefik` | Deploys Traefik and its dashboard on the `traefik` hosts. The dashboard user `admin` has the password `traefik-dashboard-password`, from the key vault. |
| `traefik-down` | Stops Traefik. |
| `users` | Creates the user accounts and their SSH keys. Removes the other accounts. Stops while `users__list` is empty. |

## Docker secrets

The services of your application stacks get their passwords and keys from Docker secrets. To create them from the secrets of the key vault:

1. In `group_vars/all.yml`, list the secrets in `docker_secrets`: the name of each secret in the key vault, and the date of its value.
2. Run `just docker-secrets`.

On the first host of `swarm_managers`, the playbook creates a Docker secret named `<secret>-<date>`, such as `postgres-password-20261206`. Use this name in the stack files of the services.

* It doesn't change a Docker secret that already exists.
* If it can't read a secret from the key vault, it reports the secret and skips it.
* It never prints the values of the secrets.

You can't change a Docker secret. To give a service a new value:

1. Change the date of the secret in `docker_secrets`.
2. Run `just docker-secrets`. It creates `<secret>-<new date>`.
3. In the stack file of the service, change the name of the Docker secret to the new name.
4. Deploy the stack again.

The old Docker secret stays until you remove it with `docker secret rm`.
