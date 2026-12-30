import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

const vnetPath = fileURLToPath(new URL("../generators/vnet/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: VnetGenerator } = await import("../generators/vnet/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-vnet",
  projectName: "acme-vnet",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(VnetGenerator, { resolved: vnetPath }).withAnswers({ ...answers, ...overrides });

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

const PUBLIC_RULES = [
  '{ direction: "Inbound", name: "http", port: "80", priority: 100, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Inbound", name: "https", port: "443", priority: 110, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Inbound", name: "ssh", port: output(sshPort).apply(String), priority: 120, protocol: "Tcp", remoteAddress: INTERNET }',
];

const PRIVATE_RULES = [
  '{ direction: "Inbound", name: "allow-vnet-inbound", port: ANY, priority: 100, protocol: ANY, remoteAddress: config.vnetAddressPrefix }',
  '{ direction: "Inbound", name: "allow-http-in", port: "80", priority: 110, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Inbound", name: "allow-https-in", port: "443", priority: 120, protocol: "Tcp", remoteAddress: INTERNET }',
];

const SHARED_RULES = [
  '{ direction: "Outbound", name: "allow-dns-tcp-out", port: "53", priority: 100, protocol: "Tcp", remoteAddress: ANY }',
  '{ direction: "Outbound", name: "allow-dns-udp-out", port: "53", priority: 110, protocol: "Udp", remoteAddress: ANY }',
  '{ direction: "Outbound", name: "allow-http-out", port: "80", priority: 130, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-https-out", port: "443", priority: 140, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-wg-out", port: "51820", priority: 150, protocol: "Udp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-stun-out", port: "3478", priority: 160, protocol: "Udp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-smtp-out-465", port: "465", priority: 170, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-smtp-out-587", port: "587", priority: 180, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ direction: "Outbound", name: "allow-smtp-out-2465", port: "2465", priority: 190, protocol: "Tcp", remoteAddress: INTERNET }',
  '{ access: "Deny", direction: "Outbound", name: "deny-internet-out", port: ANY, priority: 4000, protocol: ANY, remoteAddress: INTERNET }',
  '{ direction: "Inbound", name: "allow-netbird-in", port: "51820", priority: 200, protocol: "Udp", remoteAddress: INTERNET }',
];

const RULE_LINE = /^ {2,4}\{ (?:access|direction).*\},?$/gm;

const STACK_OUTPUTS = [
  "location",
  "natPublicIp",
  "privateNetworkSecurityGroupId",
  "privateSubnetIds",
  "publicNetworkSecurityGroupId",
  "publicSubnetIds",
  "sshPort",
  "virtualNetworkName",
  "vnetId",
];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-vnet", file), "utf8");

describe("yo dzangolab-azure:vnet", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-vnet/${file}`));
    result.assertNoFile("acme-vnet/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-vnet/Pulumi.yaml", /^name: acme-vnet$/m);
    result.assertJsonFileContent("acme-vnet/package.json", { main: "index.ts", name: "acme-vnet" });
  });

  it("proposes the current folder's name and vnet as the project name", async () => {
    const result = await runDirectly({ folderName: "vnet", projectName: undefined });

    result.assertFileContent("vnet/Pulumi.yaml", `name: ${basename(result.cwd)}-vnet`);
  });

  it("writes the stack config, referring to the resource group project by its default name", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-vnet/Pulumi.staging.yaml",
      [
        "config:",
        "  acme-vnet:name: staging",
        '  acme-vnet:protect: "false"',
        `  acme-vnet:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-vnet:retainOnDelete: "false"',
        "  acme-vnet:tags:",
        "    env: staging",
        "  acme-vnet:vnetAddressPrefix: 10.0.0.0/16",
        "",
      ].join("\n"),
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-vnet/notes.md": "kept" });

    result.assertFileContent("acme-vnet/notes.md", "kept");
    result.assertFile("acme-vnet/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "vnet-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-vnet", file), "utf8")]));

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      await runDirectly().cd(folder);

      expect(contentsByFile()).toEqual(firstContents);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the base generator's versions into package.json, with @pulumi/random for the SSH port", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent("acme-vnet/package.json", {
      dependencies: {
        "@pulumi/azure-native": versions.pulumi_azure_native,
        "@pulumi/pulumi": versions.pulumi,
        "@pulumi/random": versions.pulumi_random,
      },
      devDependencies: { "@types/node": versions.types_node, typescript: versions.typescript },
    });
  });

  it("reads the settings with the manual's defaults in config.ts", async () => {
    const result = await runDirectly();

    for (const line of [
      'name: stackConfig.get("name") || getStack(),',
      '|| ["10.0.0.0/19", "10.0.64.0/19", "10.0.128.0/19"],',
      '|| ["10.0.32.0/21", "10.0.96.0/21", "10.0.160.0/21"],',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'sshPort: stackConfig.getNumber("sshPort"),',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
      'virtualNetworkName: stackConfig.get("virtualNetworkName"),',
      'vnetAddressPrefix: stackConfig.get("vnetAddressPrefix") || "10.0.0.0/16",',
    ]) {
      result.assertFileContent("acme-vnet/config.ts", line);
    }
  });

  it("takes resourceGroupName first, then the resourceGroupName output of resourceGroupStack, and fails without both", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-vnet/config.ts",
      'stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
    );
    result.assertFileContent(
      "acme-vnet/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-vnet/config.ts", "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);");
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-vnet/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("defaults the location to the resource group's", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-vnet/config.ts",
      'location: stackConfig.get("location")\n      || getResourceGroupOutput({ resourceGroupName }).apply((resourceGroup) => resourceGroup.location),',
    );
  });

  it("writes the network security rules of the manual's tables, and no other", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    const ruleLines = indexTs.match(RULE_LINE).map((line) => line.trim().replace(/,$/, ""));

    expect(ruleLines).toEqual([...SHARED_RULES, ...PUBLIC_RULES, ...PRIVATE_RULES]);
  });

  it("puts the address of a rule on the source side when inbound, and on the destination side when outbound", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-vnet/index.ts",
      [
        "  access,",
        '  destinationAddressPrefix: direction === "Inbound" ? ANY : remoteAddress,',
        "  destinationPortRange: port,",
        "  direction,",
        "  name,",
        "  priority,",
        "  protocol,",
        '  sourceAddressPrefix: direction === "Inbound" ? remoteAddress : ANY,',
        "  sourcePortRange: ANY,",
      ].join("\n"),
    );
  });

  it("gives each network security group its own rules, then the shared rules", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-vnet/index.ts", "securityRules: [...rules, ...SHARED_RULES].map(toAzureSecurityRule),");
    result.assertFileContent(
      "acme-vnet/index.ts",
      "const publicNetworkSecurityGroup = createNetworkSecurityGroup(`${config.name}-public-nsg`, publicRules);",
    );
    result.assertFileContent(
      "acme-vnet/index.ts",
      "const privateNetworkSecurityGroup = createNetworkSecurityGroup(`${config.name}-private-nsg`, privateRules);",
    );
  });

  it("puts the NAT gateway and the private group on the private subnets, and only the public group on the public ones", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-vnet/index.ts",
      'createSubnets("private", config.privateSubnetPrefixes, privateNetworkSecurityGroup, natGateway);',
    );
    result.assertFileContent(
      "acme-vnet/index.ts",
      'createSubnets("public", config.publicSubnetPrefixes, publicNetworkSecurityGroup);',
    );
  });

  it("chooses the SSH port from 1024 to 49151 only when sshPort is not set", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-vnet/index.ts",
      "const sshPort = config.sshPort ?? new RandomInteger(`${config.name}-ssh-port`, { max: 49151, min: 1024 }, options).result;",
    );
  });

  it("returns the nine stack outputs of the manual", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
  });

  it("documents the nine stack outputs and the settings' defaults in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-vnet/README.md", "| `name` | string | `<stack>` |");
    result.assertFileContent("acme-vnet/README.md", "| `vnetAddressPrefix` | string | `10.0.0.0/16` |");
    result.assertFileContent("acme-vnet/README.md", "A service that needs another port to the internet needs its own rule, with a priority below 4000.");
    result.assertFileContent("acme-vnet/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing vnet", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "vnet" });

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
          file.split("acme-vnet/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
