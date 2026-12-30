import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const workersPath = fileURLToPath(new URL("../generators/workers/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));
const nunjucksTemplates = fileURLToPath(new URL("../generators/workers/templates/workers/nunjucks", import.meta.url));

const {
  default: WorkersGenerator,
  validateDefaultCount,
  validateMaxCount,
  validateMinCount,
} = await import("../generators/workers/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-workers",
  projectName: "acme-workers",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(WorkersGenerator, { resolved: workersPath }).withAnswers({ ...answers, ...overrides });

const captureQuestions = async (overrides = {}) => {
  const questions = {};

  await helpers.run(WorkersGenerator, { resolved: workersPath }).withAnswers({ ...answers, ...overrides }, {
    callback: (answer, { question }) => {
      questions[question.name] = question;

      return answer;
    },
  });

  return questions;
};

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
  "defaultCount",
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

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-workers", file), "utf8");

describe("yo dzangolab-azure:workers", () => {
  it("asks the three common prompts, then the minimum, maximum and default numbers of workers", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "stackName",
      "backendName",
      "minCount",
      "maxCount",
      "defaultCount",
    ]);
  });

  it("asks the numbers of workers as numbers, with the manual's messages and defaults 3, 8 and the minimum", async () => {
    const questions = await captureQuestions({ minCount: 2 });

    expect(questions.minCount).toMatchObject({ default: 3, message: "Minimum number of workers", type: "number" });
    expect(questions.maxCount).toMatchObject({ default: 8, message: "Maximum number of workers", type: "number" });
    expect(questions.defaultCount).toMatchObject({ default: 2, message: "Default number of workers", type: "number" });
  });

  it("refuses a maximum below the minimum, and a default outside the two, as answered", async () => {
    const questions = await captureQuestions({ maxCount: 6, minCount: 2 });

    expect(await questions.maxCount.validate(2)).toBe(true);
    expect(await questions.maxCount.validate(1)).not.toBe(true);
    expect(await questions.defaultCount.validate(2)).toBe(true);
    expect(await questions.defaultCount.validate(6)).toBe(true);
    expect(await questions.defaultCount.validate(1)).not.toBe(true);
    expect(await questions.defaultCount.validate(7)).not.toBe(true);
  });

  it("accepts whole numbers of 0 or more, so that all three can be 0", () => {
    expect(validateMinCount(0)).toBe(true);
    expect(validateMinCount(3)).toBe(true);
    expect(validateMinCount(-1)).not.toBe(true);
    expect(validateMinCount(2.5)).not.toBe(true);
    expect(validateMinCount(Number.NaN)).not.toBe(true);
    expect(validateMinCount(undefined)).not.toBe(true);
    expect(validateMaxCount(0, 0)).toBe(true);
    expect(validateMaxCount(8.5, 3)).not.toBe(true);
    expect(validateDefaultCount(0, 0, 0)).toBe(true);
    expect(validateDefaultCount(3.5, 3, 8)).not.toBe(true);
  });

  it("does not ask the numbers given as options, and writes them", async () => {
    const result = await helpers
      .run(WorkersGenerator, { resolved: workersPath })
      .withOptions({ ...answers, backendName: "staging", defaultCount: "4", maxCount: "6", minCount: "2" });

    expect(result.askedQuestions).toEqual([]);
    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:minCount: 2$/m);
    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:maxCount: 6$/m);
    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:defaultCount: 4$/m);
  });

  it("fails on numbers, given as options, that are not whole numbers or out of bounds", async () => {
    await expect(
      helpers.run(WorkersGenerator, { resolved: workersPath }).withOptions({ ...answers, minCount: "three" }),
    ).rejects.toThrow("Minimum number of workers?");
    await expect(
      helpers.run(WorkersGenerator, { resolved: workersPath }).withOptions({ ...answers, maxCount: "2", minCount: "3" }),
    ).rejects.toThrow("Maximum number of workers?");
    await expect(
      helpers
        .run(WorkersGenerator, { resolved: workersPath })
        .withOptions({ ...answers, defaultCount: "9", maxCount: "8", minCount: "3" }),
    ).rejects.toThrow("Default number of workers?");
  });

  it("generates the Pulumi project and its nunjucks folder in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-workers/${file}`));
    result.assertNoFile("acme-workers/Pulumi.stack.yaml");
  });

  it("copies every nunjucks template the cloud-init template includes", () => {
    const cloudInit = readFileSync(join(nunjucksTemplates, "cloud-init.ubuntu.njx"), "utf8");
    const included = [...cloudInit.matchAll(/{% include "nunjucks\/([^"]+)" %}/g)].map(([, file]) => file);

    expect(readdirSync(nunjucksTemplates).sort()).toEqual(NUNJUCKS_FILES);
    expect(NUNJUCKS_FILES).toEqual(expect.arrayContaining(included));
  });

  it("names the Pulumi project and the npm package after the project, without naming Dzango or production", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/Pulumi.yaml", /^name: acme-workers$/m);
    result.assertFileContent("acme-workers/Pulumi.yaml", /^description: Docker swarm worker nodes on Azure$/m);
    result.assertJsonFileContent("acme-workers/package.json", { main: "index.ts", name: "acme-workers" });

    for (const file of GENERATED_FILES) {
      expect(readGenerated(result, file)).not.toMatch(/dzango|prod-/i);
    }
  });

  it("proposes the current folder's name and workers as the project name", async () => {
    const result = await runDirectly({ folderName: "workers", projectName: undefined });

    result.assertFileContent("workers/Pulumi.yaml", `name: ${basename(result.cwd)}-workers`);
  });

  it("writes the stack config, unprotected, with the three numbers, naming no users, email addresses or SMTP relay", async () => {
    const result = await runDirectly({ defaultCount: 4, maxCount: 6, minCount: 2 });

    result.assertEqualsFileContent(
      "acme-workers/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-workers:defaultCount: 4",
        `  acme-workers:keyVaultStack: ${basename(result.cwd)}-key-vault`,
        `  acme-workers:loadBalancerStack: ${basename(result.cwd)}-load-balancer`,
        "  acme-workers:maxCount: 6",
        "  acme-workers:minCount: 2",
        "  acme-workers:name: staging",
        '  acme-workers:protect: "false"',
        `  acme-workers:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-workers:retainOnDelete: "false"',
        "  acme-workers:tags:",
        "    env: staging",
        `  acme-workers:vnetStack: ${basename(result.cwd)}-vnet`,
        "",
      ].join("\n"),
    );
  });

  it("writes 3, 8 and 3 workers by default", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:minCount: 3$/m);
    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:maxCount: 8$/m);
    result.assertFileContent("acme-workers/Pulumi.staging.yaml", /^ {2}acme-workers:defaultCount: 3$/m);
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-workers/notes.md": "kept" });

    result.assertFileContent("acme-workers/notes.md", "kept");
    result.assertFile("acme-workers/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "workers-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(
        GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-workers", file), "utf8")]),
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

    result.assertJsonFileContent("acme-workers/package.json", {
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
      'const minCount = stackConfig.getNumber("minCount") ?? 3;',
      'const maxCount = stackConfig.getNumber("maxCount") ?? 8;',
      'const defaultCount = stackConfig.getNumber("defaultCount") ?? minCount;',
      'imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",',
      'imagePublisher: stackConfig.get("imagePublisher") || "Canonical",',
      'imageSku: stackConfig.get("imageSku") || "server",',
      'imageVersion: stackConfig.get("imageVersion") || "latest",',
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
      result.assertFileContent("acme-workers/config.ts", line);
    }
  });

  it("fails when defaultCount does not lie between minCount and maxCount", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-workers/config.ts",
      "if (minCount > maxCount || defaultCount < minCount || defaultCount > maxCount) {",
    );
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
      result.assertFileContent("acme-workers/config.ts", line);
    }
  });

  it("defaults the users' groups to admins, and creates the groups sshusers, admins and data", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", 'groups: u.groups ?? "admins",');
    result.assertFileContent(
      "acme-workers/config.ts",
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
      "acme-workers/config.ts",
      [
        "  const resourceGroupName =",
        '    stackConfig.get("resourceGroupName") ??',
        '    (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
      ].join("\n"),
    );
    result.assertFileContent(
      "acme-workers/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("reads the other projects' outputs of the manual, from the default projects named after the prefix", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", 'const prefix = getProject().split("-")[0];');

    for (const call of [
      '"vnetStack",\n    ["location", "privateNetworkSecurityGroupId", "privateSubnetIds", "sshPort"],\n    `${prefix}-vnet`,',
      'getOutputs("keyVaultStack", ["id", "vaultName"], `${prefix}-key-vault`)',
      '"loadBalancerStack",\n      ["backendAddressPoolId", "internalLbBackendAddressPoolId", "internalLbPrivateIp"],\n      `${prefix}-load-balancer`,',
      'readOutputs(disk.stack!, ["mountPath"])',
      'readOutputs<{ id: string; name: string }[]>(disk.stack!, ["disks"])',
    ]) {
      result.assertFileContent("acme-workers/config.ts", call);
    }
    result.assertNoFileContent("acme-workers/config.ts", "swarmLeader");
    result.assertNoFileContent("acme-workers/nunjucks/cloud-init.ubuntu.njx", "swarmLeader");
  });

  it("fails, naming enableInternalLb, when the load balancer has no internal load balancer", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", "set enableInternalLb to true");
  });

  it("reads netbirdSetupKey as optional", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", 'const netbirdSetupKey = stackConfig.get("netbirdSetupKey");');
  });

  it("installs NetBird only when netbirdSetupKey is set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-workers/nunjucks/cloud-init.ubuntu.njx",
      "{% if netbirdSetupKey %}\n- path: /var/lib/netbird/default.json\n",
    );
    result.assertFileContent(
      "acme-workers/nunjucks/cloud-init.ubuntu.njx",
      /{% if netbirdSetupKey %}\n {2}- mkdir -p \/var\/lib\/netbird\n {2}- curl -fsSL https:\/\/pkgs\.netbird\.io\/install\.sh \| sh\n {2}- netbird up [^\n]*\n{% endif %}\n/,
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-workers/config.ts",
      "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
    );
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("fails on a disks entry with neither id nor stack, and skips a mount path already used", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", "either id or stack must be specified");
    result.assertFileContent("acme-workers/config.ts", 'console.warn(`disks: duplicate mount path "${disk.mountPath}" — skipping`);');
  });

  it("names the hosts <prefix>-worker-<n>, and renders the template with the prefix", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", "hostnamePrefix: prefix,");
    result.assertFileContent(
      "acme-workers/nunjucks/cloud-init.ubuntu.njx",
      `hostnamectl set-hostname "{{ hostnamePrefix }}-worker-$(printf '%03d' $((_idx + 1)))"`,
    );
  });

  it("joins the swarm with the worker token from the key vault, through the internal load balancer", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/nunjucks/cloud-init.ubuntu.njx", "/secrets/swarm-worker-token?");
    result.assertFileContent(
      "acme-workers/nunjucks/cloud-init.ubuntu.njx",
      '    docker swarm join --token "${WORKER_TOKEN}" {{ internalLbPrivateIp }}:2377\n',
    );
    result.assertNoFileContent("acme-workers/nunjucks/cloud-init.ubuntu.njx", "|| docker swarm join");
  });

  it("leaves the swarm when Azure is about to delete the virtual machine", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/nunjucks/swarm-leave.sh.njk", "docker swarm leave --force");
  });

  it("gives swapSize in bytes to cloud-init, and the SMTP relay TLS from the start", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/nunjucks/cloud-init.ubuntu.njx", /^ {2}size: {{ swapSize }}$/m);
    result.assertFileContent("acme-workers/nunjucks/msmtprc.njk", /^tls_starttls +off$/m);
  });

  it("creates the scale set under the Pulumi name `name`, named vmScaleSetName only when it is set", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/index.ts", "const vmss = new VirtualMachineScaleSet(\n    config.name,");
    result.assertFileContent(
      "acme-workers/index.ts",
      "...(config.vmScaleSetName && { vmScaleSetName: config.vmScaleSetName }),",
    );
  });

  it("starts the scale set with defaultCount workers", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/index.ts", "capacity: config.defaultCount,");
  });

  it("gives the virtual machines the computer name prefix <prefix>-worker-, a Premium SSD OS disk and the manual's network", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/config.ts", "computerNamePrefix: `${prefix}-worker-`,");
    result.assertFileContent("acme-workers/index.ts", "computerNamePrefix: config.computerNamePrefix,");
    result.assertFileContent("acme-workers/index.ts", 'managedDisk: { storageAccountType: "Premium_LRS" },');
    result.assertFileContent("acme-workers/index.ts", "name: `${config.name}-workers-nic`,");
    result.assertFileContent("acme-workers/index.ts", "subnet: { id: config.privateSubnetIds[0] },");
    result.assertFileContent(
      "acme-workers/index.ts",
      "{ id: config.lbBackendPoolId },\n                { id: config.internalLbBackendPoolId },",
    );
    result.assertFileContent("acme-workers/index.ts", 'upgradePolicy: { mode: "Manual" },');
    result.assertFileContent("acme-workers/index.ts", 'notBeforeTimeout: "PT5M",');
  });

  it("keeps the scale set between minCount and maxCount, defaultCount by default, with an autoscale setting that has no rule", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/index.ts", "new AutoscaleSetting(`${config.name}-workers-autoscale`, {");
    result.assertFileContent(
      "acme-workers/index.ts",
      [
        "        minimum: String(config.minCount),",
        "        maximum: String(config.maxCount),",
        "        default: String(config.defaultCount),",
        "      },",
        "      rules: [],",
      ].join("\n"),
    );
  });

  it("gives the scale set's identity Key Vault Secrets Officer on the key vault", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-workers/index.ts", "new RoleAssignment(`${config.name}-workers-kv-role`, {");
    result.assertFileContent("acme-workers/index.ts", "roleDefinitions/b86a8fe4-44ce-4948-aee5-eccb2c155cd7");
    result.assertFileContent("acme-workers/index.ts", "scope: config.keyVaultId,");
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
    result.assertFileContent("acme-workers/index.ts", "vmScaleSetName: vmss.name,");
  });

  it("documents the manual's settings, the common settings and the two stack outputs in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Disks"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"), readme.indexOf("## Known issues"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(
      [...SETTINGS, "protect", "retainOnDelete"].sort(),
    );
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-workers/README.md", "| `defaultCount` | number | `minCount` |");
    result.assertFileContent("acme-workers/README.md", "| `maxCount` | number | `8` |");
    result.assertFileContent("acme-workers/README.md", "| `name` | string | `<stack>` |");
    result.assertFileContent("acme-workers/README.md", "| `smtpPort` | number | `465` |");
    result.assertFileContent("acme-workers/README.md", "| `swapSize` | number | `0` | Size of the swap file, in bytes.");
    result.assertFileContent("acme-workers/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
    result.assertFileContent("acme-workers/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
    result.assertNoFileContent("acme-workers/README.md", "swarmLeaderStack");
  });
});

describe("yo dzangolab-azure, choosing workers", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "workers" });

  it("lists it as workers, in the Docker group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "workers")).toMatchObject({
      Generator: WorkersGenerator,
      group: "Docker",
      name: "workers",
      path: "../workers/index.js",
    });
  });

  it("asks the menu and the common prompts once, then the three numbers of workers", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "backendName",
      "minCount",
      "maxCount",
      "defaultCount",
    ]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    // Each run has its own temporary folder, whose name is in the default resource group reference.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-workers/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
