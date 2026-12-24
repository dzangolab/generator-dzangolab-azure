import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const entraPath = fileURLToPath(new URL("../generators/entra/index.js", import.meta.url));

const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: EntraGenerator } = await import("../generators/entra/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  directoryRoles: ["Directory Readers"],
  dockerSwarm: true,
  folderName: "acme-entra",
  groupName: "acme-staging",
  groupObjectId: "",
  members: "alice@example.com, bob@example.com",
  owners: "alice@example.com",
  projectName: "acme-entra",
  stackName: "staging",
};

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

const run = (overrides = {}) =>
  helpers.run(EntraGenerator, { resolved: entraPath }).withAnswers({ ...answers, ...overrides });

describe("yo dzangolab-azure:entra", () => {
  it("asks the common prompts, then those of the manual, in its order", async () => {
    const result = await run();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "stackName",
      "groupName",
      "groupObjectId",
      "owners",
      "members",
      "dockerSwarm",
      "resourceGroup",
      "directoryRoles",
    ]);
  });

  it("generates the Pulumi project, without naming Dzango", async () => {
    const result = await run();

    result.assertFile(GENERATED_FILES.map((file) => `acme-entra/${file}`));
    result.assertNoFile("acme-entra/Pulumi.stack.yaml");

    for (const file of GENERATED_FILES) {
      expect(readFileSync(join(result.cwd, "acme-entra", file), "utf8")).not.toMatch(/dzango/i);
    }
  });

  it("writes the group, and the roles of a Docker swarm, in the stack config", async () => {
    const result = await run();

    result.assertEqualsFileContent(
      "acme-entra/Pulumi.staging.yaml",
      [
        "config:",
        '  acme-entra:directoryRoles: ["Directory Readers"]',
        "  acme-entra:group:",
        '    displayName: "acme-staging"',
        '    members: ["alice@example.com","bob@example.com"]',
        '    owners: ["alice@example.com"]',
        '  acme-entra:protect: "false"',
        `  # acme-entra:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-entra:retainOnDelete: "false"',
        "  acme-entra:roleAssignments:",
        "    - role: Contributor",
        "    - role: Key Vault Administrator",
        "    - role: Role Based Access Control Administrator",
        "      assignableRoles:",
        "        - Key Vault Administrator",
        "        - Key Vault Secrets Officer",
        "        - Key Vault Secrets User",
        "",
      ].join("\n"),
    );
  });

  it("reads the resource group's stack when the group gets its roles there", async () => {
    const result = await run({ resourceGroup: true });

    result.assertFileContent(
      "acme-entra/Pulumi.staging.yaml",
      `\n  acme-entra:resourceGroupStack: ${basename(result.cwd)}-resource-group\n`,
    );
  });

  it("refuses a resourceGroup option that is neither true nor false", async () => {
    const options = { ...answers, directoryRoles: "Directory Readers", resourceGroup: "no" };

    await expect(helpers.run(EntraGenerator, { resolved: entraPath }).withOptions(options)).rejects.toThrow(
      'resourceGroup must be true or false, not "no"',
    );
  });

  it("writes no Azure role when the group is not for a Docker swarm", async () => {
    const result = await run({ dockerSwarm: false });

    result.assertFileContent("acme-entra/Pulumi.staging.yaml", "  acme-entra:roleAssignments: []\n");
  });

  it("writes the ID of an existing group, and empty lists for no owners or members", async () => {
    const result = await run({ groupObjectId: "ec3f", members: "", owners: " " });

    result.assertFileContent("acme-entra/Pulumi.staging.yaml", '    objectId: "ec3f"\n    members: []\n    owners: []\n');
  });

  it("refuses a group with no name", async () => {
    await expect(run({ groupName: " " })).rejects.toThrow("Type the name of the group");
  });

  it("takes its answers from options, without asking them again", async () => {
    const result = await helpers.run(EntraGenerator, { resolved: entraPath }).withOptions({
      ...answers,
      directoryRoles: "Directory Readers,Groups Administrator",
      dockerSwarm: "false",
      resourceGroup: "false",
    });

    expect(result.askedQuestions).toEqual([]);
    result.assertFileContent("acme-entra/Pulumi.staging.yaml", '["Directory Readers","Groups Administrator"]');
    result.assertFileContent("acme-entra/Pulumi.staging.yaml", "roleAssignments: []");
  });

  it("is in the menu's Other group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "entra")).toMatchObject({
      Generator: EntraGenerator,
      group: "Other",
    });
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "entra-rerun-"));
    const contents = () => GENERATED_FILES.map((file) => readFileSync(join(folder, "acme-entra", file), "utf8"));

    try {
      await run().cd(folder);
      const firstContents = contents();

      await run().cd(folder);

      expect(contents()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("generates the same project through the menu, asking the common prompts once", async () => {
    const throughTheMenu = await helpers
      .run(AzureGenerator, { resolved: appPath })
      .withAnswers({ ...answers, generatorName: "entra" });
    const directly = await run();
    // Each run has its own temporary folder, whose name is in the default resource group reference.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-entra/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(throughTheMenu.askedQuestions.filter((question) => question.name === "projectName")).toHaveLength(1);
    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });

  it("passes protect and retainOnDelete to every resource", async () => {
    const result = await run();
    const program = readFileSync(join(result.cwd, "acme-entra", "index.ts"), "utf8");

    expect(program).toContain("protect: config.protect,\n    retainOnDelete: config.retainOnDelete,");
    expect(program.match(/new (Group|RoleAssignment|DirectoryRoleAssignment)\(/g)).toHaveLength(3);
    expect(program.match(/^\s+(\{ \.\.\.options.*\},|options,)$/gm)).toHaveLength(3);
  });

  it("refuses a dockerSwarm option that is neither true nor false", async () => {
    const options = { ...answers, directoryRoles: "Directory Readers", dockerSwarm: "no" };

    await expect(helpers.run(EntraGenerator, { resolved: entraPath }).withOptions(options)).rejects.toThrow(
      'dockerSwarm must be true or false, not "no"',
    );
  });

  it("writes the manual's roles with their IDs, resource names, outputs and unknown email match in index.ts", async () => {
    const result = await run();

    for (const line of [
      '"Contributor": "b24988ac-6180-42a0-ab88-20f7382dd24c",',
      '"Key Vault Administrator": "00482a5a-887f-4fb3-b363-3b7fe8e74483",',
      '"Key Vault Crypto Officer": "14b46e9e-c2b7-41b4-b07b-48a6ebf60603",',
      '"Key Vault Secrets Officer": "b86a8fe4-44ce-4948-aee5-eccb2c155cd7",',
      '"Key Vault Secrets User": "4633458b-17de-408a-b874-0445c86b69e6",',
      '"Role Based Access Control Administrator": "f58310d9-a9f6-439a-9e8d-f62e7b41a168",',
      '"Storage Blob Data Contributor": "ba92f5b4-2d11-453d-a403-e96b0029c9fe",',
      '"Directory Readers": "88d8e3e3-8f55-4a1e-953a-9b9898b8876b",',
      '"Groups Administrator": "fdd7a751-b60b-444a-984c-02652fe8fa1c",',
      "const NO_USER_MESSAGE = /User with UPN .* was not found|User not found with mail/;",
      "`${displayName}-${role}`,",
      "`${displayName}-${role}-${email}`,",
      "roleAssignments: config.roleAssignments,",
      "objectId: group.objectId,",
    ]) {
      result.assertFileContent("acme-entra/index.ts", line);
    }
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await run();

    for (const line of [
      '?? ["Directory Readers"],',
      'group: stackConfig.requireObject<GroupConfig>("group"),',
      'getObject<RoleAssignmentConfig[]>("roleAssignments") ?? [],',
      'getOutputs("resourceGroupStack", ["resourceGroupName"])',
    ]) {
      result.assertFileContent("acme-entra/config.ts", line);
    }
  });

  it("keeps the files already there", async () => {
    const result = await run().withFiles({ "acme-entra/notes.md": "kept" });

    result.assertFileContent("acme-entra/notes.md", "kept");
  });
});
