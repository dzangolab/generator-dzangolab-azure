# <%= projectName %>

Provisions self-hosted [Pulumi backends](https://www.pulumi.com/docs/iac/concepts/state-and-backends/) on Azure: one backend for each stack. A backend is an Azure storage account with a Blob Storage container, where other Pulumi projects store their state, and, optionally, a key vault and a key, which encrypt the secrets of those projects' stacks.

Typically, each backend holds the state of one group of related Pulumi projects, such as all the projects of a swarm, and the stack is named after that group, such as `<%= stackName %>`, which is also the name of the backend.

## Requirements

The project creates none of these: they must exist before it runs.

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* The [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`.
* [direnv](https://direnv.net/), with `load_dotenv` turned on, to load the environment variables in `.env`.
* The roles of whoever runs the project: see [Running the project](#running-the-project).
* An Azure resource group, given by `resourceGroupName`. If it does not exist, the project fails before it provisions anything.
* The passphrase of the project's own secrets: see [The project's own state](#the-projects-own-state).
* The users of the backend, who will be using it in other Pulumi projects: either their accounts, for the Entra group that the project creates from `usersGroup`, or existing Entra groups, given by `groups`.

## The project's own state

The project cannot store its state in a backend it provisions. Its state is in a local backend, the folder `.local/` of the project, which is versioned with the rest of the project. `.env` sets `PULUMI_BACKEND_URL` to `file://./.local`. Pulumi resolves this path from the folder where it runs, so run Pulumi in the project folder.

The project depends on no Azure resource for its own state, so it can provision everything a backend needs, storage account included, and whoever runs it needs no data-plane role.

The secrets of the project's own stacks are encrypted with a passphrase, given to Pulumi by `PULUMI_CONFIG_PASSPHRASE` in `.env`. Keep it in a password manager or a secret store shared by whoever runs the project: without it, the secrets of the project's stacks can't be decrypted.

### Several people running the project

A local backend has no lock shared between copies of the project:

* Commit and push `.local/` after each `pulumi up` or `pulumi destroy`, so that the next run starts from the current state.
* Pull before running the project, and don't run it from two copies at the same time.

## Environment variables

Copy `.env.example` to `.env`. It sets these variables:

| Name | Description |
|------|-------------|
| `AZURE_SUBSCRIPTION_ID` | **Required.** Azure subscription of the resource group. The generator sets it. If it is empty, `az account show --query id` gives the one of the `az login` account. |
| `AZURE_TENANT_ID` | **Required.** Entra tenant of the key vaults, and of the groups. The generator sets it. If it is empty, `az account show --query tenantId` gives the one of the `az login` account. |
| `PULUMI_BACKEND_URL` | `file://./.local`. Don't change it. See [The project's own state](#the-projects-own-state). |
| `PULUMI_CONFIG_PASSPHRASE` | **Required.** Passphrase of the project's own secrets. Set it. See [The project's own state](#the-projects-own-state). |

The project fails if `AZURE_SUBSCRIPTION_ID` or `AZURE_TENANT_ID` is not set.

direnv loads `.env` only with `load_dotenv` turned on, once, in `~/.config/direnv/direnv.toml`:

```toml
[global]
load_dotenv = true
```

`.env` contains the passphrase, so Git ignores it. Git keeps `.env.example` instead. After each change to `.env`, run `direnv allow` again. Until you do, direnv doesn't load the file.

## Usage

### Provisioning a backend

1. Prepare the project:

    ```bash
    az login
    cp .env.example .env
    # In .env, check the subscription and the tenant, and set the passphrase
    direnv allow
    npm install
    ```

2. Create the stack. Its secrets are encrypted with the passphrase. Its config, `Pulumi.<%= stackName %>.yaml`, is already generated:

    ```bash
    pulumi stack init <%= stackName %>
    ```

3. Edit `Pulumi.<stack>.yaml` (see [Stack configuration](#stack-configuration)).

4. Provision the backend:

    ```bash
    pulumi up
    ```

5. Set `protect` and `retainOnDelete` to `true`, and run `pulumi up` again.

6. Commit and push `Pulumi.<stack>.yaml` and `.local/`.

### Changing a backend

To change a backend later, for example to give access to another group:

1. Select its stack: `pulumi stack select <stack>`.
2. Set `protect` and `retainOnDelete` to `false`, and run `pulumi up`.
3. Make the change, and run `pulumi up`.
4. Set `protect` and `retainOnDelete` to `true`, and run `pulumi up`.
5. Commit and push `Pulumi.<stack>.yaml` and `.local/`.

To give access to more users, add their emails to `usersGroup.members`, and run `pulumi up`: `protect` and `retainOnDelete` can stay `true`. Don't add them to that group in Entra: once `members` lists anyone, the next `pulumi up` removes the people it doesn't list. An empty list changes nothing: remove the last member in Entra.

For a group given by `groups`, add them to the group instead: this project doesn't need to run.

### Destroying a backend

1. Remove the storage account's lock, if it was set by hand. A lock set by this project is deleted by `pulumi destroy`, before the storage account.
2. Select the stack, set `protect` and `retainOnDelete` to `false` and, if the container holds any state, `forceDestroy` to `true`; run `pulumi up`.
3. Run `pulumi destroy`.
4. Commit and push `.local/`.

Destroying a backend also deletes the group created from `usersGroup`, and every role given to that group, in this project or elsewhere.

Destroying a backend deletes its storage account, and with it the state of every stack stored in the backend. Soft delete doesn't apply: it only recovers containers and blobs of a storage account that still exists.

Azure only soft-deletes the key vault and its key, and keeps them for `keyDeletionWindow` days. Once they are purged, the secrets of the stacks stored in the backend can no longer be decrypted.

#### Purging the key vault

To remove the key vault and its key for good, purge the vault, which also purges the key. This can't be undone.

```bash
az keyvault list-deleted -o table
az keyvault purge --name <vaultName>
```

#### Restoring the key vault and the key

After an accidental `pulumi destroy`, and before they are purged, recover the key vault and the key, and import them into the stack. In these commands, `<name>` is the `name` setting, `<vaultName>` the `vaultName` setting or its default, and `<resourceGroupName>` the `resourceGroupName` setting or its default.

1. Select the stack: `pulumi stack select <stack>`.

2. Recover the key vault and the key:

    ```bash
    az keyvault list-deleted -o table
    az keyvault recover --name <vaultName>
    az keyvault key list-deleted --vault-name <vaultName> -o table
    az keyvault key recover --vault-name <vaultName> --name <name>-backend-key
    ```

3. Import them into the stack, with the stack's Azure provider:

    ```bash
    PROVIDER="azure=urn:pulumi:<stack>::<%= projectName %>::pulumi:providers:azure-native::azure"
    VAULT_ID="/subscriptions/$AZURE_SUBSCRIPTION_ID/resourceGroups/<resourceGroupName>/providers/Microsoft.KeyVault/vaults/<vaultName>"

    pulumi import azure-native:keyvault:Vault <name> "$VAULT_ID" --provider "$PROVIDER"
    pulumi import azure-native:keyvault:Key <name>-backend-key "$VAULT_ID/keys/<name>-backend-key" --provider "$PROVIDER"
    ```

    If the stack no longer has the provider, run `pulumi up` first: it creates the provider, and fails to create the key vault, which already exists.

4. Run `pulumi up`, then protect the stack again and commit and push `.local/`.

## Who can use the generated backend

Two sets of people are involved: whoever runs this project, to provision the backend, and the users of the backend, who store the state of their own Pulumi projects in it. See [Permissions](#permissions) for the roles of each.

There are three ways to set them up.

### A group created by this project

Set `usersGroup` to the name, the members and the owners of the group. The project creates the Entra group, and gives it the roles listed in [Using a backend](#using-a-backend), on that backend only. Whoever runs this project is given the roles listed in [Running the project](#running-the-project) by hand.

This is the simplest way to give other developers access to the backend: no group has to exist first. The group has no other role. To provision the resources of their projects, its members also need the roles of those projects, such as those given by the Entra project.

### One group for both

A single Entra group both runs this project and uses its backend:

1. Create the group by hand, with at least its first members.
2. Give the group, by hand, the roles listed in [Running the project](#running-the-project).
3. Set `groups` to the group's object ID. This project then gives the group the roles listed in [Using a backend](#using-a-backend).

Only the group, and the roles to run this project, are set up by hand: the backend can't rely on the Entra project, whose own state needs a backend.

Every member of the group can then also:

* delete any backend's storage account and key vault, and with them the state of every stack stored in that backend, unless the storage account has a lock they can't remove: see [Locks](#locks);
* give themselves access to every backend, through Role Based Access Control Administrator.

For a small team whose members already manage all the resources, this is usually acceptable.

### Separate groups or permissions

Whoever runs this project is given the roles listed in [Running the project](#running-the-project) by hand, as a user or through a group of their own. The users of the backend are in another group, whose members and permissions are managed by the Entra project: that project gives the group the roles listed in [Using a backend](#using-a-backend), along with its other permissions. `groups` is then left empty.

The Entra project's `roleAssignments` accepts **Storage Blob Data Contributor** and **Key Vault Crypto User**, but gives them on the whole resource group, so on every backend in it.

### Soft delete

The project turns on [soft delete](https://learn.microsoft.com/azure/storage/blobs/soft-delete-container-overview) for the storage account's containers and blobs, so that a container or a stack's state deleted by mistake can be recovered, for `containerDeleteRetentionDays` and `blobDeleteRetentionDays` days. Soft delete doesn't protect the storage account itself: deleting it deletes the state of every stack stored in the backend, for good.

### Locks

We recommend a `CanNotDelete` [lock](https://learn.microsoft.com/azure/azure-resource-manager/management/lock-resources) on each backend's storage account. Only an Owner or a User Access Administrator can create or remove a lock. There are two ways to set it:

* **By hand**, by an Owner or a User Access Administrator, once the backend is provisioned. Whoever runs this project, with only the roles listed in [Running the project](#running-the-project), can't remove it. This is the stronger protection.
* **By this project**, with `lock` set to `true`. Whoever runs the project then needs Owner or User Access Administrator, and can remove the lock by setting `lock` to `false` or by destroying the backend. The lock still protects the storage account from deletion outside this project, by mistake or by anyone else.

## Using a backend in other projects

In each Pulumi project whose state the backend holds, set in `.env`:

```bash
AZURE_STORAGE_ACCOUNT=<storage account>
PULUMI_BACKEND_URL=azblob://<container>
PULUMI_SECRETS_PROVIDER=azurekeyvault://<vault>.vault.azure.net/keys/<key>
```

`AZURE_STORAGE_ACCOUNT` is the `storageAccountName` output, `PULUMI_BACKEND_URL` the `pulumiBackendUrl` output, and `PULUMI_SECRETS_PROVIDER` the `pulumiSecretsProviderUrl` output. Then create the stacks with the command given by the `pulumiStackInitCommand` output, which sets the secrets provider:

```bash
pulumi stack init --secrets-provider='azurekeyvault://<vault>.vault.azure.net/keys/<key>' <project>.<stack>
```

Only the members of the backend's groups, and the users given the same roles some other way, can use it: see [Using a backend](#using-a-backend).

## Stack configuration

```yaml
config:
  <%= projectName %>:protect: true
  <%= projectName %>:retainOnDelete: true
  <%= projectName %>:usersGroup:
    displayName: acme-backend-users
    members: ["alice@acme.com", "bob@acme.com"]
    owners: ["alice@acme.com"]
```

### Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `blobDeleteRetentionDays` | number | `7` | Number of days, from 1 to 365, during which Azure keeps deleted or overwritten blobs, such as a stack's state, before deleting them for good. |
| `containerDeleteRetentionDays` | number | `7` | Number of days, from 1 to 365, during which Azure keeps a deleted container before deleting it for good. |
| `containerName` | string | `name` | Name of the blob container. If the container of an existing backend has another name, set `containerName` to it: a change of `containerName` replaces the container. |
| `forceDestroy` | boolean | `false` | Delete the container even when it holds state. When `false`, deleting a backend whose container holds state fails. |
| `groups` | list of strings | `[]` | Object IDs of the Entra groups whose members can use the generated backend. The groups must already exist. When it is empty and `usersGroup` is not set, the project gives no access to the backend: see [Using a backend](#using-a-backend). |
| `keyDeletionWindow` | number | `30` | Number of days, from 7 to 90, during which Azure keeps the key vault and its key once they are deleted. |
| `location` | string | `germanywestcentral` | Azure region of the storage account and of the key vault. |
| `lock` | boolean | `false` | Add a `CanNotDelete` lock to the storage account. When `true`, whoever runs the project needs Owner or User Access Administrator: see [Locks](#locks). |
| `name` | string | `<stack>` | Name of the backend, and prefix of the names of its resources. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | `pulumi-backends` | Resource group where the storage account and the key vault are created. We recommend a resource group of its own, distinct from any resource group provisioned by the generators. |
| `retainOnDelete` | boolean | `false` | Keep the resources in Azure when they are deleted from the stack. |
| `secretsProvider` | string | `azurekv` | Secrets provider of the stacks stored in the backend: `azurekv`, for a key vault and a key, or `passphrase`. |
| `storageAccountName` | string | `name`, lowercased, without the characters other than letters and digits, truncated to 24 characters | Name of the storage account. Set it when two stacks would get the same name, or when the name is already taken in Azure. |
| `usersGroup` | object | None | Entra group to create for the users of the backend: `displayName` (required), and `members` and `owners`, as emails. Each email must have an account: if one has none, the project fails before it provisions anything. Without `owners`, whoever creates the group is its owner. |
| `vaultName` | string | `name`, truncated to 24 characters | Name of the key vault. Set it when two stacks would get the same vault name, or when the name is already taken in Azure. |

The generated stack config sets `protect` and `retainOnDelete` to `false`: set them to `true` once the backend is provisioned. See [Provisioning a backend](#provisioning-a-backend).

Storage account and key vault names are global to Azure and limited to 24 characters, hence the truncated defaults. Storage account names also allow only lowercase letters and digits: the name `production-eu` gives the storage account `productioneu` and the vault `production-eu`.

The groups in `groups` are given by object ID, not by name, so the project doesn't need to look them up in Entra. Find a group's object ID with `az ad group show --group <name> --query id -o tsv`.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Storage account | `storageAccountName` | Standard, locally redundant, in `location`, with no public access to blobs, and soft delete for blobs and containers. |
| Management lock | `<name>-backend-lock` | `CanNotDelete` lock on the storage account. Only when `lock` is `true`. |
| Blob container | `containerName` | The backend, in the storage account, with no public access. |
| Entra group | `usersGroup.displayName` | A security group, with its members and owners. Only when `usersGroup` is set. |
| Role assignment | `<name>-backend-<group>` | One per group: **Storage Blob Data Contributor** on the container, to read and write the state. |
| Key vault | `vaultName` | Standard SKU, in `location`, with Azure RBAC authorization and soft delete. Only with the `azurekv` secrets provider. |
| Role assignment | `<name>-backend-kv-<group>` | One per group: **Key Vault Crypto User** on the key vault, to encrypt and decrypt secrets. Only with the `azurekv` secrets provider. |
| Key | `<name>-backend-key` | RSA 2048-bit key, in the key vault, used as the secrets provider. Only with the `azurekv` secrets provider. |

In the names of the role assignments, `<group>` is the object ID of a group in `groups`, or `users` for the group created from `usersGroup`.

The stack also holds an Azure provider, `azure`, set to `AZURE_SUBSCRIPTION_ID` and `AZURE_TENANT_ID`, with `usersGroup` an Entra provider, `entra`, set to `AZURE_TENANT_ID`, and a local command, `<name>-backend-container-check`, which creates nothing: when the container is deleted, it first checks with the Azure CLI that the container holds no state, unless `forceDestroy` is `true`.

## Stack outputs

| Output | Description |
|--------|-------------|
| `containerName` | Name of the blob container. |
| `pulumiBackendLoginCommand` | `pulumi logout && pulumi login azblob://<container>`. Needs `AZURE_STORAGE_ACCOUNT`, set in `.env` to `storageAccountName`. |
| `pulumiBackendUrl` | `azblob://<container>`, the value of `PULUMI_BACKEND_URL` in other projects. |
| `pulumiSecretsProviderUrl` | `azurekeyvault://<vault>.vault.azure.net/keys/<key>`, the value of `PULUMI_SECRETS_PROVIDER` in other projects. Only with the `azurekv` secrets provider. |
| `pulumiStackInitCommand` | The `pulumi stack init` command for other projects, with the secrets provider. |
| `storageAccountName` | Name of the storage account, the value of `AZURE_STORAGE_ACCOUNT` in other projects. |

## Permissions

Two sets of permissions are involved: those of whoever runs this project, set up by hand, and those of the users of each backend, given by this project. Azure separates the control plane, which manages resources, from the data plane, which reads and writes their content: even the subscription's Owner can't read the state or use a key without a data-plane role.

### Running the project

These are the only roles set up by hand: this project can't give them to itself. Give them to whoever runs the project, or to a group they belong to. That user or group is not part of the project's configuration.

| Role | Scope | Purpose |
|------|-------|---------|
| Contributor, or Storage Account Contributor and Key Vault Contributor | The resource group `resourceGroupName` | Create the storage accounts, the containers, the key vaults and the keys. |
| Role Based Access Control Administrator, limited to assigning **Storage Blob Data Contributor** and **Key Vault Crypto User** | The resource group `resourceGroupName` | Give the backends' groups their roles. |
| Owner or User Access Administrator | The resource group `resourceGroupName` | Create and delete the storage accounts' locks. Only when `lock` is `true`. |

With `usersGroup`, whoever runs the project also needs permission to create an Entra group. A member account has it, unless the tenant disables "Users can create security groups": it then needs Groups Administrator or User Administrator. A guest account also needs permission to search the directory, such as the Directory Readers role. To change the group later, they must be one of its owners, or have one of these administrator roles: include them in `owners`.

All are control-plane roles: the project's own state is local, so running the project needs no data-plane role.

Administrators don't automatically have these roles:

* An Owner of the subscription, or of the resource group `resourceGroupName`, has all these permissions, without the limit on the roles it can assign, and can run the project as is.
* A Contributor can create the resources, but not the role assignments or the lock.
* A User Access Administrator can only create role assignments and locks.
* An Entra Global Administrator has no permissions on Azure resources by default. It can turn on *Access management for Azure resources*, which makes it User Access Administrator of every subscription, and then give itself these roles.

An Owner or a Contributor can also read a storage account's access keys, and Pulumi uses one when `AZURE_STORAGE_KEY` is set, if the storage account allows access by key. We don't recommend it: a key gives full access to the backend's state, whatever the role assignments.

### Using a backend

The project gives the following roles to the group created from `usersGroup`, and to each group in `groups`, on that backend only. Nothing else is needed for the members of those groups to store the state of their own projects in the backend:

| Role | Scope | Purpose |
|------|-------|---------|
| Key Vault Crypto User | The backend's key vault | Encrypt and decrypt the secrets of the stacks stored in the backend. |
| Storage Blob Data Contributor | The backend's container | Read and write the state of the stacks stored in the backend. |

When `groups` is empty and `usersGroup` is not set, the project gives these roles to no one, and nobody can use the backend until they are given some other way, for example by the Entra project: see [Who can use the generated backend](#who-can-use-the-generated-backend).

These roles only give access to the backend. The roles to provision the resources of the other projects, such as a swarm's, come from elsewhere, such as the Entra project.
