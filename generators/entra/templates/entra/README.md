# <%= projectName %>

Manages a Microsoft Entra group, its owners and members, and their permissions. Each stack manages one group.

This project keeps its state in a Pulumi backend. So it can't create the group whose members run `pulumi up` in the Pulumi backend project: create that group manually.

## Requirements

* node >= 20.0.0
* [pulumi >= 3](https://www.pulumi.com/docs/install/)
* [Azure CLI](https://learn.microsoft.com/cli/azure/install-azure-cli), logged in with `az login`
* An account for each owner and member. The project doesn't create user accounts.
* Optionally, the resource group of the Azure roles. Without it, the group gets no Azure roles.

### Permissions

| Action | When | Roles |
|--------|------|-------|
| Search for the owners and members by email | Always | None for a member account of the tenant. A guest account needs Directory Readers. |
| Create the group | If you don't set `group.objectId` | None for a member account, unless the tenant disables "Users can create security groups". Then Groups Administrator, User Administrator or Global Administrator. |
| Change the owners and members, and delete the group | If you import a group, and on each later `pulumi up` | Owner of the group, or Groups Administrator, User Administrator or Global Administrator. |
| Give the group its Azure roles | If you set a resource group, and `roleAssignments` isn't empty | Owner or User Access Administrator on the resource group or the subscription. |
| Read the stack of the resource group | If you set `resourceGroupStack` | Permission to read the stack. |
| Give the members their directory roles | If `directoryRoles` isn't empty | Privileged Role Administrator or Global Administrator. |

If you set `owners`, include the person who runs `pulumi up`.

## Usage

* Install the dependencies

```bash
npm install
```

* Set the default organization

```bash
pulumi org set-default {your organization}
```

* Create the stack. Its config, `Pulumi.<%= stackName %>.yaml`, is already generated.

```bash
pulumi stack init <%= stackName %>
```

* Check the settings in `Pulumi.<%= stackName %>.yaml`. `resourceGroupStack` refers to the project `<%= resourceGroupProjectName %>`. Change it if your project has another name.<% if (resourceGroup) { %> Remove it for no Azure roles.<% } else { %> It is commented out: uncomment it once that stack exists, to give the group its Azure roles.<% } %> The project reads that stack even when `roleAssignments` is empty. With no resource group, the group gets no Azure roles, and the project warns you if `roleAssignments` isn't empty.

* Run `pulumi preview`, and check it. Then run `pulumi up`. Do this every time.

If you don't set `owners`, the person who runs `pulumi up` becomes the owner of a new group.

### Unknown emails

The project skips an email that has no user, and reports it as an error. If that person is already in the group, expect the project to remove them. Create the account or correct the email, then run `pulumi up` again.

`pulumi up` shows the error but still exits with code 0. In a script, don't rely on the exit code: read the output.

### Import an existing group

Set `group.objectId`. Give the group's current `owners`, `users` and `mailNickname`: check the preview for removals and for a replacement. Then protect the group at once.

### The group's lifecycle

The stack manages the group, whether it created or imported it. `pulumi destroy`, and a change that replaces the group, such as a new `mailNickname` or `displayName`, delete it. Deleting the group also deletes its role assignments, from this project and from other projects.

A group name with spaces or some punctuation needs a `mailNickname` without them.

### Protect the group

After you create the group, set `protect` and `retainOnDelete` to `true`, and run `pulumi up`. You can't restore a deleted security group.

### Add or remove people

Edit `group.users` and `group.owners` in the stack config, then run `pulumi up`. Don't run the generator again for this: it overwrites the stack config, and loses `protect`, `retainOnDelete`, `mailNickname` and the imports.

Removing a member also removes their directory roles that this stack manages, imported ones included.

If the group is protected, remove a person in this order:

1. Set `protect` and `retainOnDelete` to `false`, and run `pulumi up`.
2. Edit `group.users` and `group.owners`, and run `pulumi up`.
3. Set `protect` and `retainOnDelete` to `true`, and run `pulumi up`.

If you empty `users`, the project removes the directory roles of those people, but they stay in the group. An empty `owners` list changes nothing. Remove the last person in Entra.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `directoryRoles` | list | `[Directory Readers]` | Entra directory roles of each member. |
| `group` | object | | Required. `displayName` (required), `mailNickname` (default `displayName`), `objectId` of a group to import, `owners` and `users` as emails. |
| `importDirectoryRoleAssignments` | map | `{}` | Existing directory role assignments to import: `"<email>/<role>": <assignment ID>`. |
| `protect` | boolean | `false` | Protect the resources from deletion. |
| `resourceGroupName` | string | The `resourceGroupName` output of the resource group's stack | Name of the resource group of the Azure roles. |
| `resourceGroupStack` | string | None | Reference to the resource group's stack. |
| `retainOnDelete` | boolean | `false` | Keep the resources when they are deleted from the stack. |
| `roleAssignments` | list | `[]` | Azure roles of the group on the resource group: `role`, and `assignableRoles` with Role Based Access Control Administrator. |

Azure roles: Contributor, Key Vault Administrator, Key Vault Crypto Officer, Key Vault Secrets Officer, Key Vault Secrets User, Role Based Access Control Administrator, Storage Blob Data Contributor. Directory roles: Directory Readers, Groups Administrator.

## Provisioned resources

| Resource | Name | Description |
|----------|------|-------------|
| Entra group | `group.displayName` | A security group. Imported if you set `group.objectId`. |
| Role assignment | `<group>-<role>` | One for each entry of `roleAssignments`. |
| Directory role assignment | `<group>-<role>-<email>` | One for each member and directory role. |

## Stack outputs

| Output | Description |
|--------|-------------|
| `group` | `displayName` and `objectId` of the group. |
| `roleAssignments` | The `roleAssignments` setting. |
