import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const managersPath = fileURLToPath(new URL("../generators/managers/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));
const nunjucksTemplates = fileURLToPath(new URL("../generators/managers/templates/managers/nunjucks", import.meta.url));

const { default: ManagersGenerator, validateManagerCount } = await import("../generators/managers/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-managers",
  projectName: "acme-managers",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(ManagersGenerator, { resolved: managersPath }).withAnswers({ ...answers, ...overrides });

const NUNJUCKS_FILES = [
  "cloud-init.ubuntu.njx",
  "monitor-outbound.service.njk",
  "monitor-outbound.sh.njk",
  "msmtprc.njk",
  "netbird.json.njk",
  "sshd_config.njk",
  "swarm-leave.service.njk",
  "swarm-leave.sh.njk",
  "swarm-node-prune.sh.njk",
];

const GENERATED_FILES = [
  ".gitignore",
  "config.ts",
  "index.ts",
  "package.json",
  "Pulumi.staging.yaml",
  "Pulumi.yaml",
  "README.md",
  "tsconfig.json",
  ...NUNJUCKS_FILES.map((file) => `nunjucks/${file}`),
];

// The manual's settings, in its order, without the common settings protect and retainOnDelete.
const SETTINGS = [
  "alertEmail",
  "cloudInitTemplate",
  "disks",
  "groups",
  "imageOffer",
  "imagePublisher",
  "imageSku",
  "imageVersion",
  "keyVaultStack",
  "loadBalancerStack",
  "maxCount",
  "minCount",
  "name",
  "netbirdManagementUrl",
  "netbirdSetupKey",
  "osDiskSizeGb",
  "packages",
  "resourceGroupName",
  "resourceGroupStack",
  "smtpFrom",
  "smtpHost",
  "smtpPassword",
  "smtpPort",
  "smtpUser",
  "sshPort",
  "swapFile",
  "swapSize",
  "tags",
  "users",
  "vmScaleSetName",
  "vmSize",
  "vnetStack",
];

const STACK_OUTPUTS = ["vmScaleSetName", "vmssId"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-managers", file), "utf8");

describe("yo dzangolab-azure:managers", () => {
  it("asks the three common prompts, then how many managers", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "stackName",
      "managerCount",
    ]);
  });

  it("asks how many managers as a number, 3 by default", async () => {
    const questions = {};

    await helpers.run(ManagersGenerator, { resolved: managersPath }).withAnswers(answers, {
      callback: (answer, { question }) => {
        questions[question.name] = question;

        return answer;
      },
    });

    expect(questions.managerCount).toMatchObject({ default: 3, message: "How many managers?", type: "number" });
  });

  it("accepts 0 or more managers, as a whole number", () => {
    expect(validateManagerCount(0)).toBe(true);
    expect(validateManagerCount(3)).toBe(true);
    expect(validateManagerCount("5")).toBe(true);
    expect(validateManagerCount(-1)).not.toBe(true);
    expect(validateManagerCount(2.5)).not.toBe(true);
    expect(validateManagerCount(Number.NaN)).not.toBe(true);
    expect(validateManagerCount("")).not.toBe(true);
    expect(validateManagerCount("three")).not.toBe(true);
  });

  it("fails on a number of managers, given as an option, that is not a whole number", async () => {
    await expect(
      helpers.run(ManagersGenerator, { resolved: managersPath }).withOptions({ ...answers, managerCount: "three" }),
    ).rejects.toThrow("How many managers?");
  });

  it("does not ask how many managers when it is given as an option", async () => {
    const result = await helpers
      .run(ManagersGenerator, { resolved: managersPath })
      .withOptions({ ...answers, managerCount: "5" });

    expect(result.askedQuestions).toEqual([]);
    result.assertFileContent("acme-managers/Pulumi.staging.yaml", /^ {2}acme-managers:minCount: 5$/m);
  });

  it("generates the Pulumi project and its nunjucks folder in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-managers/${file}`));
    result.assertNoFile("acme-managers/Pulumi.stack.yaml");
  });

  it("copies every nunjucks template the cloud-init template includes", () => {
    const cloudInit = readFileSync(join(nunjucksTemplates, "cloud-init.ubuntu.njx"), "utf8");
    const included = [...cloudInit.matchAll(/{% include "nunjucks\/([^"]+)" %}/g)].map(([, file]) => file);

    expect(readdirSync(nunjucksTemplates).sort()).toEqual(NUNJUCKS_FILES);
    expect(NUNJUCKS_FILES).toEqual(expect.arrayContaining(included));
  });

  it("names the Pulumi project and the npm package after the project, without naming Dzango", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/Pulumi.yaml", /^name: acme-managers$/m);
    result.assertFileContent("acme-managers/Pulumi.yaml", /^description: Docker swarm manager nodes on Azure$/m);
    result.assertJsonFileContent("acme-managers/package.json", { main: "index.ts", name: "acme-managers" });

    for (const file of GENERATED_FILES) {
      expect(readGenerated(result, file)).not.toMatch(/dzango|production/i);
    }
  });

  it("proposes the current folder's name and managers as the project name", async () => {
    const result = await runDirectly({ folderName: "managers", projectName: undefined });

    result.assertFileContent("managers/Pulumi.yaml", `name: ${basename(result.cwd)}-managers`);
  });

  it("writes the stack config, protected and retained, with the number of managers as minCount and maxCount", async () => {
    const result = await runDirectly({ managerCount: 5 });

    result.assertEqualsFileContent(
      "acme-managers/Pulumi.staging.yaml",
      [
        "config:",
        `  acme-managers:keyVaultStack: ${basename(result.cwd)}-key-vault`,
        `  acme-managers:loadBalancerStack: ${basename(result.cwd)}-load-balancer`,
        "  acme-managers:maxCount: 5",
        "  acme-managers:minCount: 5",
        "  acme-managers:name: staging",
        '  acme-managers:protect: "true"',
        `  acme-managers:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-managers:retainOnDelete: "true"',
        "  acme-managers:tags:",
        "    env: staging",
        `  acme-managers:vnetStack: ${basename(result.cwd)}-vnet`,
        "",
      ].join("\n"),
    );
  });

  it("writes 3 managers by default, and 0 when asked for 0", async () => {
    const byDefault = await runDirectly();
    // yeoman-test's prompts replace a falsy answer with the default: give 0 as an option instead.
    const none = await helpers
      .run(ManagersGenerator, { resolved: managersPath })
      .withOptions({ ...answers, managerCount: 0 });

    byDefault.assertFileContent("acme-managers/Pulumi.staging.yaml", /^ {2}acme-managers:maxCount: 3$/m);
    byDefault.assertFileContent("acme-managers/Pulumi.staging.yaml", /^ {2}acme-managers:minCount: 3$/m);
    none.assertFileContent("acme-managers/Pulumi.staging.yaml", /^ {2}acme-managers:maxCount: 0$/m);
    none.assertFileContent("acme-managers/Pulumi.staging.yaml", /^ {2}acme-managers:minCount: 0$/m);
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-managers/notes.md": "kept" });

    result.assertFileContent("acme-managers/notes.md", "kept");
    result.assertFile("acme-managers/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "managers-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(
        GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-managers", file), "utf8")]),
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

  it("writes the base generator's versions into package.json, with nunjucks", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent("acme-managers/package.json", {
      dependencies: {
        "@pulumi/azure-native": versions.pulumi_azure_native,
        "@pulumi/pulumi": versions.pulumi,
        "@types/nunjucks": versions.types_nunjucks,
        nunjucks: versions.nunjucks,
      },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
    });
  });

  it("reads every setting of the manual in config.ts", async () => {
    const result = await runDirectly();
    const configTs = readGenerated(result, "config.ts");

    for (const setting of [...SETTINGS, "protect", "retainOnDelete"]) {
      expect(configTs).toContain(`"${setting}"`);
    }
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await runDirectly();

    for (const line of [
      'imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",',
      'imagePublisher: stackConfig.get("imagePublisher") || "Canonical",',
      'imageSku: stackConfig.get("imageSku") || "server",',
      'imageVersion: stackConfig.get("imageVersion") || "latest",',
      'maxCount: stackConfig.getNumber("maxCount") ?? 3,',
      'minCount: stackConfig.getNumber("minCount") ?? 3,',
      'name: stackConfig.get("name") || getStack(),',
      'osDiskSizeGb: stackConfig.getNumber("osDiskSizeGb") || 30,',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
      'vmScaleSetName: stackConfig.get("vmScaleSetName"),',
      'vmSize: stackConfig.get("vmSize") || "Standard_B4ms",',
      'port: stackConfig.getNumber("smtpPort") ?? 465,',
      'const swapSize = stackConfig.getNumber("swapSize") ?? 0;',
      'const swapFile = stackConfig.get("swapFile") ?? "/swapfile";',
      'stackConfig.get("cloudInitTemplate") ||\n        "./nunjucks/cloud-init.ubuntu.njx",',
    ]) {
      result.assertFileContent("acme-managers/config.ts", line);
    }
  });

  it("requires the settings the manual requires, with smtpPassword as a secret", async () => {
    const result = await runDirectly();

    for (const line of [
      'stackConfig.require("alertEmail")',
      'stackConfig.require("smtpFrom")',
      'stackConfig.require("smtpHost")',
      'stackConfig.requireSecret("smtpPassword")',
      'stackConfig.require("smtpUser")',
      'stackConfig.requireObject<UserConfig[]>("users")',
    ]) {
      result.assertFileContent("acme-managers/config.ts", line);
    }
  });

  it("defaults the users' groups to admins, and creates the groups sshusers, admins and data", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", 'groups: u.groups ?? "admins",');
    result.assertFileContent(
      "acme-managers/config.ts",
      [
        '    { name: "sshusers", ssh: true, sudo: false },',
        '    { name: "admins", ssh: true, sudo: true },',
        '    { name: "data", ssh: false, sudo: false },',
      ].join("\n"),
    );
  });

  it("reads resourceGroupName from resourceGroupStack, which has no default, and fails without either", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-managers/config.ts",
      [
        "  const resourceGroupName =",
        '    stackConfig.get("resourceGroupName") ??',
        '    (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
      ].join("\n"),
    );
    result.assertFileContent(
      "acme-managers/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("reads the other projects' outputs of the manual, from the stack references, which are required", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", 'const prefix = getProject().replace(/-managers$/, "");');

    for (const call of [
      '"vnetStack",\n    ["location", "privateNetworkSecurityGroupId", "privateSubnetIds", "sshPort"],\n    stackConfig.require("vnetStack"),',
      'getOutputs("keyVaultStack", ["id", "vaultName"], stackConfig.require("keyVaultStack"))',
      '"loadBalancerStack",\n      ["backendAddressPoolId", "internalLbBackendAddressPoolId", "internalLbPrivateIp"],\n      stackConfig.require("loadBalancerStack"),',
      'readOutputs(disk.stack!, ["mountPath"])',
    ]) {
      result.assertFileContent("acme-managers/config.ts", call);
    }
    result.assertNoFileContent("acme-managers/config.ts", "swarmLeader");
    result.assertNoFileContent("acme-managers/nunjucks/cloud-init.ubuntu.njx", "swarmLeader");
  });

  it("fails, naming enableInternalLb, when the load balancer has no internal load balancer", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", "set enableInternalLb to true");
    result.assertFileContent("acme-managers/config.ts", "then on the swarm leader if the original leader exists");
  });

  it("reads netbirdSetupKey as optional", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", 'const netbirdSetupKey = stackConfig.get("netbirdSetupKey");');
  });

  it("installs NetBird only when netbirdSetupKey is set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-managers/nunjucks/cloud-init.ubuntu.njx",
      "{% if netbirdSetupKey %}\n- path: /var/lib/netbird/default.json\n",
    );
    result.assertFileContent(
      "acme-managers/nunjucks/cloud-init.ubuntu.njx",
      /{% if netbirdSetupKey %}\n {2}- mkdir -p \/var\/lib\/netbird\n {2}- curl -fsSL https:\/\/pkgs\.netbird\.io\/install\.sh \| sh\n {2}- netbird up [^\n]*\n{% endif %}\n/,
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-managers/config.ts",
      "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
    );
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("fails on a disks entry with neither id nor stack, and skips a mount path already used", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", "either id or stack must be specified");
    result.assertFileContent("acme-managers/config.ts", 'console.warn(`disks: duplicate mount path "${disk.mountPath}" — skipping`);');
  });

  it("keeps every part of a hyphenated prefix in the host names", async () => {
    const result = await runDirectly({ folderName: "azure-test-managers", projectName: "azure-test-managers" });

    result.assertFileContent("azure-test-managers/README.md", "azure-test-manager-001");
    result.assertFileContent("azure-test-managers/README.md", "organization/azure-test-nfs/");
  });

  it("names the hosts after the prefix, and renders the template with it", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/config.ts", "hostnamePrefix: prefix,");
    result.assertFileContent(
      "acme-managers/nunjucks/cloud-init.ubuntu.njx",
      `hostnamectl set-hostname "{{ hostnamePrefix }}-manager-$(printf '%03d' $((_idx + 1)))"`,
    );
  });

  it("joins the swarm with the manager token from the key vault, through the internal load balancer", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/nunjucks/cloud-init.ubuntu.njx", "/secrets/swarm-manager-token?");
    result.assertFileContent(
      "acme-managers/nunjucks/cloud-init.ubuntu.njx",
      '    docker swarm join --token "${MANAGER_TOKEN}" {{ internalLbPrivateIp }}:2377\n',
    );
    result.assertNoFileContent("acme-managers/nunjucks/cloud-init.ubuntu.njx", "|| docker swarm join");
  });

  it("demotes a manager and leaves the swarm on termination, and prunes Down nodes every 10 minutes", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/nunjucks/swarm-leave.sh.njk", 'docker node update --role worker "$NODE_ID"');
    result.assertFileContent("acme-managers/nunjucks/swarm-node-prune.sh.njk", "xargs -r docker node rm");
    result.assertFileContent("acme-managers/nunjucks/cloud-init.ubuntu.njx", "OnCalendar=*:0/10");
  });

  it("gives swapSize in MB to cloud-init", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/nunjucks/cloud-init.ubuntu.njx", "  size: {{ swapSize }}M");
  });

  it("creates the scale set under the Pulumi name `name`, named vmScaleSetName only when it is set", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/index.ts", "const vmss = new VirtualMachineScaleSet(\n    config.name,");
    result.assertFileContent(
      "acme-managers/index.ts",
      "...(config.vmScaleSetName && { vmScaleSetName: config.vmScaleSetName }),",
    );
  });

  it("gives the virtual machines the computer name prefix manager-, a Premium SSD OS disk and the manual's network", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/index.ts", 'computerNamePrefix: "manager-",');
    result.assertFileContent("acme-managers/index.ts", 'managedDisk: { storageAccountType: "Premium_LRS" },');
    result.assertFileContent("acme-managers/index.ts", "name: `${config.name}-managers-nic`,");
    result.assertFileContent("acme-managers/index.ts", "subnet: { id: config.privateSubnetIds[0] },");
    result.assertFileContent(
      "acme-managers/index.ts",
      "{ id: config.lbBackendPoolId },\n                { id: config.internalLbBackendPoolId },",
    );
    result.assertFileContent("acme-managers/index.ts", 'upgradePolicy: { mode: "Manual" },');
    result.assertFileContent("acme-managers/index.ts", 'notBeforeTimeout: "PT5M",');
  });

  it("keeps the scale set between minCount and maxCount with an autoscale setting that has no rule", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/index.ts", "new AutoscaleSetting(`${config.name}-managers-autoscale`, {");
    result.assertFileContent(
      "acme-managers/index.ts",
      [
        "        minimum: String(config.minCount),",
        "        maximum: String(config.maxCount),",
        "        default: String(config.minCount),",
        "      },",
        "      rules: [],",
      ].join("\n"),
    );
  });

  it("gives the scale set's identity Key Vault Secrets User on the key vault", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-managers/index.ts", "new RoleAssignment(`${config.name}-managers-kv-role`, {");
    result.assertFileContent("acme-managers/index.ts", "roleDefinitions/4633458b-17de-408a-b874-0445c86b69e6");
    result.assertFileContent("acme-managers/index.ts", "scope: config.keyVaultId,");
  });

  it("applies protect and retainOnDelete to the scale set, the autoscale setting and the role assignment", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    expect(indexTs.match(/^ {4}options,$/gm)).toHaveLength(1);
    expect(indexTs.match(/{ \.\.\.options, dependsOn: \[vmss\] }/g)).toHaveLength(2);
  });

  it("returns the two stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    result.assertFileContent("acme-managers/index.ts", "vmScaleSetName: vmss.name,");
  });

  it("documents the manual's settings, the common settings and the two stack outputs in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Users and groups"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"), readme.indexOf("## Known issues"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(
      [...SETTINGS, "protect", "retainOnDelete"].sort(),
    );
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-managers/README.md", "| `name` | string | `<stack>` |");
    result.assertFileContent("acme-managers/README.md", "| `smtpPort` | number | `465` |");
    result.assertFileContent("acme-managers/README.md", "| `vnetStack` | string | None | **Required.**");
    result.assertFileContent("acme-managers/README.md", "acme-manager-001");
    result.assertFileContent("acme-managers/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
    result.assertNoFileContent("acme-managers/README.md", "swarmLeaderStack");
  });
});

describe("yo dzangolab-azure, choosing managers", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "managers" });

  it("lists it as managers, in the Docker group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "managers")).toMatchObject({
      Generator: ManagersGenerator,
      group: "Docker",
      name: "managers",
      path: "../managers/index.js",
    });
  });

  it("asks the menu and the common prompts once, then how many managers", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "managerCount",
    ]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    // Each run has its own temporary folder, whose name is in the default resource group reference.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-managers/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
