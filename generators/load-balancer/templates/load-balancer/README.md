# <%= projectName %>

Provisions the load balancers of a Docker swarm on Azure. Each stack provisions:

* A public load balancer. It sends HTTP and HTTPS traffic from the static IP address to the nodes of the swarm.
* An internal load balancer, if `enableInternalLb` is `true`. The managers and workers join the swarm through it.

The load balancers don't hold the nodes. The swarm leader, managers and workers projects add their nodes to the backend pools, which they read from the stack outputs.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An Azure subscription
* The resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. If you set neither, the project fails.
* The stack of the static IP project, in `staticIpStack`. The project reads the address of the public load balancer from its output `id`.
* The stack of the vnet project, in `vnetStack`. The project reads the region of the load balancers from its output `location`, and the subnet of the internal load balancer from its output `privateSubnetIds`.
* Membership of an Entra group with the role Contributor or Network Contributor on the resource group. The project gives no one a role. You also need permission to read the stacks of the resource group, the vnet and the static IP.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`: change it if your resource group project has another name. The other settings ending in `Stack` refer to the other projects of the swarm, named the same way: change them if those projects have other names. Set `enableInternalLb` to `false` for a swarm with only a leader.

* Run `pulumi up`. Provision the load balancers before the swarm leader, which reads this project's stack.

### To destroy the load balancers

```bash
pulumi destroy
```

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `enableInternalLb` | boolean | `false` | If `true`, the project provisions the internal load balancer. Set it to `true` for a swarm with managers or workers. |
| `loadBalancerName` | string | `name`, plus a random suffix | Name of the public load balancer in Azure. Set it to choose the exact name. |
| `name` | string | `<stack>` | Pulumi name of the public load balancer, and prefix of the name of the internal load balancer. |
| `ports` | list of numbers | `80`, `443` | TCP ports of the public load balancer: one rule per port. |
| `protect` | boolean | `false` | Protect the load balancers from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group in Azure. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack, `[<organization>/]<project>[/<stack>][:<output>]`, with the default output `resourceGroupName`. Required if you don't set `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the load balancers in Azure when they are deleted from the stack. |
| `staticIpStack` | string | `<organization>/<prefix>-static-ip/<stack>` | Reference to the static IP's stack, with the default output `id`. |
| `tags` | map | None | Azure tags for the load balancers. |
| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` | Reference to the vnet's stack, with the default outputs `location` and `privateSubnetIds`. |

In the defaults, `<prefix>` is the part of this project's name before its first hyphen. `<organization>` and `<stack>` are the organization and stack of this project.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Load balancer | `loadBalancerName` | The public load balancer, with the Pulumi name `name`. Standard SKU, in the region of the vnet, with the static IP address as its frontend. |
| Load balancer | `<name>-internal-lb` | The internal load balancer, only if `enableInternalLb` is `true`. Standard SKU, in the region of the vnet, with a private frontend address in the first private subnet. |

Each load balancer has one frontend, one backend pool and one health probe, declared in the load balancer resource. The backend pools are empty at first.

### Public load balancer

| Part | Name | Description |
|------|------|-------------|
| Frontend | `frontend` | The static IP address, from the stack of the static IP. |
| Backend pool | `swarm` | The nodes that receive the traffic. |
| Health probe | `http` | TCP on port 80, every 15 seconds. After 2 failed probes, the node gets no more traffic. |
| Rule | `port-<port>` | One per port in `ports`: TCP, from that port of the frontend to the same port of the nodes, through the probe `http`. Idle timeout of 4 minutes, no floating IP. |

The probe always checks port 80, whatever the value of `ports`. A node that doesn't listen on port 80 gets no traffic on any port.

The load balancer keeps the addresses of the clients, so the nodes see the source of each request. A port that you add to `ports` also needs a rule in the private network security group of the vnet.

### Internal load balancer

| Part | Name | Description |
|------|------|-------------|
| Frontend | `frontend` | A dynamic private address in the first private subnet of the vnet. |
| Backend pool | `swarm-internal` | The swarm leader, managers and workers add their network interfaces to it. |
| Health probe | `swarm-join` | TCP on port 2377, every 15 seconds. After 2 failed probes, the node gets no more traffic. |
| Rule | `port-2377` | TCP, from port 2377 of the frontend to the same port of the nodes, through the probe `swarm-join`. Idle timeout of 4 minutes, no floating IP. |

Port 2377 is the management port of Docker swarm. Only the managers, including the leader, listen on it. The workers are in the pool too, but the probe stops traffic to them.

The managers and workers projects need the internal load balancer: if `enableInternalLb` isn't `true`, `pulumi up` fails in these projects. The swarm leader works with or without it.

## Stack outputs

| Output | Description |
|--------|-------------|
| `backendAddressPoolId` | Azure resource ID of the backend pool of the public load balancer. |
| `internalLbBackendAddressPoolId` | Azure resource ID of the backend pool of the internal load balancer. Only if `enableInternalLb` is `true`. |
| `internalLbId` | Azure resource ID of the internal load balancer. Only if `enableInternalLb` is `true`. |
| `internalLbPrivateIp` | Private frontend address of the internal load balancer, to join the swarm. Only if `enableInternalLb` is `true`. |
| `lbId` | Azure resource ID of the public load balancer. |
| `loadBalancerName` | Name of the public load balancer in Azure: the `loadBalancerName` setting, or the name Pulumi gave it. |
| `publicIpId` | Azure resource ID of the static IP address: the `id` output of the stack of the static IP. |

The other projects of the swarm read these outputs through their `loadBalancerStack` setting.
