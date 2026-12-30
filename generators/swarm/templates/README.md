# <%= projectName %>

The projects of a Docker swarm on Azure, for the `<%= stackName %>` stack: a Pulumi project for each resource, and an Ansible folder. Each project has its own readme, with its settings, resources and outputs.

## Requirements

The swarm needs these, but no project here creates them. Make sure that they exist before you run `pulumi up` in the projects of the swarm.

* The Entra group whose members run `pulumi up`. The entra generator, `yo dzangolab-azure:entra`, can create its project.
* The Entra group `<%- adminGroup %>`, whose members administer the key vault. It can be the same group. The key vault project looks it up by this name, its `adminGroups` setting.
* A Pulumi backend, to store the state of the projects. The Pulumi azure backend generator, `yo dzangolab-azure:pulumi-azure-backend`, can create its project.

## Projects

The table lists the projects in the order of `pulumi up`.

| Project | Folder | Provisions | Reads the stacks of |
|---------|--------|------------|---------------------|
| Resource group | [resource-group](resource-group) | The resource group. | |
| Vnet | [vnet](vnet) | A virtual network with private and public subnets, network security groups, and a NAT gateway for the outbound traffic. | Resource group |
| Static IP | [static-ip](static-ip) | A static public IP address. | Resource group, vnet |
| Disks | [disks](disks) | Managed data disks, for cases that the NFS share doesn't cover. | Resource group |
| NFS | [nfs](nfs) | A storage account with an NFS file share. The vnet connects to it through a private endpoint and a private DNS zone. | Resource group, vnet |
| Key vault | [key-vault](key-vault) | A key vault, and the role assignments of its administrators. | Resource group |
| Secrets | [secrets](secrets) | Secrets in the key vault: random passwords, and values that you give. | Resource group, key vault |
<% if (provisionManagers || provisionWorkers) { -%>
| Load balancer | [load-balancer](load-balancer) | A public load balancer for HTTP and HTTPS traffic, from the static IP address to the nodes of the swarm, and an internal load balancer, through which nodes join the swarm. | Resource group, vnet, static IP |
<% } else { -%>
| Load balancer | [load-balancer](load-balancer) | A public load balancer for HTTP and HTTPS traffic, from the static IP address to the nodes of the swarm. | Resource group, vnet, static IP |
<% } -%>
| Swarm leader | [swarm-leader](swarm-leader) | The virtual machine of the original leader, its network interface, and its access to the key vault. The original leader initializes the swarm, and writes its join tokens to the key vault. | Resource group, vnet, key vault, load balancer, disks or NFS |
<% if (provisionManagers) { -%>
| Swarm managers | [managers](managers) | A virtual machine scale set of managers, its autoscale setting, and its access to the key vault. | Resource group, vnet, key vault, load balancer, disks or NFS |
<% } -%>
<% if (provisionWorkers) { -%>
| Swarm workers | [workers](workers) | A virtual machine scale set of workers, its autoscale setting, and its access to the key vault. | Resource group, vnet, key vault, load balancer, disks or NFS |
<% } -%>
| Ansible folder | [ansible](ansible) | No resources. Use it to configure the swarm after you provision the nodes. | Key vault |

The projects find each other's stacks by their names: `<%= currentFolderName %>-resource-group`, `<%= currentFolderName %>-vnet`, and so on. If you rename a project, change the stack references of the projects that read it.

The `disks` setting of a node names the disks or NFS share that the node mounts. A node reads the stacks of the disks and NFS projects only if its `disks` setting names them.

## Provisioning the swarm

1. Set the variables of the Pulumi backend. We recommend `.env` files, loaded by [direnv](https://direnv.net/), but you can set the variables another way. For `.env`, turn on direnv's `load_dotenv`, once, in `~/.config/direnv/direnv.toml`:

    ```toml
    [global]
    load_dotenv = true
    ```

    All the projects share one backend, so copy the `.env.example` of any project to `.env` in this folder, once. direnv loads the nearest `.env`, here or in a parent folder. For a project with another backend, put a `.env` in that project.

    Check the values: they are made from the name of the Pulumi backend, `<%= backendName %>`. Then run `direnv allow` in the folder of the `.env`. Don't commit a `.env` that holds a passphrase: the projects' `.gitignore` files ignore theirs, but not the one in this folder.
2. In each Pulumi project, in the order of [Projects](#projects), create the stack, then run `pulumi up`. For the nodes, use the order in [Order of the nodes](#order-of-the-nodes).

    ```bash
    pulumi stack init --secrets-provider="$PULUMI_SECRETS_PROVIDER" <%= stackName %>
    pulumi up
    ```

    Every project uses the stack `<%= stackName %>`, whose config is already generated. Without `--secrets-provider`, the stack's secrets use a passphrase instead of the backend's key.
3. Use the Ansible folder to configure the swarm.

### Order of the nodes

The swarm leader project provisions the original leader. The original leader initializes the swarm, and is its first leader. It is necessary only to start the swarm. No other project depends on it.

Provision the nodes of the swarm in this order:

1. Provision the original leader, with the swarm leader project.
<% if (provisionManagers) { -%>
2. Provision the managers, with the managers project. While the original leader is the only node of the swarm, it must be running.
3. Destroy the original leader. The swarm then elects one of the managers as its leader.
<% } -%>
<% if (provisionWorkers) { -%>
<%= provisionManagers ? 4 : 2 %>. Provision the workers, with the workers project.
<% } -%>

A new node can join the swarm if these conditions are true:

* The swarm is running. If the original leader is the only node, it must be running.
* The join tokens are in the key vault, and the new node can read them. The original leader writes them at first boot.
* The new node can get the address of a manager. The internal load balancer gives this address, and sends the request to a running manager.

### Adding nodes

To add nodes to the swarm later:

1. Change the count settings of the managers or workers project.
2. Run `pulumi up` in that project.

### Adding the internal load balancer

To add the internal load balancer to a swarm that has none:

1. In the stack configuration of the load balancer, set `enableInternalLb` to `true`.
2. Run `pulumi up` in the load balancer project.
3. If the original leader exists, run `pulumi up` in the swarm leader project.
4. Run `pulumi up` in the managers or workers projects.

## Not included

* The Entra project, and the Pulumi backend project. See [Requirements](#requirements).
* Services and docs.
