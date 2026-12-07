import { basename } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

const resourceGroupPath = fileURLToPath(new URL("../generators/resource-group/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: ResourceGroupGenerator } = await import("../generators/resource-group/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-resource-group",
  location: "westeurope",
  projectName: "acme-resource-group",
  resourceGroupName: "acme-rg",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(ResourceGroupGenerator, { resolved: resourceGroupPath }).withAnswers({ ...answers, ...overrides });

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

describe("yo dzangolab-azure:resource-group", () => {
  it("asks the three common prompts, then the Azure region and the name of the resource group", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "stackName",
      "location",
      "resourceGroupName",
    ]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-resource-group/${file}`));
    result.assertNoFile("acme-resource-group/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-resource-group/Pulumi.yaml", /^name: acme-resource-group$/m);
    result.assertJsonFileContent("acme-resource-group/package.json", { main: "index.ts", name: "acme-resource-group" });
  });

  it("writes the answers into the stack config, under the project's name", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-resource-group/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-resource-group:location: westeurope",
        "  acme-resource-group:name: staging",
        '  acme-resource-group:protect: "false"',
        "  acme-resource-group:resourceGroupName: acme-rg",
        '  acme-resource-group:retainOnDelete: "false"',
        "  acme-resource-group:tags:",
        "    env: staging",
        "",
      ].join("\n"),
    );
  });

  it("proposes Germany West Central as the region, and the project name as the resource group name", async () => {
    const result = await runDirectly({ location: undefined, resourceGroupName: undefined });

    result.assertFileContent("acme-resource-group/Pulumi.staging.yaml", "acme-resource-group:location: germanywestcentral");
    result.assertFileContent("acme-resource-group/Pulumi.staging.yaml", "acme-resource-group:resourceGroupName: acme-resource-group");
  });

  it("proposes the project name as the resource group name when the project name is given as an option", async () => {
    const result = await runDirectly({ resourceGroupName: undefined }).withOptions({ projectName: "infra-rg" });

    expect(result.askedQuestions.map((question) => question.name)).not.toContain("projectName");
    result.assertFileContent("acme-resource-group/Pulumi.staging.yaml", "infra-rg:resourceGroupName: infra-rg");
  });

  it("proposes the current folder's name and resource-group as the project name", async () => {
    const result = await runDirectly({ folderName: "resource-group", projectName: undefined });

    result.assertFileContent("resource-group/Pulumi.yaml", `name: ${basename(result.cwd)}-resource-group`);
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-resource-group/notes.md": "kept" });

    result.assertFileContent("acme-resource-group/notes.md", "kept");
    result.assertFile("acme-resource-group/index.ts");
  });

  it("writes the base generator's versions into package.json", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent("acme-resource-group/package.json", {
      dependencies: { "@pulumi/azure-native": versions.pulumi_azure_native, "@pulumi/pulumi": versions.pulumi },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
    });
  });

  it("returns the four stack outputs of the manual", async () => {
    const result = await runDirectly();

    for (const output of ["id:", "location:", "name:", "resourceGroupName:"]) {
      result.assertFileContent("acme-resource-group/index.ts", output);
    }
  });
});

describe("yo dzangolab-azure, choosing resource group", () => {
  const runThroughTheMenu = (overrides = {}) =>
    helpers
      .run(AzureGenerator, { resolved: appPath })
      .withAnswers({ ...answers, generatorName: "resource-group", ...overrides });

  it("asks the menu and the common prompts once, then the resource group's own prompts", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "location",
      "resourceGroupName",
    ]);
  });

  it("proposes the project name typed in the CLI as the resource group name", async () => {
    const result = await runThroughTheMenu({ resourceGroupName: undefined });

    result.assertFileContent("acme-resource-group/Pulumi.staging.yaml", "acme-resource-group:resourceGroupName: acme-resource-group");
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = (await runThroughTheMenu()).getSnapshot();
    const directly = (await runDirectly()).getSnapshot();

    const contentsByFile = (snapshot) =>
      Object.fromEntries(Object.entries(snapshot).map(([file, { contents }]) => [file.split("acme-resource-group/")[1], contents]));

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
