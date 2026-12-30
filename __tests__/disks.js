import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const disksPath = fileURLToPath(new URL("../generators/disks/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: DisksGenerator } = await import("../generators/disks/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-disks",
  projectName: "acme-disks",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(DisksGenerator, { resolved: disksPath }).withAnswers({ ...answers, ...overrides });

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

const SETTINGS = [
  "count",
  "diskName",
  "diskSizesGb",
  "location",
  "name",
  "protect",
  "resourceGroupName",
  "resourceGroupStack",
  "retainOnDelete",
  "sku",
  "tags",
];

const STACK_OUTPUTS = ["diskName", "disks"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-disks", file), "utf8");

describe("yo dzangolab-azure:disks", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-disks/${file}`));
    result.assertNoFile("acme-disks/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-disks/Pulumi.yaml", /^name: acme-disks$/m);
    result.assertFileContent("acme-disks/Pulumi.yaml", /^description: Azure managed disks$/m);
    result.assertJsonFileContent("acme-disks/package.json", { main: "index.ts", name: "acme-disks" });
  });

  it("proposes the current folder's name and disks as the project name", async () => {
    const result = await runDirectly({ folderName: "disks", projectName: undefined });

    result.assertFileContent("disks/Pulumi.yaml", `name: ${basename(result.cwd)}-disks`);
  });

  it("writes the stack config, with the disks protected and retained, referring to the resource group project by its default name", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-disks/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-disks:count: 1",
        "  acme-disks:diskSizesGb: 100",
        "  acme-disks:name: staging",
        '  acme-disks:protect: "true"',
        `  acme-disks:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-disks:retainOnDelete: "true"',
        "  acme-disks:tags:",
        "    env: staging",
        "",
      ].join("\n"),
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-disks/notes.md": "kept" });

    result.assertFileContent("acme-disks/notes.md", "kept");
    result.assertFile("acme-disks/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "disks-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-disks", file), "utf8")]));

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      await runDirectly().cd(folder);

      expect(contentsByFile()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the base generator's versions into package.json, without @pulumi/random", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    const packageJson = JSON.parse(readGenerated(result, "package.json"));

    expect(packageJson.dependencies).toEqual({
      "@pulumi/azure-native": versions.pulumi_azure_native,
      "@pulumi/pulumi": versions.pulumi,
    });
    expect(packageJson.devDependencies).toEqual({ "@types/node": versions.types_node, typescript: versions.typescript });
  });

  it("reads the settings of the manual, and no other, in config.ts", async () => {
    const result = await runDirectly();
    const configTs = readGenerated(result, "config.ts");

    const settings = [...configTs.matchAll(/(?:stackConfig\.\w+(?:<[^>]+>)?|getOutputs)\("(\w+)"/g)].map(([, setting]) => setting);

    expect([...new Set(settings)].sort()).toEqual([...SETTINGS].sort());
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await runDirectly();

    for (const line of [
      "const DEFAULT_DISK_SIZE = 100;",
      'const count = stackConfig.getNumber("count") ?? 1;',
      'diskNames: stackConfig.getObject<string[]>("diskName") ?? [],',
      'name: stackConfig.get("name") || getStack(),',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'sku: stackConfig.get("sku") || "Premium_LRS",',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
    ]) {
      result.assertFileContent("acme-disks/config.ts", line);
    }
  });

  it("gives every disk the size of a single number, or the size at its position in a list, else 100 GB", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-disks/config.ts",
      [
        "  const diskSizesGb = Array.from({ length: count }, (_, i) => {",
        "    if (rawSizes === undefined) { return DEFAULT_DISK_SIZE; }",
        '    if (typeof rawSizes === "number") { return rawSizes; }',
        "    return rawSizes[i] ?? DEFAULT_DISK_SIZE;",
        "  });",
      ].join("\n"),
    );
  });

  it("takes resourceGroupName first, then the resourceGroupName output of resourceGroupStack, and fails without both", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-disks/config.ts",
      'stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
    );
    result.assertFileContent(
      "acme-disks/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-disks/config.ts", "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);");
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-disks/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("defaults the location to the resource group's", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-disks/config.ts",
      'location: stackConfig.get("location")\n      ?? getResourceGroupOutput({ resourceGroupName }).apply(rg => rg.location),',
    );
  });

  it("declares count empty disks, named <name>-<n> in Pulumi, with the options protect and retainOnDelete", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-disks/index.ts", "const disks = Array.from({ length: config.count }, (_, i) => {");
    result.assertFileContent("acme-disks/index.ts", "return new Disk(\n      `${config.name}-${i}`,");
    result.assertFileContent("acme-disks/index.ts", 'creationData: { createOption: "Empty" },');
    result.assertFileContent("acme-disks/index.ts", "diskSizeGB: config.diskSizesGb[i],");
    result.assertFileContent("acme-disks/index.ts", "sku: { name: config.sku },");
    result.assertFileContent(
      "acme-disks/index.ts",
      "  const options = {\n    protect: config.protect,\n    retainOnDelete: config.retainOnDelete,\n  };",
    );
  });

  it("sets the name in Azure only for a disk with an entry in diskName, and leaves the others to Pulumi", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-disks/index.ts", "...(config.diskNames[i] && { diskName: config.diskNames[i] }),");
    result.assertNoFileContent("acme-disks/index.ts", /^\s+diskName: `/m);
  });

  it("returns the two stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    result.assertFileContent("acme-disks/index.ts", "diskName: disks.map((disk) => disk.name),");
    result.assertFileContent("acme-disks/index.ts", "disks: disks.map((disk) => ({ id: disk.id, name: disk.name })),");
  });

  it("documents the settings, the stack outputs and the disk sizes in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Disk sizes"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(SETTINGS);
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-disks/README.md", "| `count` | number | `1` |");
    result.assertFileContent("acme-disks/README.md", "| `diskSizesGb` | number, or list of numbers | `100` for each disk |");
    result.assertFileContent("acme-disks/README.md", "| `sku` | string | `Premium_LRS` |");
    result.assertFileContent("acme-disks/README.md", "If the list is shorter than `count`, the other disks get 100 GB.");
    result.assertFileContent("acme-disks/README.md", "If you decrease `count`, Pulumi deletes the last disks and their data.");
    result.assertFileContent("acme-disks/README.md", "acme-disks:count: 3");
    result.assertFileContent("acme-disks/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing disks", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "disks" });

  it("offers disks in the Other group, after vnet", () => {
    const otherValues = MENU_ENTRIES.filter((entry) => entry.group === "Other").map((entry) => entry.value);

    expect(otherValues.indexOf("disks")).toBeGreaterThan(otherValues.indexOf("vnet"));
  });

  it("asks the menu and the common prompts once, and nothing else", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "backendName",
    ]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    // Each run has its own temporary folder, whose name is in the default resource group reference.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-disks/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
