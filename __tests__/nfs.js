import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";
import { toAccountName } from "../generators/nfs/index.js";

const nfsPath = fileURLToPath(new URL("../generators/nfs/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: NfsGenerator } = await import("../generators/nfs/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-nfs",
  projectName: "acme-nfs",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(NfsGenerator, { resolved: nfsPath }).withAnswers({ ...answers, ...overrides });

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
  "accountName",
  "location",
  "name",
  "protect",
  "resourceGroupName",
  "resourceGroupStack",
  "retainOnDelete",
  "shareName",
  "shareQuotaGiB",
  "tags",
  "vnetStack",
];

const STACK_OUTPUTS = [
  "accountName",
  "fileShareName",
  "mountHost",
  "mountPath",
  "privateEndpointId",
  "storageAccountId",
];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-nfs", file), "utf8");

describe("toAccountName", () => {
  it("joins the project and stack names, as in the manual's example", () => {
    expect(toAccountName("acme-nfs", "staging")).toBe("acmenfsstaging");
  });

  it("keeps only lowercase letters and digits, and at most 24 of them", () => {
    expect(toAccountName("My_Big.Project-nfs", "weu-20260612")).toBe("mybigprojectnfsweu202606");
  });
});

describe("yo dzangolab-azure:nfs", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-nfs/${file}`));
    result.assertNoFile("acme-nfs/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project, without naming production", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-nfs/Pulumi.yaml", /^name: acme-nfs$/m);
    result.assertNoFileContent("acme-nfs/Pulumi.yaml", /dzango|production/i);
    result.assertJsonFileContent("acme-nfs/package.json", { main: "index.ts", name: "acme-nfs" });
  });

  it("proposes the current folder's name and nfs as the project name", async () => {
    const result = await runDirectly({ folderName: "nfs", projectName: undefined });

    result.assertFileContent("nfs/Pulumi.yaml", `name: ${basename(result.cwd)}-nfs`);
  });

  it("writes the stack config of the manual's example, with the share protected and retained", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-nfs/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-nfs:accountName: acmenfsstaging",
        "  acme-nfs:name: staging",
        '  acme-nfs:protect: "true"',
        `  acme-nfs:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-nfs:retainOnDelete: "true"',
        '  acme-nfs:shareQuotaGiB: "100"',
        "  acme-nfs:tags:",
        "    env: staging",
        `  acme-nfs:vnetStack: ${basename(result.cwd)}-vnet`,
        "",
      ].join("\n"),
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-nfs/notes.md": "kept" });

    result.assertFileContent("acme-nfs/notes.md", "kept");
    result.assertFile("acme-nfs/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "nfs-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-nfs", file), "utf8")]));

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

    const settings = [...configTs.matchAll(/(?:stackConfig\.\w+(?:<[^>]+>)?|getOutputs(?:<\w+>)?)\(\s*"(\w+)"/g)].map(
      ([, setting]) => setting,
    );

    expect([...new Set(settings)].sort()).toEqual([...SETTINGS].sort());
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await runDirectly();

    for (const line of [
      'accountName: stackConfig.get("accountName"),',
      'name: stackConfig.get("name") || getStack(),',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'shareName: stackConfig.get("shareName") || "nfs",',
      'shareQuotaGiB: stackConfig.getNumber("shareQuotaGiB") ?? 100,',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
    ]) {
      result.assertFileContent("acme-nfs/config.ts", line);
    }
  });

  it("reads the resource group's stack only when resourceGroupName or location is missing, and fails without them", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-nfs/config.ts", "if (!resourceGroupName || !location) {\n    const [resourceGroupOutput, locationOutput] =");
    result.assertFileContent(
      "acme-nfs/config.ts",
      '(await getOutputs("resourceGroupStack", ["resourceGroupName", "location"])) ?? [];',
    );
    result.assertFileContent(
      "acme-nfs/config.ts",
      '"Set resourceGroupStack to the stack of the resource group project, or set both resourceGroupName and location"',
    );
  });

  it("reads vnetId and the first of privateSubnetIds from vnetStack, by default <prefix>-vnet", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-nfs/config.ts", 'const prefix = getProject().split("-")[0];');
    result.assertFileContent(
      "acme-nfs/config.ts",
      '"vnetStack",\n    ["vnetId", "privateSubnetIds"],\n    `${prefix}-vnet`',
    );
    result.assertFileContent("acme-nfs/config.ts", "privateSubnetId: privateSubnetIds[0],");
    result.assertFileContent("acme-nfs/config.ts", "const reference = new Config().get(settingName) ?? defaultReference;");
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>], and reads secret outputs", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-nfs/config.ts", "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);");
    result.assertFileContent("acme-nfs/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("names the storage account name in Pulumi, and accountName in Azure only when it is set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-nfs/index.ts",
      "new StorageAccount(\n    config.name,\n    {\n      ...(config.accountName && { accountName: config.accountName }),",
    );
  });

  it("closes the storage account to the internet, and lets NFS traffic in from the virtual network", async () => {
    const result = await runDirectly();

    for (const line of [
      'kind: "FileStorage",',
      'sku: { name: "Premium_LRS" },',
      'publicNetworkAccess: "Disabled",',
      "allowBlobPublicAccess: false,",
      "enableHttpsTrafficOnly: false,",
      'enabledProtocols: "NFS",',
      "shareQuota: config.shareQuotaGiB,",
    ]) {
      result.assertFileContent("acme-nfs/index.ts", line);
    }
  });

  it("declares the private DNS zone, its link, the private endpoint and its zone group with the manual's names", async () => {
    const result = await runDirectly();

    for (const line of [
      'privateZoneName: "privatelink.file.core.windows.net",',
      "`${config.name}-file-dns`,",
      "virtualNetworkLinkName: `${config.name}-file-dns-link`,",
      "registrationEnabled: false,",
      "privateEndpointName: `${config.name}-file-pe`,",
      "subnet: { id: config.privateSubnetId },",
      'groupIds: ["file"],',
      'privateDnsZoneGroupName: "default",',
    ]) {
      result.assertFileContent("acme-nfs/index.ts", line);
    }
  });

  it("passes protect and retainOnDelete to every resource", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    expect(indexTs.match(/^ {4}(?:\{ \.\.\.)?options(?:, parent: \w+ \})?,$/gm)).toHaveLength(6);
  });

  it("returns the six stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+)[:,]/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    result.assertFileContent("acme-nfs/index.ts", "accountName: storageAccount.name,");
    result.assertFileContent("acme-nfs/index.ts", "const mountHost = interpolate`${storageAccount.name}.file.core.windows.net`;");
    result.assertFileContent(
      "acme-nfs/index.ts",
      "mountPath: interpolate`${mountHost}:/${storageAccount.name}/${config.shareName}`,",
    );
  });

  it("documents the settings, the resources and the stack outputs in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Storage account name"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(SETTINGS);
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-nfs/README.md", "| `shareQuotaGiB` | number | `100` |");
    result.assertFileContent("acme-nfs/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
    result.assertFileContent("acme-nfs/README.md", "A `name` with hyphens, such as `acme-staging`, doesn't fit: set `accountName` instead.");
    result.assertFileContent("acme-nfs/README.md", "Two stacks of the project in the same resource group conflict.");
    result.assertFileContent("acme-nfs/README.md", "`accountName` is `acmenfsstaging`.");
    result.assertFileContent("acme-nfs/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing nfs", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "nfs" });

  it("offers nfs in the Other group, after vnet", () => {
    const otherValues = MENU_ENTRIES.filter((entry) => entry.group === "Other").map((entry) => entry.value);

    expect(otherValues.indexOf("nfs")).toBeGreaterThan(otherValues.indexOf("vnet"));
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
          file.split("acme-nfs/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
