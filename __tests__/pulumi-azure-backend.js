import * as childProcess from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { beforeEach, describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

const backendPath = fileURLToPath(new URL("../generators/pulumi-azure-backend/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const SUBSCRIPTION_ID = "11111111-1111-1111-1111-111111111111";
const TENANT_ID = "22222222-2222-2222-2222-222222222222";

// The Azure CLI, logged in: the tests don't depend on the account of whoever runs them.
const az = jest.fn();

// Jest ESM mocks apply only to imports made after them.
jest.unstable_mockModule("node:child_process", () => ({ ...childProcess, execFileSync: az }));

beforeEach(() => {
  az.mockReset();
  az.mockImplementation((_command, args) => `${args.includes("tenantId") ? TENANT_ID : SUBSCRIPTION_ID}\n`);
});

const { default: PulumiAzureBackendGenerator } = await import("../generators/pulumi-azure-backend/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");
const { MENU_ENTRIES } = await import("../generators/app/menu.js");

const FOLDER = "acme-pulumi-azure-backend";

const answers = {
  folderName: FOLDER,
  projectName: "acme-pulumi-azure-backend",
  stackName: "production",
};

const runDirectly = (overrides = {}) =>
  helpers.run(PulumiAzureBackendGenerator, { resolved: backendPath }).withAnswers({ ...answers, ...overrides });

const GENERATED_FILES = [
  ".env.example",
  ".gitignore",
  ".local/.gitkeep",
  "config.ts",
  "index.ts",
  "package.json",
  "Pulumi.production.yaml",
  "Pulumi.yaml",
  "README.md",
  "tsconfig.json",
];

// The manual's settings, in its order, with the common settings protect and retainOnDelete.
const SETTINGS = [
  "blobDeleteRetentionDays",
  "containerDeleteRetentionDays",
  "containerName",
  "forceDestroy",
  "groups",
  "keyDeletionWindow",
  "location",
  "lock",
  "name",
  "protect",
  "resourceGroupName",
  "retainOnDelete",
  "secretsProvider",
  "storageAccountName",
  "usersGroup",
  "vaultName",
];

const STACK_OUTPUTS = [
  "containerName",
  "pulumiBackendLoginCommand",
  "pulumiBackendUrl",
  "pulumiSecretsProviderUrl",
  "pulumiStackInitCommand",
  "storageAccountName",
];

const ENVIRONMENT_VARIABLES = [
  "AZURE_SUBSCRIPTION_ID",
  "AZURE_TENANT_ID",
  "PULUMI_BACKEND_URL",
  "PULUMI_CONFIG_PASSPHRASE",
];

const readGenerated = (result, file) => readFileSync(join(result.cwd, FOLDER, file), "utf8");

const tableNames = (markdown, heading, nextHeading) => {
  const start = markdown.indexOf(heading);
  const section = markdown.slice(start, nextHeading ? markdown.indexOf(nextHeading, start) : undefined);

  return [...section.matchAll(/^\| `(\w+)` \|/gm)].map(([, name]) => name);
};

describe("yo dzangolab-azure:pulumi-azure-backend", () => {
  it("asks the three common prompts, then the Azure IDs and the name of the users' group, and nothing about a group with no name", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "stackName",
      "subscriptionId",
      "tenantId",
      "groupName",
    ]);
  });

  it("asks the owners and the members of the group once it has a name, and writes them into the stack config", async () => {
    const result = await runDirectly({ groupName: " acme-users ", members: "a@acme.com, b@acme.com", owners: "a@acme.com" });

    expect(result.askedQuestions.map((question) => question.name).slice(5)).toEqual(["groupName", "owners", "members"]);
    result.assertFileContent(
      `${FOLDER}/Pulumi.production.yaml`,
      [
        "  acme-pulumi-azure-backend:usersGroup:",
        '    displayName: "acme-users"',
        '    members: ["a@acme.com","b@acme.com"]',
        '    owners: ["a@acme.com"]',
        "",
      ].join("\n"),
    );
  });

  it("takes the group from options, without asking anything", async () => {
    const result = await helpers
      .run(PulumiAzureBackendGenerator, { resolved: backendPath })
      .withOptions({ ...answers, groupName: "acme-users", members: "a@acme.com", owners: "", subscriptionId: SUBSCRIPTION_ID, tenantId: TENANT_ID });

    expect(result.askedQuestions).toEqual([]);
    expect(az).not.toHaveBeenCalled();
    result.assertFileContent(`${FOLDER}/Pulumi.production.yaml`, '    members: ["a@acme.com"]\n    owners: []\n');
  });

  it("refuses an invalid stack name, as the common prompts do", async () => {
    const questions = {};

    await helpers.run(PulumiAzureBackendGenerator, { resolved: backendPath }).withAnswers(answers, {
      callback: (answer, { question }) => {
        questions[question.name] = question;

        return answer;
      },
    });

    expect(await questions.stackName.validate("bad name")).toBe("Invalid Pulumi stack name");
    expect(await questions.stackName.validate("production")).toBe(true);
  });

  it("proposes the current folder's name and pulumi-azure-backend as the project name", async () => {
    const result = await runDirectly({ folderName: "pulumi-azure-backend", projectName: undefined });

    result.assertFileContent("pulumi-azure-backend/Pulumi.yaml", `name: ${basename(result.cwd)}-pulumi-azure-backend`);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `${FOLDER}/${file}`));
    result.assertNoFile(`${FOLDER}/Pulumi.stack.yaml`);
  });

  it("names the Pulumi project and the npm package after the project, without naming Dzango", async () => {
    const result = await runDirectly();

    result.assertFileContent(`${FOLDER}/Pulumi.yaml`, /^name: acme-pulumi-azure-backend$/m);
    result.assertFileContent(`${FOLDER}/Pulumi.yaml`, /^description: Self-hosted Pulumi backends on Azure$/m);
    result.assertJsonFileContent(`${FOLDER}/package.json`, { main: "index.ts", name: "acme-pulumi-azure-backend" });

    for (const file of GENERATED_FILES) {
      expect(readGenerated(result, file)).not.toMatch(/dzango/i);
    }
  });

  it("writes the stack config with no group, unprotected until the backend is provisioned", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      `${FOLDER}/Pulumi.production.yaml`,
      [
        "config:",
        "  acme-pulumi-azure-backend:groups: []",
        "  acme-pulumi-azure-backend:protect: false",
        "  acme-pulumi-azure-backend:retainOnDelete: false",
        "",
      ].join("\n"),
    );
  });

  it("writes the base generator's versions into package.json", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent(`${FOLDER}/package.json`, {
      dependencies: {
        "@pulumi/azure-native": versions.pulumi_azure_native,
        "@pulumi/azuread": versions.pulumi_azuread,
        "@pulumi/command": versions.pulumi_command,
        "@pulumi/pulumi": versions.pulumi,
      },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
    });
  });

  it("proposes the subscription of the az login account, and its tenant, and writes them in .env.example", async () => {
    const result = await runDirectly();

    result.assertFileContent(`${FOLDER}/.env.example`, `AZURE_SUBSCRIPTION_ID=${SUBSCRIPTION_ID}\nAZURE_TENANT_ID=${TENANT_ID}\n`);
  });

  it("proposes the tenant of the subscription typed, not of the current one", async () => {
    const subscriptionId = "33333333-3333-3333-3333-333333333333";

    await runDirectly({ subscriptionId });

    const [, tenantArguments] = az.mock.calls.find(([, args]) => args.includes("tenantId"));
    expect(tenantArguments).toEqual(expect.arrayContaining(["--subscription", subscriptionId]));
  });

  it("leaves the IDs empty without the Azure CLI or a login", async () => {
    az.mockImplementation(() => {
      throw new Error("spawnSync az ENOENT");
    });

    const result = await runDirectly();

    result.assertFileContent(`${FOLDER}/.env.example`, "AZURE_SUBSCRIPTION_ID=\nAZURE_TENANT_ID=\n");
  });

  it("refuses an ID that is not one, such as the name of a subscription", async () => {
    const questions = {};

    await helpers.run(PulumiAzureBackendGenerator, { resolved: backendPath }).withAnswers(answers, {
      callback: (answer, { question }) => {
        questions[question.name] = question;

        return answer;
      },
    });

    expect(await questions.subscriptionId.validate("My subscription")).toMatch("Type an ID");
    expect(await questions.tenantId.validate(TENANT_ID)).toBe(true);
    expect(await questions.tenantId.validate("")).toBe(true);
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ [`${FOLDER}/notes.md`]: "kept" });

    result.assertFileContent(`${FOLDER}/notes.md`, "kept");
    result.assertFile(`${FOLDER}/index.ts`);
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "pulumi-azure-backend-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, FOLDER, file), "utf8")]));

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      await runDirectly().cd(folder);

      expect(contentsByFile()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  describe("the project's own state", () => {
    it("keeps it in .local/, which is versioned, while .env, which holds the passphrase, is not", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/.env.example`, /^PULUMI_BACKEND_URL=file:\/\/\.\/\.local$/m);
      result.assertFile(`${FOLDER}/.local/.gitkeep`);
      result.assertFileContent(`${FOLDER}/.gitignore`, /^\.env\*$/m);
      result.assertFileContent(`${FOLDER}/.gitignore`, /^!\.env\.example$/m);
      result.assertNoFileContent(`${FOLDER}/.gitignore`, ".local");
      result.assertNoFile([`${FOLDER}/.envrc.example`, `${FOLDER}/.envrc`, `${FOLDER}/.env`]);
    });

    it("lists the manual's environment variables in .env.example", async () => {
      const result = await runDirectly();

      expect([...readGenerated(result, ".env.example").matchAll(/^(\w+)=/gm)].map(([, name]) => name)).toEqual(
        ENVIRONMENT_VARIABLES,
      );
    });
  });

  describe("config.ts", () => {
    it("reads the settings with the manual's defaults", async () => {
      const result = await runDirectly();

      for (const line of [
        'blobDeleteRetentionDays: getNumberBetween(stackConfig, "blobDeleteRetentionDays", 7, 1, 365),',
        'containerDeleteRetentionDays: getNumberBetween(stackConfig, "containerDeleteRetentionDays", 7, 1, 365),',
        'containerName: stackConfig.get("containerName") || name,',
        'forceDestroy: stackConfig.getBoolean("forceDestroy") ?? false,',
        'groups: stackConfig.getObject<string[]>("groups") ?? [],',
        'keyDeletionWindow: getNumberBetween(stackConfig, "keyDeletionWindow", 30, 7, 90),',
        'location: stackConfig.get("location") || "germanywestcentral",',
        'lock: stackConfig.getBoolean("lock") ?? false,',
        'const name = stackConfig.get("name") || getStack();',
        'protect: stackConfig.getBoolean("protect"),',
        'resourceGroupName: stackConfig.get("resourceGroupName") || "pulumi-backends",',
        'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
        'secretsProvider: stackConfig.get("secretsProvider", { allowedValues: SECRETS_PROVIDERS }) || "azurekv",',
        'const SECRETS_PROVIDERS = ["azurekv", "passphrase"];',
        'vaultName: stackConfig.get("vaultName") || name.slice(0, MAX_NAME_LENGTH),',
      ]) {
        result.assertFileContent(`${FOLDER}/config.ts`, line);
      }
    });

    it("derives the storage account name from name: lowercased, letters and digits only, 24 characters at most", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/config.ts`,
        [
          "    storageAccountName:",
          '      stackConfig.get("storageAccountName") ||',
          '      name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, MAX_NAME_LENGTH),',
        ].join("\n"),
      );
      result.assertFileContent(`${FOLDER}/config.ts`, "const MAX_NAME_LENGTH = 24;");

      // The same expressions as config.ts, on the manual's example.
      const name = "production-eu";

      expect(name.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24)).toBe("productioneu");
      expect(name.slice(0, 24)).toBe("production-eu");
    });

    it("fails when AZURE_SUBSCRIPTION_ID or AZURE_TENANT_ID is not set", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/config.ts`, 'subscriptionId: getEnvironmentVariable("AZURE_SUBSCRIPTION_ID"),');
      result.assertFileContent(`${FOLDER}/config.ts`, 'tenantId: getEnvironmentVariable("AZURE_TENANT_ID"),');
      result.assertFileContent(`${FOLDER}/config.ts`, "throw new Error(`${variableName} is not set: set it in .env, then run direnv reload`);");
    });

    it("refuses retention periods outside the manual's ranges", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/config.ts`,
        "throw new Error(`${settingName} must be a number of days from ${min} to ${max}`);",
      );
    });
  });

  describe("index.ts", () => {
    it("uses AZURE_SUBSCRIPTION_ID and AZURE_TENANT_ID for every Azure resource", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        'const provider = new Provider("azure", {\n    subscriptionId: config.subscriptionId,\n    tenantId: config.tenantId,\n  });',
      );
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "  const options = {\n    protect: config.protect,\n    provider,\n    retainOnDelete: config.retainOnDelete,\n  };",
      );
      // Storage account, blob service, container, 2 role assignments, lock, vault, key.
      expect(indexTs.match(/^ +(?:\{ \.\.\.)?options(?: ?[,}]|$)/gm)).toHaveLength(8);
    });

    it("checks that the resource group exists before declaring any resource, and says it must exist first", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      expect(indexTs.indexOf("await checkResourceGroup(config.resourceGroupName, provider);")).toBeLessThan(
        indexTs.indexOf("new StorageAccount("),
      );
      result.assertFileContent(`${FOLDER}/index.ts`, "await getResourceGroup({ resourceGroupName }, { provider });");
      result.assertFileContent(`${FOLDER}/index.ts`, 'if (String(error).includes("ResourceGroupNotFound")) {');
      result.assertFileContent(`${FOLDER}/index.ts`, "it must exist before the project runs");
    });

    it("creates a standard, locally redundant storage account with no public blob access", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        [
          "      accountName: config.storageAccountName,",
          "      allowBlobPublicAccess: false,",
          '      kind: "StorageV2",',
          "      location: config.location,",
          '      minimumTlsVersion: "TLS1_2",',
          "      resourceGroupName: config.resourceGroupName,",
          '      sku: { name: "Standard_LRS" },',
        ].join("\n"),
      );
    });

    it("turns on soft delete for blobs and containers", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "containerDeleteRetentionPolicy: { days: config.containerDeleteRetentionDays, enabled: true },",
      );
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "deleteRetentionPolicy: { days: config.blobDeleteRetentionDays, enabled: true },",
      );
    });

    it("creates the container with no public access, named containerName, whose default is name", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        [
          "  const container = new BlobContainer(",
          "    config.name,",
          "    {",
          "      containerName: config.containerName,",
          "      accountName: storageAccount.name,",
          '      publicAccess: "None",',
        ].join("\n"),
      );
    });

    it("adds the CanNotDelete lock only when lock is true, deleted before the container", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/index.ts`, "const lock = config.lock\n    ? new ManagementLockByScope(");
      result.assertFileContent(`${FOLDER}/index.ts`, 'level: "CanNotDelete",');
      result.assertFileContent(`${FOLDER}/index.ts`, "lockName: `${config.name}-backend-lock`,");
      result.assertFileContent(`${FOLDER}/index.ts`, "scope: storageAccount.id,");
      result.assertFileContent(`${FOLDER}/index.ts`, "{ ...options, dependsOn: [container, ...containerRoleAssignments] }");
    });

    it("refuses to delete a container that holds state, unless forceDestroy is true", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/index.ts`, "delete: CONTAINER_DELETION_CHECK,");
      result.assertFileContent(`${FOLDER}/index.ts`, "FORCE_DESTROY: String(config.forceDestroy),");
      result.assertFileContent(`${FOLDER}/index.ts`, 'if [ "$FORCE_DESTROY" = "true" ]; then');
      result.assertFileContent(`${FOLDER}/index.ts`, "--auth-mode key --num-results 1");
      result.assertFileContent(`${FOLDER}/index.ts`, "dependsOn: [container, ...(lock ? [lock] : [])] as Resource[],");
    });

    it("gives each group Storage Blob Data Contributor on the container, under the manual's name", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        'const STORAGE_BLOB_DATA_CONTRIBUTOR_ROLE_ID = "ba92f5b4-2d11-453d-a403-e96b0029c9fe";',
      );
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        [
          "        `${config.name}-backend-${name}`,",
          "        {",
          "          principalId,",
          '          principalType: "Group",',
          "          roleDefinitionId: roleDefinitionId(STORAGE_BLOB_DATA_CONTRIBUTOR_ROLE_ID),",
          "          scope: container.id,",
        ].join("\n"),
      );
      result.assertFileContent(`${FOLDER}/index.ts`, "const containerRoleAssignments = groups.map(");
    });

    it("creates the key vault, Key Vault Crypto User for each group and the key, only with the azurekv secrets provider", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");
      const azurekv = indexTs.slice(indexTs.indexOf('case "azurekv": {'), indexTs.indexOf('case "passphrase":'));

      expect(azurekv).toContain("new Vault(");
      expect(azurekv).toContain("new Key(");
      expect(azurekv).toContain("`${config.name}-backend-kv-${name}`,");
      expect(azurekv).toContain("roleDefinitionId: roleDefinitionId(KEY_VAULT_CRYPTO_USER_ROLE_ID),");
      expect(azurekv).toContain("scope: vault.id,");
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        'const KEY_VAULT_CRYPTO_USER_ROLE_ID = "12338af0-0e69-4776-bea7-57ae8d297424";',
      );
      result.assertNoFileContent(`${FOLDER}/index.ts`, "14b46e9e-c2b7-41b4-b07b-48a6ebf60603");
    });

    it("creates a standard key vault with Azure RBAC and soft delete for keyDeletionWindow days", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        `${FOLDER}/index.ts`,
        [
          "          location: config.location,",
          "          properties: {",
          "            enableRbacAuthorization: true,",
          "            enableSoftDelete: true,",
          '            sku: { family: "A", name: "standard" },',
          "            softDeleteRetentionInDays: config.keyDeletionWindow,",
          "            tenantId: config.tenantId,",
          "          },",
          "          resourceGroupName: config.resourceGroupName,",
          "          vaultName: config.vaultName,",
        ].join("\n"),
      );
    });

    it("creates an RSA 2048-bit key named <name>-backend-key", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/index.ts`, "keyName: `${config.name}-backend-key`,");
      result.assertFileContent(`${FOLDER}/index.ts`, 'properties: { keySize: 2048, kty: "RSA" },');
    });

    it("gives roles only to the groups in groups and to the group of usersGroup", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      expect(indexTs.match(/new RoleAssignment\(/g)).toHaveLength(2);
      expect(indexTs.match(/ principalId,/g)).toHaveLength(2);
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        [
          "    ...config.groups.map((objectId) => ({ name: objectId, principalId: objectId })),",
          '    ...(usersGroup ? [{ name: "users", principalId: usersGroup.objectId }] : []),',
        ].join("\n"),
      );
    });

    it("returns the manual's stack outputs", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");
      const literal = indexTs.slice(indexTs.indexOf("const outputs"), indexTs.indexOf("};", indexTs.indexOf("const outputs")));
      const declared = [...literal.matchAll(/^ {4}(\w+)[:,]/gm)].map(([, output]) => output);
      const assigned = [...indexTs.matchAll(/^ {6}outputs\.(\w+) =/gm)].map(([, output]) => output);

      expect(new Set([...declared, ...assigned])).toEqual(new Set(STACK_OUTPUTS));
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "pulumiBackendLoginCommand: interpolate`pulumi logout && pulumi login ${pulumiBackendUrl}`,",
      );
      result.assertFileContent(`${FOLDER}/index.ts`, "const pulumiBackendUrl = interpolate`azblob://${container.name}`;");
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "const pulumiSecretsProviderUrl = interpolate`azurekeyvault://${vault.name}.vault.azure.net/keys/${key.name}`;",
      );
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "interpolate`pulumi stack init --secrets-provider='${pulumiSecretsProviderUrl}' <project>.<stack>`;",
      );
      result.assertFileContent(
        `${FOLDER}/index.ts`,
        "interpolate`pulumi stack init --secrets-provider=passphrase <project>.<stack>`;",
      );
      result.assertNoFileContent(`${FOLDER}/index.ts`, "AZURE_STORAGE_ACCOUNT=");
    });
  });

  describe("the generated README", () => {
    it("documents the manual's environment variables, settings and stack outputs", async () => {
      const result = await runDirectly();
      const readme = readGenerated(result, "README.md");

      expect(tableNames(readme, "## Environment variables", "## Usage")).toEqual(ENVIRONMENT_VARIABLES);
      expect(tableNames(readme, "### Settings", "## Provisioned resources")).toEqual(SETTINGS);
      expect(tableNames(readme, "## Stack outputs", "## Permissions")).toEqual(STACK_OUTPUTS);
    });

    it("documents the manual's resources and roles", async () => {
      const result = await runDirectly();

      for (const line of [
        "| Management lock | `<name>-backend-lock` |",
        "| Role assignment | `<name>-backend-<group>` | One per group: **Storage Blob Data Contributor** on the container",
        "| Role assignment | `<name>-backend-kv-<group>` | One per group: **Key Vault Crypto User** on the key vault",
        "| Key | `<name>-backend-key` | RSA 2048-bit key",
        "| Key Vault Crypto User | The backend's key vault |",
        "| Storage Blob Data Contributor | The backend's container |",
      ]) {
        result.assertFileContent(`${FOLDER}/README.md`, line);
      }
    });

    it("tells whoever runs the project how to share its state, and to keep the passphrase", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/README.md`, "Commit and push `.local/` after each `pulumi up` or `pulumi destroy`");
      result.assertFileContent(`${FOLDER}/README.md`, "Pull before running the project, and don't run it from two copies at the same time.");
      result.assertFileContent(`${FOLDER}/README.md`, "Keep it in a password manager or a secret store");
    });

    it("gives the commands to purge, recover and import the key vault and the key", async () => {
      const result = await runDirectly();

      for (const command of [
        "az keyvault purge --name <vaultName>",
        "az keyvault recover --name <vaultName>",
        "az keyvault key recover --vault-name <vaultName> --name <name>-backend-key",
        "pulumi import azure-native:keyvault:Vault <name>",
        "pulumi import azure-native:keyvault:Key <name>-backend-key",
        'PROVIDER="azure=urn:pulumi:<stack>::acme-pulumi-azure-backend::pulumi:providers:azure-native::azure"',
      ]) {
        result.assertFileContent(`${FOLDER}/README.md`, command);
      }
    });

    it("names the generated stack", async () => {
      const result = await runDirectly();

      result.assertFileContent(`${FOLDER}/README.md`, "pulumi stack init production");
    });
  });
});

describe("yo dzangolab-azure, choosing Pulumi azure backend", () => {
  const runThroughTheMenu = () =>
    helpers
      .run(AzureGenerator, { resolved: appPath })
      .withAnswers({ ...answers, generatorName: "pulumi-azure-backend" });

  it("lists it as Pulumi azure backend, in the Pulumi group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "pulumi-azure-backend")).toMatchObject({
      Generator: PulumiAzureBackendGenerator,
      group: "Pulumi",
      name: "Pulumi azure backend",
      path: "../pulumi-azure-backend/index.js",
    });
  });

  it("asks the menu and the common prompts once, then the Azure IDs and the name of the users' group", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "subscriptionId",
      "tenantId",
      "groupName",
    ]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [file.split(`${FOLDER}/`)[1], contents]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
