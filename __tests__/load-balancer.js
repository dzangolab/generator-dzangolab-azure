import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const loadBalancerPath = fileURLToPath(new URL("../generators/load-balancer/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: LoadBalancerGenerator } = await import("../generators/load-balancer/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-load-balancer",
  projectName: "acme-load-balancer",
  stackName: "staging",
};

const runDirectly = (overrides = {}) =>
  helpers.run(LoadBalancerGenerator, { resolved: loadBalancerPath }).withAnswers({ ...answers, ...overrides });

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
  "enableInternalLb",
  "loadBalancerName",
  "name",
  "ports",
  "protect",
  "resourceGroupName",
  "resourceGroupStack",
  "retainOnDelete",
  "staticIpStack",
  "tags",
  "vnetStack",
];

const STACK_OUTPUTS = [
  "backendAddressPoolId",
  "internalLbBackendAddressPoolId",
  "internalLbId",
  "internalLbPrivateIp",
  "lbId",
  "loadBalancerName",
  "publicIpId",
];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-load-balancer", file), "utf8");

describe("yo dzangolab-azure:load-balancer", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-load-balancer/${file}`));
    result.assertNoFile("acme-load-balancer/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project, without naming production", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-load-balancer/Pulumi.yaml", /^name: acme-load-balancer$/m);
    result.assertNoFileContent("acme-load-balancer/Pulumi.yaml", /dzango|production/i);
    result.assertJsonFileContent("acme-load-balancer/package.json", { main: "index.ts", name: "acme-load-balancer" });
  });

  it("proposes the current folder's name and load-balancer as the project name", async () => {
    const result = await runDirectly({ folderName: "load-balancer", projectName: undefined });

    result.assertFileContent("load-balancer/Pulumi.yaml", `name: ${basename(result.cwd)}-load-balancer`);
  });

  it("writes the stack config of the manual's example, referring to the other projects by their default names", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-load-balancer/Pulumi.staging.yaml",
      [
        "config:",
        '  acme-load-balancer:enableInternalLb: "true"',
        "  acme-load-balancer:name: staging",
        '  acme-load-balancer:protect: "true"',
        `  acme-load-balancer:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-load-balancer:retainOnDelete: "true"',
        `  acme-load-balancer:staticIpStack: ${basename(result.cwd)}-static-ip`,
        "  acme-load-balancer:tags:",
        "    env: staging",
        `  acme-load-balancer:vnetStack: ${basename(result.cwd)}-vnet`,
        "",
      ].join("\n"),
    );
  });

  it("writes enableInternalLb as given in the option, true or false, without asking it", async () => {
    for (const [option, written] of [[false, "false"], ["false", "false"], [true, "true"], ["true", "true"]]) {
      const result = await runDirectly().withOptions({ enableInternalLb: option });

      expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
      result.assertFileContent("acme-load-balancer/Pulumi.staging.yaml", `  acme-load-balancer:enableInternalLb: "${written}"`);
    }
  });

  it("refuses an enableInternalLb option that is neither true nor false", async () => {
    await expect(runDirectly().withOptions({ enableInternalLb: "no" })).rejects.toThrow(
      'enableInternalLb must be true or false, not "no"',
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-load-balancer/notes.md": "kept" });

    result.assertFileContent("acme-load-balancer/notes.md", "kept");
    result.assertFile("acme-load-balancer/index.ts");
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "load-balancer-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(
        GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-load-balancer", file), "utf8")]),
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

  it("writes the base generator's versions into package.json, with @pulumi/random for the name's suffix", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    const packageJson = JSON.parse(readGenerated(result, "package.json"));

    expect(packageJson.dependencies).toEqual({
      "@pulumi/azure-native": versions.pulumi_azure_native,
      "@pulumi/pulumi": versions.pulumi,
      "@pulumi/random": versions.pulumi_random,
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
      'enableInternalLb: stackConfig.getBoolean("enableInternalLb") ?? false,',
      'loadBalancerName: stackConfig.get("loadBalancerName"),',
      'name: stackConfig.get("name") || getStack(),',
      'ports: stackConfig.getObject<number[]>("ports") ?? [80, 443],',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
    ]) {
      result.assertFileContent("acme-load-balancer/config.ts", line);
    }
  });

  it("takes resourceGroupName first, then the resourceGroupName output of resourceGroupStack, and fails without both", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-load-balancer/config.ts",
      'stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
    );
    result.assertFileContent(
      "acme-load-balancer/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("reads location and the first of privateSubnetIds from vnetStack, by default <prefix>-vnet", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-load-balancer/config.ts", 'const prefix = getProject().split("-")[0];');
    result.assertFileContent(
      "acme-load-balancer/config.ts",
      '"vnetStack",\n    ["location", "privateSubnetIds"],\n    `${prefix}-vnet`',
    );
    result.assertFileContent("acme-load-balancer/config.ts", "privateSubnetId: privateSubnetIds[0],");
  });

  it("reads the static IP's id from staticIpStack, by default <prefix>-static-ip", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-load-balancer/config.ts",
      'const [publicIpId] = (await getOutputs("staticIpStack", ["id"], `${prefix}-static-ip`)) as [string];',
    );
    result.assertFileContent(
      "acme-load-balancer/config.ts",
      "const reference = new Config().get(settingName) ?? defaultReference;",
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>], and reads secret outputs", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-load-balancer/config.ts",
      "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
    );
    result.assertFileContent("acme-load-balancer/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("names the public load balancer name in Pulumi, and loadBalancerName, or name plus a random suffix, in Azure", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-load-balancer/index.ts",
      "const publicLoadBalancerName = config.loadBalancerName\n    ?? interpolate`${config.name}${new RandomString(",
    );
    result.assertFileContent(
      "acme-load-balancer/index.ts",
      "const publicLb = createLoadBalancer(config.name, publicLoadBalancerName, {",
    );
  });

  it("gives the public load balancer the static IP, the pool swarm, the probe http on port 80, and one rule per port", async () => {
    const result = await runDirectly();

    for (const line of [
      'backendPoolName: "swarm",',
      "frontend: { publicIPAddress: { id: config.publicIpId } },",
      "ports: config.ports,",
      'probeName: "http",',
      "probePort: 80,",
    ]) {
      result.assertFileContent("acme-load-balancer/index.ts", line);
    }
  });

  it("provisions the internal load balancer <name>-internal-lb only when enableInternalLb is true", async () => {
    const result = await runDirectly();

    for (const line of [
      "const internalLoadBalancerName = `${config.name}-internal-lb`;",
      "const internalLb = config.enableInternalLb\n    ? createLoadBalancer(internalLoadBalancerName, internalLoadBalancerName, {",
      'backendPoolName: "swarm-internal",',
      'frontend: { privateIPAllocationMethod: "Dynamic", subnet: { id: config.privateSubnetId } },',
      "ports: [SWARM_JOIN_PORT],",
      'probeName: "swarm-join",',
      "probePort: SWARM_JOIN_PORT,",
      "const SWARM_JOIN_PORT = 2377;",
    ]) {
      result.assertFileContent("acme-load-balancer/index.ts", line);
    }
  });

  it("declares the frontend, pool, probe and rules of the manual's tables in the load balancer itself", async () => {
    const result = await runDirectly();

    for (const line of [
      'const FRONTEND_NAME = "frontend";',
      "backendAddressPools: [{ name: backendPoolName }],",
      "frontendIPConfigurations: [{ name: FRONTEND_NAME, ...frontend }],",
      "enableFloatingIP: false,",
      "idleTimeoutInMinutes: 4,",
      "name: `port-${port}`,",
      'probes: [{ intervalInSeconds: 15, name: probeName, numberOfProbes: 2, port: probePort, protocol: "Tcp" }],',
      'sku: { name: "Standard" },',
      "location: config.location,",
      "tags: config.tags,",
    ]) {
      result.assertFileContent("acme-load-balancer/index.ts", line);
    }
  });

  it("passes protect and retainOnDelete to every resource", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    expect(indexTs.match(/^ +options$/gm)).toHaveLength(2);
    result.assertFileContent(
      "acme-load-balancer/index.ts",
      "const options = {\n    protect: config.protect,\n    retainOnDelete: config.retainOnDelete,\n  };",
    );
  });

  it("returns the seven stack outputs of the manual, the internal ones only with the internal load balancer", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");
    const returned = indexTs.slice(indexTs.lastIndexOf("return {"));

    expect([...returned.matchAll(/^ {4,6}(\w+):/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);
    result.assertFileContent("acme-load-balancer/index.ts", "...(internalLb && {");
    result.assertFileContent("acme-load-balancer/index.ts", "loadBalancerName: publicLb.loadBalancer.name,");
    result.assertFileContent("acme-load-balancer/index.ts", "publicIpId: config.publicIpId,");
  });

  it("documents the settings and the stack outputs in the generated README", async () => {
    const result = await runDirectly();

    const readme = readGenerated(result, "README.md");
    const settingsTable = readme.slice(readme.indexOf("## Settings"), readme.indexOf("## Provisioned resources"));
    const outputsTable = readme.slice(readme.indexOf("## Stack outputs"));

    expect([...settingsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, setting]) => setting)).toEqual(SETTINGS);
    expect([...outputsTable.matchAll(/^\| `(\w+)` \|/gm)].map(([, output]) => output)).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-load-balancer/README.md", "| `ports` | list of numbers | `80`, `443` |");
    result.assertFileContent("acme-load-balancer/README.md", "| `staticIpStack` | string | `<organization>/<prefix>-static-ip/<stack>` |");
    result.assertFileContent("acme-load-balancer/README.md", "| `vnetStack` | string | `<organization>/<prefix>-vnet/<stack>` |");
    result.assertFileContent("acme-load-balancer/README.md", "The probe always checks port 80, whatever the value of `ports`.");
    result.assertFileContent("acme-load-balancer/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing load balancer", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "load-balancer" });

  it("offers load balancer in the Other group", () => {
    expect(MENU_ENTRIES.find((entry) => entry.value === "load-balancer")).toMatchObject({
      group: "Other",
      name: "load balancer",
    });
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
          file.split("acme-load-balancer/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
