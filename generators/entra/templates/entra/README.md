# <%= projectName %>

Manages a Microsoft Entra group, its owners and members, and their permissions. Each stack manages one group, and gives it Azure roles on one associated resource group. With these roles, the members can run `pulumi up` in other Pulumi projects.

An administrator provisions the resource group and this group. A member of the group then provisions the other projects, such as those of a Docker swarm.

This project keeps its state in a Pulumi backend. So it can't create the group whose members run `pulumi up` in the Pulumi backend project: create that group manually.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An account for each owner and member. The project doesn't create user accounts.
* The associated resource group. Set `resourceGroupName` to its name, or `resourceGroupStack` to the stack of the resource group project that provisions it. Without a resource group, the project creates the group without Azure roles: see [Add the resource group later](#add-the-resource-group-later). If you set `roleAssignments` but no resource group, the project fails.

### Permissions

| Action | When | Roles |
|--------|------|-------|
| Search for the owners and members by email | Always | None for a member account of the tenant. A guest account needs permission to search the directory, such as the Directory Readers role in Entra. |
| Create the group | If you don't set `group.objectId` | None for a member account, unless the tenant disables "Users can create security groups". Then Groups Administrator, User Administrator or Global Administrator. |
| Change the owners and members, and delete the group | If you import a group, and on each later `pulumi up` | Owner of the group, or Groups Administrator, User Administrator or Global Administrator. |
| Give the group its Azure roles | If `roleAssignments` isn't empty | Owner or User Access Administrator on the resource group or the subscription. |
| Read the stack of the resource group | If you set `resourceGroupStack` | Permission to read the stack. |

If you set `owners`, include the person who runs `pulumi up`.

An owner isn't a member. An owner can change the group, but only its members get its Azure roles. To give an owner these roles, also add their email to `members`.

## Roles

The Azure roles apply only to the associated resource group, and to the resources in it. They give no access to other resource groups. A role that someone gives the group by hand on the subscription applies to all its resource groups.

| Setting | Who gets the roles | Purpose |
|---------|--------------------|---------|
| `role` | The members of the group | To provision resources with `pulumi up`. |
| `assignableRoles` | The users, groups and resources that a project gives roles to, such as a virtual machine | To let them use other resources, such as a key vault. |

Give the group only the roles that the other projects need. The readme of each project lists them.

The project can't give Entra directory roles, such as Groups Administrator or Directory Readers: they apply to the whole tenant. An administrator gives them by hand. Groups Administrator can create, change and delete the groups of the tenant. Someone with it can add themselves to another group, and get its Azure roles. The members of this group don't need it to provision the other projects.

### Accepted roles

`role` and `assignableRoles` accept any [Azure built-in role](https://learn.microsoft.com/azure/role-based-access-control/built-in-roles) or custom role, by name. The project reads each role from Azure before it changes a resource. It fails if the role doesn't exist, or if it is refused:

| Setting | Refused roles |
|---------|---------------|
| `role` | Each role that can assign roles without a condition, such as Owner and User Access Administrator. The exception is Role Based Access Control Administrator, which `assignableRoles` limits. |
| `assignableRoles` | Each role that can assign roles, such as Owner, User Access Administrator and Role Based Access Control Administrator. |

### Assignable roles

Some projects assign roles to the resources that they provision. The member who runs `pulumi up` in them needs permission to assign these roles: add an entry with the role Role Based Access Control Administrator, and list the roles in its `assignableRoles`.

**Warning:** the members can assign the roles in `assignableRoles` to anyone, themselves included. List only the roles that the projects assign.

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

* Check the settings in `Pulumi.<%= stackName %>.yaml`.<% if (noResourceGroup) { %> It has no resource group yet, so the group gets no Azure roles: see [Add the resource group later](#add-the-resource-group-later).<% } else if (!resourceGroupName) { %> `resourceGroupStack` refers to `<%- resourceGroupStack %>`. This stack must exist before you run `pulumi up`, otherwise the project fails with "unknown stack".<% } else { %> The resource group `<%- resourceGroupName %>` must exist before you run `pulumi up`.<% } %>

* Run `pulumi preview`, and check it. Then run `pulumi up`. Do this every time.

If you don't set `owners`, the person who runs `pulumi up` becomes the owner of a new group.

### Add the resource group later

You can create the group before its resource group exists. Until you add the resource group, the group has no Azure roles, and its members can't provision the other projects.

1. Provision the resource group, with an account that has permission to create it.
2. In `Pulumi.<%= stackName %>.yaml`, set `resourceGroupStack` or `resourceGroupName`, and `roleAssignments`. If you chose "No resource group yet" in the generator, uncomment these settings, and check that the stack or the name is correct.
3. Run `pulumi preview`. It must show only new role assignments, and no change to the group. Then run `pulumi up`.

Don't run the generator again for this: it overwrites the stack config.

### Unknown emails

The project skips an email that has no user, and reports it as an error. If that person is already in the group, expect the project to remove them. Create the account or correct the email, then run `pulumi up` again.

`pulumi up` shows the error but still exits with code 0. In a script, don't rely on the exit code: read the output.

### Import an existing group

Pulumi refuses to import a group whose settings don't match the existing group. Copy the current values first:

```bash
az ad group show --group <object ID> --query "{displayName: displayName, mailNickname: mailNickname}"
az ad group member list --group <object ID> --query "[].userPrincipalName"
az ad group owner list --group <object ID> --query "[].userPrincipalName"
```

1. Set `group.objectId`, and set `displayName`, `mailNickname`, `members` and `owners` to exactly these values.
2. Run `pulumi preview`. It must show an import of the group, with no differences and no replacement.
3. Run `pulumi up`, then [protect the group](#protect-the-group) at once.
4. Only then change the owners and members.

The project finds members and owners by email. It can't list a member or owner that isn't a user, such as another group.

### The group's lifecycle

The stack manages the group, whether it created or imported it. `pulumi destroy`, and a change that replaces the group, such as a new `mailNickname` or `displayName`, delete it. Deleting the group also deletes its role assignments, from this project and from other projects.

A group name with spaces or some punctuation needs a `mailNickname` without them.

### Protect the group

After you create the group, set `protect` and `retainOnDelete` to `true`, and run `pulumi up`. You can't restore a deleted security group.

### Add or remove people

Edit `group.members` and `group.owners` in the stack config, then run `pulumi up`. Don't run the generator again for this: it overwrites the stack config, and loses `protect`, `retainOnDelete`, `mailNickname` and the imports.

An empty `members` or `owners` list changes nothing: the people stay in the group. Remove the last person in Entra.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `group` | object | | Required. `displayName` (required), `mailNickname` (default `displayName`), `objectId` of a group to import, `members` and `owners` as emails. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the associated resource group. If you set it, the project ignores `resourceGroupStack`. |
| `resourceGroupStack` | string | None | Reference to the stack of the associated resource group. Required if you set `roleAssignments` but not `resourceGroupName`. |
| `retainOnDelete` | boolean | `false` | Keep the resources when they are deleted from the stack. |
| `roleAssignments` | list | `[]` | Azure roles of the group on the resource group: `role`, and `assignableRoles` with Role Based Access Control Administrator. |

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Entra group | `group.displayName` | A security group. Imported if you set `group.objectId`. |
| Role assignment | `<group>-<role>` | One for each entry of `roleAssignments`. |

## Stack outputs

| Output | Description |
|--------|-------------|
| `group` | `displayName` and `objectId` of the group. |
| `roleAssignments` | The `roleAssignments` setting. |
