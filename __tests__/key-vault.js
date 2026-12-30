import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const keyVaultPath = fileURLToPath(new URL("../generators/key-vault/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: KeyVaultGenerator } = await import("../generators/key-vault/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-key-vault",
  projectName: "acme-key-vault",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(KeyVaultGenerator, { resolved: keyVaultPath }).withAnswers({ ...answers, ...overrides });

const GENERATED_FILES = [
  ".gitignore",
  "config.ts",
  "index.ts",
  "package.json",
  "Pulumi.staging.yaml",
  "Pulumi.yaml",
  "README.md",
  "tsconfig.json",
];

// The manual's settings, in its order.
const SETTINGS = [
  "adminGroups",
  "adminUsers",
  "enableSoftDelete",
  "location",
  "name",
  "resourceGroupName",
  "resourceGroupStack",
  "softDeleteRetentionInDays",
  "tags",
  "vaultName",
];

const STACK_OUTPUTS = ["id", "uri", "vaultName"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-key-vault", file), "utf8");

describe("yo dzangolab-azure:key-vault", () => {
  it("asks the common prompts, then the name of the admins' group", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName", "adminGroup"]);
  });

  it("refuses an invalid stack name, as the common prompts do", async () => {
    const questions = {};

    await helpers.run(KeyVaultGenerator, { resolved: keyVaultPath }).withAnswers(answers, {
      callback: (answer, { question }) => {
        questions[question.name] = question;

        return answer;
      },
    });

    expect(await questions.stackName.validate("bad name")).toBe("Invalid Pulumi stack name");
    expect(await questions.stackName.validate("staging")).toBe(true);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-key-vault/${file}`));
    result.assertNoFile("acme-key-vault/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project, without naming Dzango", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-key-vault/Pulumi.yaml", /^name: acme-key-vault$/m);
    result.assertFileContent("acme-key-vault/Pulumi.yaml", /^description: Azure key vault$/m);
    result.assertJsonFileContent("acme-key-vault/package.json", { main: "index.ts", name: "acme-key-vault" });

    for (const file of GENERATED_FILES) {
      expect(readGenerated(result, file)).not.toMatch(/dzango/i);
    }
  });

  it("proposes the current folder's name and key-vault as the project name", async () => {
    const result = await runDirectly({ folderName: "key-vault", projectName: undefined });

    result.assertFileContent("key-vault/Pulumi.yaml", `name: ${basename(result.cwd)}-key-vault`);
  });

  it("writes the stack config, protected and retained, naming the admins' group and referring to the resource group project by their default names", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-key-vault/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-key-vault:adminGroups:",
        `    - "${basename(result.cwd)}"`,
        "  acme-key-vault:name: staging",
        '  acme-key-vault:protect: "true"',
        `  acme-key-vault:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-key-vault:retainOnDelete: "true"',
        "  acme-key-vault:tags:",
        "    env: staging",
        "",
      ].join("\n"),
    );
  });

  it("writes the admins' group typed at the prompt, or given as an option, in the stack config and the readme", async () => {
    const typed = await runDirectly({ adminGroup: " R&D: admins " });
    const given = await runDirectly().withOptions({ adminGroup: "acme-users" });

    typed.assertFileContent("acme-key-vault/Pulumi.staging.yaml", 'adminGroups:\n    - "R&D: admins"\n');
    typed.assertFileContent("acme-key-vault/README.md", "names the Entra group `R&D: admins`");
    given.assertFileContent("acme-key-vault/Pulumi.staging.yaml", 'adminGroups:\n    - "acme-users"\n');
    expect(given.askedQuestions.map((question) => question.name)).not.toContain("adminGroup");
  });

  it("refuses an empty admins' group", async () => {
    await expect(runDirectly().withOptions({ adminGroup: " " })).rejects.toThrow("adminGroup is empty");
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-key-vault/notes.md": "kept" });

    result.assertFileContent("acme-key-vault/notes.md", "kept");
    result.assertFile("acme-key-vault/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "key-vault-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(
        GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-key-vault", file), "utf8")]),
      );

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      await runDirectly().cd(folder);

      expect(contentsByFile()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the base generator's versions into package.json, with @pulumi/azuread for Entra", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent("acme-key-vault/package.json", {
      dependencies: {
        "@pulumi/azure-native": versions.pulumi_azure_native,
        "@pulumi/azuread": versions.pulumi_azuread,
        "@pulumi/pulumi": versions.pulumi,
      },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
    });
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await runDirectly();

    for (const line of [
      'adminGroups: stackConfig.getObject<string[]>("adminGroups") ?? [prefix],',
      'adminUsers: stackConfig.getObject<string[]>("adminUsers") ?? [],',
      'enableSoftDelete: stackConfig.getBoolean("enableSoftDelete") ?? true,',
      'name: stackConfig.get("name") || getStack(),',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'softDeleteRetentionInDays: stackConfig.getNumber("softDeleteRetentionInDays") ?? 30,',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
      'vaultName: stackConfig.get("vaultName"),',
    ]) {
      result.assertFileContent("acme-key-vault/config.ts", line);
    }
  });

  it("takes the prefix of adminGroups' default from the project's name, before its first hyphen", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-key-vault/config.ts", 'const prefix = getProject().split("-")[0];');
  });

  it("reads resourceGroupName and location from resourceGroupStack unless both are set, and fails without them", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-key-vault/config.ts",
      [
        "  const [resourceGroupNameOutput, locationOutput] =",
        "    resourceGroupNameSetting && locationSetting",
        "      ? []",
        '      : ((await getOutputs("resourceGroupStack", ["resourceGroupName", "location"])) ?? []);',
      ].join("\n"),
    );
    result.assertFileContent("acme-key-vault/config.ts", "const resourceGroupName = resourceGroupNameSetting ?? resourceGroupNameOutput;");
    result.assertFileContent("acme-key-vault/config.ts", "const location = locationSetting ?? locationOutput;");
    result.assertFileContent(
      "acme-key-vault/config.ts",
      '"Set resourceGroupName and location, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-key-vault/config.ts",
      "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
    );
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-key-vault/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("creates a standard vault with Azure roles, in the tenant of the subscription, named vaultName only when it is set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-key-vault/index.ts",
      [
        "      ...(config.vaultName && { vaultName: config.vaultName }),",
        "      location: config.location,",
        "      properties: {",
        "        enableRbacAuthorization: true,",
        "        enableSoftDelete: config.enableSoftDelete,",
        '        sku: { family: "A", name: "standard" },',
        "        softDeleteRetentionInDays: config.softDeleteRetentionInDays,",
        "        tenantId: config.tenantId,",
        "      },",
        "      resourceGroupName: config.resourceGroupName,",
        "      tags: config.tags,",
      ].join("\n"),
    );
    result.assertFileContent("acme-key-vault/index.ts", "const vault = new Vault(\n    config.name,");
  });

  it("gives Key Vault Administrator on the vault to each user and group, under the manual's names", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-key-vault/index.ts", 'const KEY_VAULT_ADMINISTRATOR_ROLE_ID = "00482a5a-887f-4fb3-b363-3b7fe8e74483";');
    result.assertFileContent("acme-key-vault/index.ts", "const user = await getUser({ userPrincipalName });");
    result.assertFileContent("acme-key-vault/index.ts", "`${config.name}-kv-admin-${userPrincipalName}`,");
    result.assertFileContent(
      "acme-key-vault/index.ts",
      '{ principalId: user.objectId, principalType: "User", roleDefinitionId, scope: vault.id },',
    );
    result.assertFileContent("acme-key-vault/index.ts", "const group = await getGroup({ displayName });");
    result.assertFileContent("acme-key-vault/index.ts", "`${config.name}-kv-admin-group-${displayName}`,");
    result.assertFileContent(
      "acme-key-vault/index.ts",
      '{ principalId: group.objectId, principalType: "Group", roleDefinitionId, scope: vault.id },',
    );
  });

  it("applies protect and retainOnDelete to the vault and the role assignments", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    expect(indexTs.match(/^ {4,6}options$/gm)).toHaveLength(3);
  });

  it("returns the three stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    result.assertFileContent("acme-key-vault/index.ts", "vaultName: vault.name,");
  });

  it("documents the manual's settings, the common settings and the three stack outputs in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### The vault's name"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(
      [...SETTINGS, "protect", "retainOnDelete"].sort(),
    );
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-key-vault/README.md", "| `adminGroups` | list of strings | `[<prefix>]` |");
    result.assertFileContent("acme-key-vault/README.md", "| `name` | string | `<stack>` |");
    result.assertFileContent("acme-key-vault/README.md", "| `softDeleteRetentionInDays` | number | `30` |");
    result.assertFileContent("acme-key-vault/README.md", "az keyvault purge --name <vaultName>");
    result.assertFileContent("acme-key-vault/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing key vault", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "key-vault" });

  it("lists it as key vault, in the Other group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "key-vault")).toMatchObject({
      Generator: KeyVaultGenerator,
      group: "Other",
      name: "key vault",
      path: "../key-vault/index.js",
    });
  });

  it("asks the menu, the common prompts and the admins' group once", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "backendName",
      "adminGroup",
    ]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    // Each run has its own temporary folder, whose name is in the default resource group reference.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-key-vault/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
