import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { buildMenuQuestion, MENU_ENTRIES } from "../generators/app/menu.js";

const swarmLeaderPath = fileURLToPath(new URL("../generators/swarm-leader/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: SwarmLeaderGenerator } = await import("../generators/swarm-leader/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-swarm-leader",
  projectName: "acme-swarm-leader",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(SwarmLeaderGenerator, { resolved: swarmLeaderPath }).withAnswers({ ...answers, ...overrides });

const NUNJUCKS_FILES = [
  "nunjucks/cloud-init.ubuntu.njx",
  "nunjucks/monitor-outbound.service.njk",
  "nunjucks/monitor-outbound.sh.njk",
  "nunjucks/msmtprc.njk",
  "nunjucks/netbird.json.njk",
  "nunjucks/sshd_config.njk",
];

const GENERATED_FILES = [
  ".gitignore",
  "config.ts",
  "index.ts",
  ...NUNJUCKS_FILES,
  "package.json",
  "Pulumi.staging.yaml",
  "Pulumi.yaml",
  "README.md",
  "tsconfig.json",
];

// The manual's settings, in its order, without the common settings protect and retainOnDelete.
const SETTINGS = [
  "alertEmail",
  "cloudInitTemplate",
  "disks",
  "dockerNetworks",
  "groups",
  "imageOffer",
  "imagePublisher",
  "imageSku",
  "imageVersion",
  "keyVaultStack",
  "loadBalancerStack",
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
  "vmName",
  "vmSize",
  "vnetStack",
];

const STACK_OUTPUTS = ["privateIp", "vmId", "vmName"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-swarm-leader", file), "utf8");

describe("yo dzangolab-azure:swarm-leader", () => {
  describe("prompts", () => {
    it("asks only the three common prompts", async () => {
      const result = await runDirectly();

      expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
    });

    it("refuses an invalid stack name, as the common prompts do", async () => {
      const questions = {};

      await helpers.run(SwarmLeaderGenerator, { resolved: swarmLeaderPath }).withAnswers(answers, {
        callback: (answer, { question }) => {
          questions[question.name] = question;

          return answer;
        },
      });

      expect(await questions.stackName.validate("bad name")).toBe("Invalid Pulumi stack name");
      expect(await questions.stackName.validate("staging")).toBe(true);
    });

    it("proposes the current folder's name and swarm-leader as the project name", async () => {
      const result = await runDirectly({ folderName: "swarm-leader", projectName: undefined });

      result.assertFileContent("swarm-leader/Pulumi.yaml", `name: ${basename(result.cwd)}-swarm-leader`);
    });
  });

  describe("generated project", () => {
    it("generates the Pulumi project and its nunjucks folder in the chosen folder, with the stack config named after the stack", async () => {
      const result = await runDirectly();

      result.assertFile(GENERATED_FILES.map((file) => `acme-swarm-leader/${file}`));
      result.assertNoFile("acme-swarm-leader/Pulumi.stack.yaml");
    });

    it("names the Pulumi project and the npm package after the project, without naming Dzango", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/Pulumi.yaml", /^name: acme-swarm-leader$/m);
      result.assertFileContent("acme-swarm-leader/Pulumi.yaml", /^description: Docker swarm leader on Azure$/m);
      result.assertJsonFileContent("acme-swarm-leader/package.json", { main: "index.ts", name: "acme-swarm-leader" });

      for (const file of GENERATED_FILES) {
        expect(readGenerated(result, file)).not.toMatch(/dzango/i);
      }
    });

    it("writes the stack config with no users and no secrets, referring to the other projects by their default names", async () => {
      const result = await runDirectly();
      const folder = basename(result.cwd);

      result.assertEqualsFileContent(
        "acme-swarm-leader/Pulumi.staging.yaml",
        [
          "config:",
          "  acme-swarm-leader:disks:",
          `    - stack: ${folder}-nfs`,
          "      mountPath: /mnt/nfs",
          "      type: nfs",
          `  acme-swarm-leader:keyVaultStack: ${folder}-key-vault`,
          `  acme-swarm-leader:loadBalancerStack: ${folder}-load-balancer`,
          "  acme-swarm-leader:name: staging",
          '  acme-swarm-leader:protect: "false"',
          `  acme-swarm-leader:resourceGroupStack: ${folder}-resource-group`,
          '  acme-swarm-leader:retainOnDelete: "false"',
          "  acme-swarm-leader:tags:",
          "    env: staging",
          `  acme-swarm-leader:vnetStack: ${folder}-vnet`,
          "",
        ].join("\n"),
      );
    });

    it("generates into a folder that already exists, and keeps the files already there", async () => {
      const result = await runDirectly().withFiles({ "acme-swarm-leader/notes.md": "kept" });

      result.assertFileContent("acme-swarm-leader/notes.md", "kept");
      result.assertFile("acme-swarm-leader/index.ts");
    });

    it("writes the same content when run again with the same answers", async () => {
      const folder = mkdtempSync(join(tmpdir(), "swarm-leader-rerun-"));
      const contentsByFile = () =>
        Object.fromEntries(
          GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-swarm-leader", file), "utf8")]),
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

    it("writes the base generator's versions into package.json, with nunjucks, @pulumi/command and @pulumi/random", async () => {
      const result = await runDirectly();
      const { versions } = result.generator.options;

      result.assertJsonFileContent("acme-swarm-leader/package.json", {
        dependencies: {
          "@pulumi/azure-native": versions.pulumi_azure_native,
          "@pulumi/command": versions.pulumi_command,
          "@pulumi/pulumi": versions.pulumi,
          "@pulumi/random": versions.pulumi_random,
          "@types/nunjucks": versions.types_nunjucks,
          nunjucks: versions.nunjucks,
        },
        devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
      });
    });

    it("copies the nunjucks templates without running them through the generator's templating", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/nunjucks/sshd_config.njk", "Port {{ sshPort }}");
      result.assertFileContent(
        "acme-swarm-leader/nunjucks/cloud-init.ubuntu.njx",
        '{% filter indent(4, true) %}{% include "nunjucks/sshd_config.njk" %}{% endfilter %}',
      );
    });
  });

  describe("settings", () => {
    it("reads every setting of the manual, and the common settings, in config.ts", async () => {
      const result = await runDirectly();
      const configTs = readGenerated(result, "config.ts");

      for (const setting of [...SETTINGS, "protect", "retainOnDelete"]) {
        expect(configTs).toContain(`("${setting}")`);
      }
    });

    it("applies the manual's defaults", async () => {
      const result = await runDirectly();

      for (const line of [
        'const cloudInitTemplate = stackConfig.get("cloudInitTemplate") || "./nunjucks/cloud-init.ubuntu.njx";',
        'const dockerNetworks = stackConfig.getObject<string[]>("dockerNetworks") ?? ["public", "private"];',
        '{ name: "sshusers", ssh: true, sudo: false },',
        '{ name: "admins", ssh: true, sudo: true },',
        '{ name: "data", ssh: false, sudo: false },',
        'imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",',
        'imagePublisher: stackConfig.get("imagePublisher") || "Canonical",',
        'imageSku: stackConfig.get("imageSku") || "server",',
        'imageVersion: stackConfig.get("imageVersion") || "latest",',
        'name: stackConfig.get("name") || stack,',
        'managementHost: "api.netbird.io:443",',
        'osDiskSizeGb: stackConfig.getNumber("osDiskSizeGb") ?? 30,',
        'const packages = stackConfig.getObject<string[]>("packages") ?? [];',
        'port: stackConfig.getNumber("smtpPort") ?? 465,',
        'const sshPort = stackConfig.getNumber("sshPort") ?? vnetSshPort;',
        'const swapFile = stackConfig.get("swapFile") ?? "/swapfile";',
        'const swapSize = stackConfig.getNumber("swapSize") ?? 0;',
        'groups: user.groups ?? "admins",',
        'vmName: stackConfig.get("vmName"),',
        'vmSize: stackConfig.get("vmSize") || "Standard_D4as_v6",',
        'protect: stackConfig.getBoolean("protect"),',
        'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      ]) {
        result.assertFileContent("acme-swarm-leader/config.ts", line);
      }
    });

    it("requires the settings the manual marks as required", async () => {
      const result = await runDirectly();

      for (const line of [
        'stackConfig.require("alertEmail")',
        'stackConfig.require("smtpFrom")',
        'stackConfig.require("smtpHost")',
        'stackConfig.require("smtpUser")',
        'stackConfig.requireSecret("smtpPassword")',
        'stackConfig.requireObject<UserConfig[]>("users")',
      ]) {
        result.assertFileContent("acme-swarm-leader/config.ts", line);
      }
    });

    it("reads netbirdSetupKey as optional", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/config.ts", 'stackConfig.getSecret("netbirdSetupKey")');
    });

    it("installs NetBird only when netbirdSetupKey is set", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/nunjucks/cloud-init.ubuntu.njx",
        "{% if netbirdSetupKey %}\n- path: /var/lib/netbird/default.json\n",
      );
      result.assertFileContent(
        "acme-swarm-leader/nunjucks/cloud-init.ubuntu.njx",
        /{% if netbirdSetupKey %}\n {2}- mkdir -p \/var\/lib\/netbird\n {2}- curl -fsSL https:\/\/pkgs\.netbird\.io\/install\.sh \| sh\n {2}- netbird up [^\n]*\n{% endif %}\n/,
      );
    });

    it("reads resourceGroupName from resourceGroupStack, which has no default, unless it is set, and fails without either", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        [
          '    stackConfig.get("resourceGroupName") ??',
          '    (await getOutputs<[string]>(stackConfig.get("resourceGroupStack"), ["resourceGroupName"]))?.[0];',
        ].join("\n"),
      );
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
      );
    });

    it("refers to the vnet, key vault and load balancer stacks by default as <organization>/<prefix>-<project>/<stack>, with the manual's default outputs", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        "const defaultReference = (project: string) => `${getOrganization()}/${prefix}-${project}/${stack}`;",
      );
      result.assertFileContent("acme-swarm-leader/config.ts", 'const prefix = getProject().split("-")[0];');
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        [
          '  >(stackConfig.get("vnetStack") ?? defaultReference("vnet"), [',
          '    "location",',
          '    "privateNetworkSecurityGroupId",',
          '    "privateSubnetIds",',
          '    "sshPort",',
          "  ]);",
        ].join("\n"),
      );
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        ['    stackConfig.get("keyVaultStack") ?? defaultReference("key-vault"),', '    ["id", "vaultName"],'].join("\n"),
      );
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        [
          '    stackConfig.get("loadBalancerStack") ?? defaultReference("load-balancer"),',
          '    ["backendAddressPoolId", "internalLbBackendAddressPoolId"],',
          "    1,",
        ].join("\n"),
      );
      result.assertFileContent("acme-swarm-leader/config.ts", "privateSubnetId: privateSubnetIds[0],");
    });

    it("reads the outputs of a disks entry's stack: disks for a managed disk, mountPath for an NFS share", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        'source: disk.id ?? (await requireOutputs<[string]>(disk.stack!, ["mountPath"]))[0],',
      );
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        'const [stackDisks] = await requireOutputs<[{ id: string }[]]>(reference, ["disks"]);',
      );
      result.assertFileContent("acme-swarm-leader/config.ts", "const id = disk.id ?? (await getDiskId(disk.stack!, disk.index ?? 0));");
      result.assertFileContent("acme-swarm-leader/config.ts", 'const type = disk.type ?? "ext4";');
      result.assertFileContent("acme-swarm-leader/config.ts", 'const DISK_TYPES = ["ext4", "xfs", "nfs"];');
    });

    it("fails on a disks entry with neither id nor stack, before anything else is checked", async () => {
      const result = await runDirectly();
      const configTs = readGenerated(result, "config.ts");
      const loop = configTs.slice(configTs.indexOf("for (const disk of"));

      expect(loop).toContain(
        [
          "    if (!disk.id && !disk.stack) {",
          '      throw new Error(`disks entry for "${disk.mountPath}": either id or stack must be specified`);',
          "    }",
        ].join("\n"),
      );
      expect(loop.indexOf("!disk.id && !disk.stack")).toBeLessThan(loop.indexOf("mountPaths.has"));
    });

    it("skips, with a warning, a disks entry whose mountPath an earlier entry already uses", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        [
          "    if (mountPaths.has(disk.mountPath)) {",
          '      log.warn(`disks: duplicate mount path "${disk.mountPath}" — skipping`);',
          "      continue;",
          "    }",
          "",
          "    mountPaths.add(disk.mountPath);",
        ].join("\n"),
      );
    });

    it("reads each user's SSH keys from <name>.pub, <name>@….pub and <name>-….pub in the ssh-keys folder", async () => {
      const result = await runDirectly();

      // Next to the project's folder, as for the managers and workers: one folder shared by the swarm.
      result.assertFileContent("acme-swarm-leader/config.ts", 'const sshKeysDir = path.resolve(__dirname, "../ssh-keys");');
      result.assertFileContent("acme-swarm-leader/config.ts", "throw new Error(`Put the public SSH keys of the users in ${sshKeysDir}`);");
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        "(file === `${username}.pub` || file.startsWith(`${username}@`) || file.startsWith(`${username}-`)),",
      );
    });

    it("refuses a stack reference that is not [<organization>/]<project>[/<stack>], and reads an output whether it is a secret or not", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
      );
      result.assertFileContent("acme-swarm-leader/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
    });
  });

  describe("resources and outputs", () => {
    it("names the network interface, the role assignment and the unmount command after name, and the virtual machine name", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/index.ts", "`${config.name}-swarm-leader-nic`,");
      result.assertFileContent("acme-swarm-leader/index.ts", "const vm = new VirtualMachine(\n    config.name,");
      result.assertFileContent("acme-swarm-leader/index.ts", "new RoleAssignment(`${config.name}-swarm-leader-kv-role`, {");
      result.assertFileContent("acme-swarm-leader/index.ts", "`${config.name}-unmount-disks`,");
    });

    it("names the virtual machine vmName, or name plus a random suffix, and uses that name as its computer name", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/index.ts",
        [
          "  const vmName =",
          "    config.vmName ??",
          "    new RandomString(",
          "      `${config.name}-vm-name-suffix`,",
          "      { length: 8, special: false, upper: false },",
          "      options,",
          "    ).result.apply((suffix) => `${config.name}${suffix}`);",
        ].join("\n"),
      );
      result.assertFileContent("acme-swarm-leader/index.ts", "      vmName,\n");
      result.assertFileContent("acme-swarm-leader/index.ts", "computerName: vmName,");
    });

    it("puts the network interface in the backend pools of the load balancer, and gives the virtual machine Key Vault Secrets Officer", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-swarm-leader/index.ts",
        "loadBalancerBackendAddressPools: config.loadBalancerBackendAddressPoolIds.map((id) => ({ id })),",
      );
      result.assertFileContent(
        "acme-swarm-leader/config.ts",
        "loadBalancerBackendAddressPoolIds: loadBalancerBackendAddressPoolIds.filter((id): id is string => !!id),",
      );
      result.assertFileContent(
        "acme-swarm-leader/index.ts",
        'const KEY_VAULT_SECRETS_OFFICER_ROLE_ID = "b86a8fe4-44ce-4948-aee5-eccb2c155cd7";',
      );
      result.assertFileContent("acme-swarm-leader/index.ts", "scope: config.keyVaultId,");
    });

    it("unmounts the disks before deleting the virtual machine only when there are managed disks", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/index.ts", "if (config.disks.length > 0) {");
      result.assertFileContent(
        "acme-swarm-leader/index.ts",
        "delete: interpolate`az vm run-command invoke --resource-group ${config.resourceGroupName} --name ${vm.name} --command-id RunShellScript --scripts \"${unmountScript}\"`,",
      );
    });

    it("ignores changes to the cloud-init data of an existing virtual machine", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-swarm-leader/index.ts", '{ ...options, ignoreChanges: ["osProfile.customData"] },');
    });

    it("applies protect and retainOnDelete to every resource", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      // The random suffix and the network interface, then the virtual machine, the role assignment and the unmount command.
      expect(indexTs.match(/^ {4,6}options,$/gm)).toHaveLength(2);
      expect(indexTs.match(/\{ \.\.\.options, /g)).toHaveLength(3);
    });

    it("returns the three stack outputs of the manual", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");
      const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

      expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
      result.assertFileContent("acme-swarm-leader/index.ts", "vmName: vm.name,");
    });
  });

  describe("README", () => {
    it("documents the manual's settings, the common settings and the three stack outputs", async () => {
      const result = await runDirectly();
      const readme = readGenerated(result, "README.md");
      const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Disks and NFS shares"));
      const outputsTable = readme.slice(readme.indexOf("## Stack outputs"), readme.indexOf("## Permissions"));

      expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(
        [...SETTINGS, "protect", "retainOnDelete"].sort(),
      );
      expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

      result.assertFileContent("acme-swarm-leader/README.md", "| `smtpPort` | number | `465` |");
      result.assertFileContent("acme-swarm-leader/README.md", "| `swapSize` | number | `0` | Size of the swap file, in bytes.");
      result.assertFileContent("acme-swarm-leader/README.md", "| `name` | string | `<stack>` |");
      result.assertFileContent("acme-swarm-leader/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
      result.assertNoFileContent("acme-swarm-leader/README.md", "swarmLeaderStack");
    });

    it("tells the dev which settings to add, and which projects the stack config refers to", async () => {
      const result = await runDirectly();
      const folder = basename(result.cwd);

      result.assertFileContent("acme-swarm-leader/README.md", "pulumi config set --secret netbirdSetupKey <setup key>");
      result.assertFileContent("acme-swarm-leader/README.md", "pulumi config set --secret smtpPassword <password>");
      result.assertFileContent("acme-swarm-leader/README.md", `refers to the project \`${folder}-resource-group\``);
      result.assertFileContent("acme-swarm-leader/README.md", `the NFS share of the project \`${folder}-nfs\``);
    });
  });
});

describe("yo dzangolab-azure, choosing swarm-leader", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "swarm-leader" });

  it("lists it as swarm-leader, in the Docker group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "swarm-leader")).toMatchObject({
      Generator: SwarmLeaderGenerator,
      group: "Docker",
      name: "swarm-leader",
      path: "../swarm-leader/index.js",
    });

    const choices = buildMenuQuestion(MENU_ENTRIES).choices;
    const dockerSeparator = choices.findIndex((choice) => choice.separator === "── Docker ──");

    // The Docker group's order is swarm, then the leader, as in the "Choosing a generator" spec.
    expect(choices[dockerSeparator + 1]).toEqual({ name: "swarm", value: "swarm" });
    expect(choices[dockerSeparator + 2]).toEqual({ name: "swarm-leader", value: "swarm-leader" });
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

    // Each run has its own temporary folder, whose name is in the default references.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-swarm-leader/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
