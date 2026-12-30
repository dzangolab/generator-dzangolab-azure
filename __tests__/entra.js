import { spawnSync } from "node:child_process";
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
  dockerSwarm: true,
  folderName: "acme-entra",
  groupName: "acme-staging",
  groupObjectId: "",
  members: "alice@example.com, bob@example.com",
  owners: "alice@example.com",
  projectName: "acme-entra",
  resourceGroup: "default",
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
  "roles.ts",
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
      "backendName",
      "groupName",
      "groupObjectId",
      "owners",
      "members",
      "dockerSwarm",
      "resourceGroup",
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
        "  acme-entra:group:",
        '    displayName: "acme-staging"',
        '    members: ["alice@example.com","bob@example.com"]',
        '    owners: ["alice@example.com"]',
        '  acme-entra:protect: "false"',
        `  acme-entra:resourceGroupStack: "${basename(result.cwd)}-resource-group"`,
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

  it("writes only the setting of the chosen resource group", async () => {
    const otherStack = await run({ resourceGroup: "stack", resourceGroupStack: "acme-rg/global" });
    const byName = await run({ resourceGroup: "name", resourceGroupName: "rg-acme" });

    otherStack.assertFileContent("acme-entra/Pulumi.staging.yaml", 'acme-entra:resourceGroupStack: "acme-rg/global"');
    otherStack.assertNoFileContent("acme-entra/Pulumi.staging.yaml", "resourceGroupName");
    byName.assertFileContent("acme-entra/Pulumi.staging.yaml", 'acme-entra:resourceGroupName: "rg-acme"');
    byName.assertNoFileContent("acme-entra/Pulumi.staging.yaml", "resourceGroupStack");
  });

  it("comments out the resource group and the roles when there is no resource group yet", async () => {
    const result = await run({ resourceGroup: "none" });
    const read = ({ cwd }) =>
      readFileSync(join(cwd, "acme-entra/Pulumi.staging.yaml"), "utf8").replaceAll(basename(cwd), "<folder>");
    // Read before the next run, which deletes this one's folder.
    const config = read(result);

    result.assertFileContent("acme-entra/README.md", "It has no resource group yet");

    expect(config.split("\n").filter((line) => /resourceGroup|role/i.test(line) && !line.startsWith("  # "))).toEqual([]);
    // Uncommented, it is the config of a group whose resource group exists.
    expect(config.replace(/^ {2}# No resource group yet.*\n/m, "").replace(/^ {2}# /gm, "  ")).toBe(
      read(await run()),
    );
  });

  it("refuses an empty resource group given as an option", async () => {
    await expect(run().withOptions({ resourceGroupName: " " })).rejects.toThrow("resourceGroupName is empty");
  });

  // The definitions below are those of Azure's built-in roles, shortened.
  it("refuses the roles that can assign roles, as the manual says, in roles.ts", () => {
    const script = `
      const { checkAssignableRole, checkRole } = require("./generators/entra/templates/entra/roles.ts");
      const role = (roleName, actions, notActions = [], condition = null) =>
        ({ name: "id", properties: { permissions: [{ actions, condition, notActions }], roleName } });
      const accepts = (check, definition) => { try { check(definition); return true; } catch { return false; } };
      const write = "Microsoft.Authorization/roleAssignments/write";
      const roles = [
        role("Owner", ["*"]),
        role("Contributor", ["*"], ["Microsoft.Authorization/*/Delete", "Microsoft.Authorization/*/Write"]),
        role("User Access Administrator", ["*/read", "Microsoft.Authorization/*"]),
        role("Role Based Access Control Administrator", [write, "*/read"]),
        role("Key Vault Data Access Administrator", [write], [], "((...))"),
        role("Key Vault Administrator", ["Microsoft.Authorization/*/read"]),
      ];
      console.log(JSON.stringify(roles.map((r) => [r.properties.roleName, accepts(checkRole, r), accepts(checkAssignableRole, r)])));
    `;
    const { stderr, stdout } = spawnSync(process.execPath, ["--import", "tsx", "--input-type=commonjs", "-e", script], {
      cwd: fileURLToPath(new URL("..", import.meta.url)),
      encoding: "utf8",
    });

    expect(stderr).toBe("");
    // [role, accepted in role, accepted in assignableRoles]
    expect(JSON.parse(stdout)).toEqual([
      ["Owner", false, false],
      ["Contributor", true, true],
      ["User Access Administrator", false, false],
      ["Role Based Access Control Administrator", true, false],
      ["Key Vault Data Access Administrator", true, false],
      ["Key Vault Administrator", true, true],
    ]);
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
      backendName: "staging",
      ...answers,
      dockerSwarm: "false",
      resourceGroupName: "rg-acme",
    });

    expect(result.askedQuestions).toEqual([]);
    result.assertFileContent("acme-entra/Pulumi.staging.yaml", 'acme-entra:resourceGroupName: "rg-acme"');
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
    expect(program.match(/new (Group|RoleAssignment)\(/g)).toHaveLength(2);
    expect(program.match(/^\s+(\{ \.\.\.options.*\},|options,)$/gm)).toHaveLength(2);
  });

  it("refuses a dockerSwarm option that is neither true nor false", async () => {
    const options = { ...answers, dockerSwarm: "no" };

    await expect(helpers.run(EntraGenerator, { resolved: entraPath }).withOptions(options)).rejects.toThrow(
      'dockerSwarm must be true or false, not "no"',
    );
  });

  it("writes the manual's resource names, outputs and unknown email match in index.ts", async () => {
    const result = await run();

    for (const line of [
      "const NO_USER_MESSAGE = /User with UPN .* was not found|User not found with mail/;",
      "`${displayName}-${role}`,",
      "roleAssignments: config.roleAssignments,",
      "objectId: group.objectId,",
    ]) {
      result.assertFileContent("acme-entra/index.ts", line);
    }
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await run();

    for (const line of [
      'const group = stackConfig.requireObject<GroupConfig>("group");',
      "group.users is now group.members",
      "Set resourceGroupName, or resourceGroupStack",
      'getObject<RoleAssignmentConfig[]>("roleAssignments") ?? [];',
      "if (!resourceGroupName && roleAssignments.length > 0) {",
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
