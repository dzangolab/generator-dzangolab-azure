import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { buildMenuQuestion, MENU_ENTRIES } from "../generators/app/menu.js";

const bastionPath = fileURLToPath(new URL("../generators/bastion/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: BastionGenerator } = await import("../generators/bastion/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-bastion",
  projectName: "acme-bastion",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(BastionGenerator, { resolved: bastionPath }).withAnswers({ ...answers, ...overrides });

const NUNJUCKS_FILES = [
  "nunjucks/cloud-init.ubuntu.njx",
  "nunjucks/monitor-outbound.service.njk",
  "nunjucks/monitor-outbound.sh.njk",
  "nunjucks/msmtprc.njk",
  "nunjucks/sshd_config.njk",
  "nunjucks/vm-uptime-alert.service.njk",
  "nunjucks/vm-uptime-alert.sh.njk",
  "nunjucks/vm-uptime-alert.timer.njk",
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
  "groups",
  "imageOffer",
  "imagePublisher",
  "imageSku",
  "imageVersion",
  "name",
  "resourceGroupName",
  "resourceGroupStack",
  "smtpFrom",
  "smtpHost",
  "smtpPassword",
  "smtpPort",
  "smtpUser",
  "sshPort",
  "tags",
  "users",
  "vmName",
  "vmSize",
  "vnetStack",
];

const STACK_OUTPUTS = ["privateIp", "publicIp", "vmId", "vmName"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-bastion", file), "utf8");

describe("yo dzangolab-azure:bastion", () => {
  describe("prompts", () => {
    it("asks only the three common prompts", async () => {
      const result = await runDirectly();

      expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
    });

    it("proposes the current folder's name and bastion as the project name", async () => {
      const result = await runDirectly({ folderName: "bastion", projectName: undefined });

      result.assertFileContent("bastion/Pulumi.yaml", `name: ${basename(result.cwd)}-bastion`);
    });
  });

  describe("generated project", () => {
    it("generates the Pulumi project and its nunjucks folder in the chosen folder, with the stack config named after the stack", async () => {
      const result = await runDirectly();

      result.assertFile(GENERATED_FILES.map((file) => `acme-bastion/${file}`));
      result.assertNoFile("acme-bastion/Pulumi.stack.yaml");
    });

    it("names the Pulumi project and the npm package after the project, without naming Dzango", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/Pulumi.yaml", /^name: acme-bastion$/m);
      result.assertFileContent("acme-bastion/Pulumi.yaml", /^description: Bastion on Azure$/m);
      result.assertJsonFileContent("acme-bastion/package.json", { main: "index.ts", name: "acme-bastion" });

      for (const file of GENERATED_FILES) {
        expect(readGenerated(result, file)).not.toMatch(/dzango/i);
      }
    });

    it("writes the stack config with no users and no secrets, referring to the resource group and vnet projects by their default names", async () => {
      const result = await runDirectly();
      const folder = basename(result.cwd);

      result.assertEqualsFileContent(
        "acme-bastion/Pulumi.staging.yaml",
        [
          "config:",
          "  acme-bastion:name: staging",
          '  acme-bastion:protect: "false"',
          `  acme-bastion:resourceGroupStack: ${folder}-resource-group`,
          '  acme-bastion:retainOnDelete: "false"',
          "  acme-bastion:tags:",
          "    env: staging",
          `  acme-bastion:vnetStack: ${folder}-vnet`,
          "",
        ].join("\n"),
      );
    });

    it("writes the same content when run again with the same answers", async () => {
      const folder = mkdtempSync(join(tmpdir(), "bastion-rerun-"));
      const contentsByFile = () =>
        Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-bastion", file), "utf8")]));

      try {
        await runDirectly().cd(folder);
        const firstContents = contentsByFile();

        await runDirectly().cd(folder);

        expect(contentsByFile()).toEqual(firstContents);
      } finally {
        rmSync(folder, { force: true, recursive: true });
      }
    });

    it("writes the base generator's versions into package.json, with nunjucks and @pulumi/command, and no @pulumi/random", async () => {
      const result = await runDirectly();
      const { versions } = result.generator.options;

      result.assertJsonFileContent("acme-bastion/package.json", {
        dependencies: {
          "@pulumi/azure-native": versions.pulumi_azure_native,
          "@pulumi/command": versions.pulumi_command,
          "@pulumi/pulumi": versions.pulumi,
          "@types/nunjucks": versions.types_nunjucks,
          nunjucks: versions.nunjucks,
        },
        devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
      });
      result.assertNoFileContent("acme-bastion/package.json", "@pulumi/random");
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
        '{ name: "sshusers", ssh: true, sudo: false },',
        '{ name: "admins", ssh: true, sudo: true },',
        'imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",',
        'imagePublisher: stackConfig.get("imagePublisher") || "Canonical",',
        'imageSku: stackConfig.get("imageSku") || "server",',
        'imageVersion: stackConfig.get("imageVersion") || "latest",',
        'name: stackConfig.get("name") || stack,',
        'port: stackConfig.getNumber("smtpPort") ?? 465,',
        'const sshPort = stackConfig.getNumber("sshPort") ?? vnetSshPort;',
        'groups: user.groups ?? "admins",',
        'vmName: stackConfig.get("vmName"),',
        'vmSize: stackConfig.get("vmSize") || "Standard_F1als_v7",',
        'protect: stackConfig.getBoolean("protect"),',
        'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      ]) {
        result.assertFileContent("acme-bastion/config.ts", line);
      }
    });

    it("has only the two default groups of the manual, without data", async () => {
      const result = await runDirectly();

      result.assertNoFileContent("acme-bastion/config.ts", '"data"');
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
        result.assertFileContent("acme-bastion/config.ts", line);
      }
    });

    it("reads resourceGroupName from resourceGroupStack, which has no default, unless it is set, and fails without either", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-bastion/config.ts",
        [
          '    stackConfig.get("resourceGroupName") ??',
          '    (await getOutputs<[string]>(stackConfig.get("resourceGroupStack"), ["resourceGroupName"]))?.[0];',
        ].join("\n"),
      );
      result.assertFileContent(
        "acme-bastion/config.ts",
        '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
      );
    });

    it("refers to the vnet stack by default as <organization>/<prefix>-vnet/<stack>, with the manual's default outputs in its order", async () => {
      const result = await runDirectly();

      result.assertFileContent(
        "acme-bastion/config.ts",
        "const defaultReference = (project: string) => `${getOrganization()}/${prefix}-${project}/${stack}`;",
      );
      result.assertFileContent(
        "acme-bastion/config.ts",
        [
          '  >(stackConfig.get("vnetStack") ?? defaultReference("vnet"), [',
          '    "location",',
          '    "publicSubnetIds",',
          '    "publicNetworkSecurityGroupId",',
          '    "sshPort",',
          "  ]);",
        ].join("\n"),
      );
      result.assertFileContent("acme-bastion/config.ts", "publicSubnetId: publicSubnetIds[0],");
    });

    it("reads each user's SSH keys from <name>.pub, <name>@….pub and <name>-….pub in the ssh-keys folder", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/config.ts", 'const sshKeysDir = path.resolve(__dirname, "../ssh-keys");');
      result.assertFileContent(
        "acme-bastion/config.ts",
        "(file === `${username}.pub` || file.startsWith(`${username}@`) || file.startsWith(`${username}-`)),",
      );
    });
  });

  describe("resources and outputs", () => {
    it("names the public IP address, the network interface and the known-hosts command after name, in Azure too", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/index.ts", "publicIpAddressName: `${config.name}-bastion-ip`,");
      result.assertFileContent("acme-bastion/index.ts", "networkInterfaceName: `${config.name}-bastion-nic`,");
      result.assertFileContent("acme-bastion/index.ts", "`${config.name}-bastion-known-hosts`,");
    });

    it("gives the virtual machine the Pulumi name name, the Azure name vmName or Pulumi's, and the computer name <name>-bastion", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/index.ts", "const vm = new VirtualMachine(\n    config.name,");
      result.assertFileContent("acme-bastion/index.ts", "...(config.vmName && { vmName: config.vmName }),");
      result.assertFileContent("acme-bastion/index.ts", "computerName: `${config.name}-bastion`,");
      result.assertNoFileContent("acme-bastion/index.ts", "RandomString");
    });

    it("makes a Spot virtual machine with no maximum price, deleted on eviction, in the first public subnet with a static public IP address", async () => {
      const result = await runDirectly();

      for (const line of [
        'priority: "Spot",',
        'evictionPolicy: "Delete",',
        "billingProfile: { maxPrice: -1 },",
        'storageAccountType: "Premium_LRS"',
        "networkSecurityGroup: { id: config.publicNetworkSecurityGroupId },",
        "subnet: { id: config.publicSubnetId },",
        "publicIPAddress: { id: publicIp.id },",
        'publicIPAllocationMethod: "Static",',
        'sku: { name: "Standard" },',
      ]) {
        result.assertFileContent("acme-bastion/index.ts", line);
      }
      result.assertNoFileContent("acme-bastion/index.ts", "identity");
    });

    it("ignores changes to the cloud-init data of an existing virtual machine", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/index.ts", 'ignoreChanges: ["osProfile.customData"],');
    });

    it("deletes the old virtual machine before it creates its replacement, and replaces it when vmSize changes", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/index.ts", "deleteBeforeReplace: true,");
      result.assertFileContent("acme-bastion/index.ts", 'replaceOnChanges: ["hardwareProfile.vmSize"],');
    });

    it("applies protect and retainOnDelete to every resource except the known-hosts command", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      // The public IP address and the network interface, then the virtual machine.
      expect(indexTs.match(/^ {4}options,$/gm)).toHaveLength(2);
      expect(indexTs.match(/^ {6}\.\.\.options,$/gm)).toHaveLength(1);
      result.assertFileContent("acme-bastion/index.ts", "{ deleteBeforeReplace: true, dependsOn: [vm] },");
    });

    it("scans the host keys again when the virtual machine is replaced, after it removes the old lines", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");

      result.assertFileContent("acme-bastion/index.ts", "triggers: [publicIp.ipAddress, vm.id],");
      result.assertFileContent("acme-bastion/index.ts", "{ deleteBeforeReplace: true, dependsOn: [vm] },");
      expect(indexTs).not.toContain('ignoreChanges: ["triggers"]');
    });

    it("adds the host keys to ~/.ssh/known_hosts, trying 30 times at 10-second intervals, and removes them on destroy", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/index.ts", "for i in $(seq 1 30); do");
      result.assertFileContent("acme-bastion/index.ts", "ssh-keyscan -p ${config.sshPort}");
      result.assertFileContent("acme-bastion/index.ts", "sleep 10; done; exit 1");
      result.assertFileContent("acme-bastion/index.ts", "sed -i -e '/^.*${publicIp.ipAddress}.*/d' ~/.ssh/known_hosts || true");
    });

    it("returns the four stack outputs of the manual", async () => {
      const result = await runDirectly();
      const indexTs = readGenerated(result, "index.ts");
      const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

      expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    });
  });

  describe("first boot", () => {
    it("installs only mailutils, msmtp and msmtp-mta, and no Docker, NetBird or fail2ban", async () => {
      const result = await runDirectly();
      const cloudInit = readGenerated(result, "nunjucks/cloud-init.ubuntu.njx");
      const packages = cloudInit.slice(cloudInit.indexOf("packages:"), cloudInit.indexOf("groups:"));

      expect([...packages.matchAll(/^ {2}- (\S+)$/gm)].map(([, name]) => name).sort()).toEqual(["mailutils", "msmtp", "msmtp-mta"]);
      expect(cloudInit).not.toMatch(/docker|netbird|fail2ban|package_upgrade/i);
    });

    it("allows TCP forwarding, but not agent forwarding, X11 forwarding or tunnels", async () => {
      const result = await runDirectly();

      for (const line of ["AllowTcpForwarding yes", "AllowAgentForwarding no", "X11Forwarding no", "PermitTunnel no", "Port {{ sshPort }}"]) {
        result.assertFileContent("acme-bastion/nunjucks/sshd_config.njk", line);
      }
    });

    it("starts the two alerts, every 20 seconds and every hour, and generates new ed25519 and RSA host keys", async () => {
      const result = await runDirectly();

      result.assertFileContent("acme-bastion/nunjucks/monitor-outbound.sh.njk", "sleep 20");
      result.assertFileContent("acme-bastion/nunjucks/vm-uptime-alert.timer.njk", "OnUnitActiveSec=1h");
      result.assertFileContent("acme-bastion/nunjucks/cloud-init.ubuntu.njx", "systemctl enable --now monitor-outbound.service");
      result.assertFileContent("acme-bastion/nunjucks/cloud-init.ubuntu.njx", "systemctl enable --now vm-uptime-alert.timer");
      result.assertFileContent("acme-bastion/nunjucks/cloud-init.ubuntu.njx", 'ssh-keygen -t ed25519 -f /etc/ssh/ssh_host_ed25519_key -N ""');
      result.assertFileContent("acme-bastion/nunjucks/cloud-init.ubuntu.njx", 'ssh-keygen -t rsa -b 4096 -f /etc/ssh/ssh_host_rsa_key -N ""');
    });
  });

  describe("README", () => {
    it("documents the manual's settings, the common settings and the four stack outputs", async () => {
      const result = await runDirectly();
      const readme = readGenerated(result, "README.md");
      const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("### Users and SSH keys"));
      const outputsTable = readme.slice(readme.indexOf("## Stack outputs"), readme.indexOf("## Permissions"));

      expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(
        [...SETTINGS, "protect", "retainOnDelete"].sort(),
      );
      expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

      result.assertFileContent("acme-bastion/README.md", "| `smtpPort` | number | `465` |");
      result.assertFileContent("acme-bastion/README.md", "| `vmSize` | string | `Standard_F1als_v7` |");
      result.assertFileContent("acme-bastion/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
    });

    it("tells the dev which settings to add, and which project the stack config refers to", async () => {
      const result = await runDirectly();
      const folder = basename(result.cwd);

      result.assertFileContent("acme-bastion/README.md", "pulumi config set --secret smtpPassword <password>");
      result.assertFileContent("acme-bastion/README.md", `refers to the project \`${folder}-resource-group\``);
      result.assertFileContent("acme-bastion/README.md", "ProxyJump staging-bastion");
    });
  });
});

describe("yo dzangolab-azure, choosing bastion", () => {
  const runThroughTheMenu = () => helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "bastion" });

  it("lists it as bastion, first in the Other group, as in the manual", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "bastion")).toMatchObject({
      Generator: BastionGenerator,
      group: "Other",
      name: "bastion",
      path: "../bastion/index.js",
    });

    const choices = buildMenuQuestion(MENU_ENTRIES).choices;
    const otherSeparator = choices.findIndex((choice) => choice.separator === "── Other ──");

    expect(choices[otherSeparator + 1]).toEqual({ name: "bastion", value: "bastion" });
  });

  it("asks the menu and the common prompts once, and nothing else", async () => {
    const result = await runThroughTheMenu();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["generatorName", "projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the same project as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    // Each run has its own temporary folder, whose name is in the default references.
    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [
          file.split("acme-bastion/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
