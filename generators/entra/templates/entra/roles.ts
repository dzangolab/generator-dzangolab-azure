// A role definition, as the Azure REST API returns it. `name` is its ID, a GUID.
export type RoleDefinition = {
  name: string;
  properties: {
    permissions: { actions: string[]; condition?: string | null; notActions: string[] }[];
    roleName: string;
  };
};

export const RBAC_ADMINISTRATOR = "Role Based Access Control Administrator";

const ASSIGN_ROLES = "Microsoft.Authorization/roleAssignments/write";

// Actions can contain wildcards, such as `*` or `Microsoft.Authorization/*/Write`, and ignore case.
const includesAction = (patterns: string[], action: string): boolean =>
  patterns.some((pattern) => {
    const expression = pattern
      .split("*")
      .map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"))
      .join(".*");

    return new RegExp(`^${expression}$`, "i").test(action);
  });

const permissionsToAssignRoles = ({ properties }: RoleDefinition) =>
  properties.permissions.filter(
    ({ actions, notActions }) => includesAction(actions, ASSIGN_ROLES) && !includesAction(notActions, ASSIGN_ROLES),
  );

// With a role that assigns roles without a limit, a member could get any role on the resource group.
export const checkRole = (definition: RoleDefinition): void => {
  const { roleName } = definition.properties;

  // assignableRoles limits this one.
  if (roleName !== RBAC_ADMINISTRATOR && permissionsToAssignRoles(definition).some(({ condition }) => !condition)) {
    throw new Error(`"${roleName}" is refused in role: it can assign any role. Use "${RBAC_ADMINISTRATOR}" instead`);
  }
};

export const checkAssignableRole = (definition: RoleDefinition): void => {
  if (permissionsToAssignRoles(definition).length > 0) {
    throw new Error(`"${definition.properties.roleName}" is refused in assignableRoles: it can assign roles`);
  }
};

// Finds a built-in or custom role by its name. azure-native can only read a role definition by its ID.
// shortcut: the public Azure cloud only, change the host for Azure Government or Azure China.
export const getRoleDefinition = async (roleName: string, scope: string, token: string): Promise<RoleDefinition> => {
  const filter = encodeURIComponent(`roleName eq '${roleName.replace(/'/g, "''")}'`);
  const response = await fetch(
    `https://management.azure.com${scope}/providers/Microsoft.Authorization/roleDefinitions?api-version=2022-05-01-preview&$filter=${filter}`,
    { headers: { Authorization: `Bearer ${token}` } },
  );

  if (!response.ok) {
    throw new Error(`Can't read the role "${roleName}" from Azure: ${response.status} ${await response.text()}`);
  }

  const { value } = (await response.json()) as { value: RoleDefinition[] };

  if (value.length === 0) {
    throw new Error(`Azure has no role "${roleName}"`);
  }

  return value[0];
};
