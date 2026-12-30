import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

const staticIpPath = fileURLToPath(new URL("../generators/static-ip/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: StaticIpGenerator } = await import("../generators/static-ip/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-static-ip",
  projectName: "acme-static-ip",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(StaticIpGenerator, { resolved: staticIpPath }).withAnswers({ ...answers, ...overrides });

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

const STACK_OUTPUTS = ["id", "ipAddress", "publicIpAddressName"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-static-ip", file), "utf8");

describe("yo dzangolab-azure:static-ip", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-static-ip/${file}`));
    result.assertNoFile("acme-static-ip/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-static-ip/Pulumi.yaml", /^name: acme-static-ip$/m);
    result.assertFileContent("acme-static-ip/Pulumi.yaml", /^description: Azure static public IP address$/m);
    result.assertJsonFileContent("acme-static-ip/package.json", { main: "index.ts", name: "acme-static-ip" });
  });

  it("proposes the current folder's name and static-ip as the project name", async () => {
    const result = await runDirectly({ folderName: "static-ip", projectName: undefined });

    result.assertFileContent("static-ip/Pulumi.yaml", `name: ${basename(result.cwd)}-static-ip`);
  });

  it("writes the stack config, protecting the address and referring to the resource group and vnet projects by their default names", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-static-ip/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-static-ip:name: staging",
        '  acme-static-ip:protect: "true"',
        `  acme-static-ip:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-static-ip:retainOnDelete: "true"',
        "  acme-static-ip:tags:",
        "    env: staging",
        `  acme-static-ip:vnetStack: ${basename(result.cwd)}-vnet`,
        "",
      ].join("\n"),
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-static-ip/notes.md": "kept" });

    result.assertFileContent("acme-static-ip/notes.md", "kept");
    result.assertFile("acme-static-ip/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "static-ip-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-static-ip", file), "utf8")]));

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      await runDirectly().cd(folder);

      expect(contentsByFile()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the base generator's versions into package.json, and no other dependency", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    expect(JSON.parse(readGenerated(result, "package.json"))).toEqual({
      dependencies: { "@pulumi/azure-native": versions.pulumi_azure_native, "@pulumi/pulumi": versions.pulumi },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
      main: "index.ts",
      name: "acme-static-ip",
    });
  });

  it("reads the settings with the manual's defaults in config.ts, and has no location setting", async () => {
    const result = await runDirectly();

    for (const line of [
      'name: stackConfig.get("name") || getStack(),',
      'protect: stackConfig.getBoolean("protect"),',
      'publicIpAddressName: stackConfig.get("publicIpAddressName"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
    ]) {
      result.assertFileContent("acme-static-ip/config.ts", line);
    }
    result.assertNoFileContent("acme-static-ip/config.ts", 'stackConfig.get("location")');
  });

  it("takes resourceGroupName first, then the resourceGroupName output of resourceGroupStack, and fails without both", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-static-ip/config.ts",
      'stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
    );
    result.assertFileContent(
      "acme-static-ip/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("reads the location from vnetStack, whose default is the <prefix>-vnet project", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-static-ip/config.ts", 'const prefix = getProject().split("-")[0];');
    result.assertFileContent(
      "acme-static-ip/config.ts",
      'location: (await getOutputs("vnetStack", ["location"], `${prefix}-vnet`))?.[0],',
    );
    result.assertFileContent("acme-static-ip/config.ts", "const reference = new Config().get(settingName) ?? defaultReference;");
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>], and reads secret outputs too", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-static-ip/config.ts", "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);");
    result.assertFileContent("acme-static-ip/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("provisions one Standard static address, named in Pulumi by name, and in Azure by publicIpAddressName only when set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-static-ip/index.ts",
      [
        "  const publicIpAddress = new PublicIPAddress(",
        "    config.name,",
        "    {",
        "      ...(config.publicIpAddressName && { publicIpAddressName: config.publicIpAddressName }),",
        "      location: config.location,",
        '      publicIPAllocationMethod: "Static",',
        "      resourceGroupName: config.resourceGroupName,",
        '      sku: { name: "Standard" },',
        "      tags: config.tags,",
        "    },",
        "    options",
        "  );",
      ].join("\n"),
    );
    result.assertFileContent("acme-static-ip/index.ts", "protect: config.protect,\n    retainOnDelete: config.retainOnDelete,");
  });

  it("returns the three stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
  });

  it("documents the three stack outputs, the settings' defaults and the replacement warning in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-static-ip/README.md", "| `name` | string | `<stack>` |");
    result.assertFileContent("acme-static-ip/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
    result.assertFileContent("acme-static-ip/README.md", "If you change `name` or `publicIpAddressName`, Pulumi replaces the resource, and the address changes.");
    result.assertFileContent("acme-static-ip/README.md", "Membership of an Entra group with one of these roles on the resource group: Contributor, or Network Contributor. The group must exist before you run `pulumi up`.");
    result.assertFileContent("acme-static-ip/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
    result.assertFileContent("acme-static-ip/README.md", `\`vnetStack\` refers to the project \`${basename(result.cwd)}-vnet\``);
    result.assertFileContent(
      "acme-static-ip/README.md",
      "1. Set `protect` to `false` in `Pulumi.staging.yaml`.\n2. Run `pulumi up`, so that the stack records the change.\n3. Run `pulumi destroy`.",
    );
  });
});

describe("yo dzangolab-azure, choosing static ip", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "static-ip" });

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
          file.split("acme-static-ip/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
