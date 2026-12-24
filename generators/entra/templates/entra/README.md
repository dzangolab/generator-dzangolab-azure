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

An owner isn't a member. An owner can change the group, but only its members get its Azure roles. To give an owner these roles, also add their email to `members`.

### Roles that each project needs

Someone with the permissions above provisions the resource group and this group. The members of the group can then run `pulumi up` in the other projects, with these Azure roles:

| Project | Roles on the resource group |
|---------|-----------------------------|
| Bastion | Contributor, or Network Contributor and Virtual Machine Contributor |
| Disks | Contributor, or Virtual Machine Contributor |
| Key vault | Contributor, or Key Vault Contributor. Also Role Based Access Control Administrator, to assign Key Vault Administrator. Also the directory role Directory Readers. |
| Load balancer, static IP, vnet | Contributor, or Network Contributor |
| Managers | Contributor. Also Role Based Access Control Administrator, to assign Key Vault Secrets User. |
| NFS | Contributor, or Network Contributor, Private DNS Zone Contributor and Storage Account Contributor |
| Pulumi backend | On the resource group of the backend: Contributor, or Key Vault Contributor and Storage Account Contributor. Also Role Based Access Control Administrator, to assign Key Vault Crypto User and Storage Blob Data Contributor. |
| Resource group | On the subscription: Contributor |
| Secrets | Contributor, or Key Vault Contributor |
| Swarm leader | Contributor, or Network Contributor and Virtual Machine Contributor. Also Role Based Access Control Administrator, to assign Key Vault Secrets Officer. |
| Workers | Contributor, or Monitoring Contributor, Network Contributor and Virtual Machine Contributor. Also Role Based Access Control Administrator, to assign Key Vault Secrets Officer. |

The project can only give the Azure roles listed in [Settings](#settings). Give the others by hand.

### Scope of the roles

* **Azure roles** (`roleAssignments`) apply only to the resource group of `resourceGroupName` or `resourceGroupStack`, and to the resources in it. They give no access to other resource groups. A role that someone gives the group by hand on the subscription applies to every resource group.
* **Directory roles** (`directoryRoles`) apply to the whole Entra tenant. The project gives them to each member, not to the group, because only a role-assignable group can hold them.
  * Directory Readers: read the users and groups of the tenant.
  * Groups Administrator: create, change and delete the groups of the tenant, not only this one. Someone with this role can add themselves to another group, and get its Azure roles. Give it only to people who manage groups. The members don't need it to run `pulumi up` in the projects above.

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

### "A conflicting object" error on a directory role

`pulumi up` fails with a 400 error about a conflicting object if a member already has the directory role. Someone gave it by hand, or the stack of another group manages it.

* If another stack manages it, remove the role from `directoryRoles` here. If two stacks manage the same assignment, removing it from one removes it for both.
* Otherwise, import the existing assignment. Find its ID:

    ```bash
    az rest --method get --url "https://graph.microsoft.com/v1.0/roleManagement/directory/roleAssignments?\$filter=principalId eq '<object ID of the member>'"
    ```

    Then set `importDirectoryRoleAssignments` to `"<email>/<role>": <assignment ID>`, and run `pulumi up` again.

### The group's lifecycle

The stack manages the group, whether it created or imported it. `pulumi destroy`, and a change that replaces the group, such as a new `mailNickname` or `displayName`, delete it. Deleting the group also deletes its role assignments, from this project and from other projects.

A group name with spaces or some punctuation needs a `mailNickname` without them.

### Protect the group

After you create the group, set `protect` and `retainOnDelete` to `true`, and run `pulumi up`. You can't restore a deleted security group.

### Add or remove people

Edit `group.members` and `group.owners` in the stack config, then run `pulumi up`. Don't run the generator again for this: it overwrites the stack config, and loses `protect`, `retainOnDelete`, `mailNickname` and the imports.

Removing a member also removes their directory roles that this stack manages, imported ones included.

If the group is protected, remove a person in this order:

1. Set `protect` and `retainOnDelete` to `false`, and run `pulumi up`.
2. Edit `group.members` and `group.owners`, and run `pulumi up`.
3. Set `protect` and `retainOnDelete` to `true`, and run `pulumi up`.

If you empty `members`, the project removes the directory roles of those people, but they stay in the group. An empty `owners` list changes nothing. Remove the last person in Entra.

## Settings

| Setting | Type | Default | Description |
|---------|------|---------|-------------|
| `directoryRoles` | list | `[Directory Readers]` | Entra directory roles of each member. |
| `group` | object | | Required. `displayName` (required), `mailNickname` (default `displayName`), `objectId` of a group to import, `members` and `owners` as emails. |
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
