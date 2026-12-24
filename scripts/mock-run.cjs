// Runs one generated Pulumi project with Pulumi's mocks: no cloud, no credentials.
// Run by check-projects.mjs, as: node --import tsx mock-run.cjs <project folder> [extra stack config, as JSON]
// The packages are those installed beside the project, in ../node_modules. Prints, as JSON, every resource
// the program declares, and the names of its stack outputs.
const fs = require("node:fs");
const path = require("node:path");

const projectDir = path.resolve(process.argv[2]);
const extraConfig = JSON.parse(process.argv[3] || "{}");
const nodeModules = path.join(projectDir, "..", "node_modules");

// Pulumi runs a program from its project folder: paths such as ./nunjucks are relative to it.
process.chdir(projectDir);

// js-yaml is a dependency of @pulumi/pulumi.
const yaml = require(path.join(nodeModules, "js-yaml"));
const projectName = yaml.load(fs.readFileSync("Pulumi.yaml", "utf8")).name;
const stackFile = fs.readdirSync(".").find((file) => /^Pulumi\..+\.yaml$/.test(file));
const stackName = stackFile.slice("Pulumi.".length, -".yaml".length);
const stackConfig = yaml.load(fs.readFileSync(stackFile, "utf8")).config;

const config = {};

for (const [key, value] of Object.entries({ ...stackConfig, ...extraConfig })) {
  const fullKey = key.includes(":") ? key : `${projectName}:${key}`;

  config[fullKey] = typeof value === "string" ? value : JSON.stringify(value);
}

// Read by @pulumi/pulumi when the config is first used.
process.env.PULUMI_CONFIG = JSON.stringify(config);

// What each project the program refers to would output, by the end of its project name.
const FAKE_OUTPUTS = {
  "resource-group": { location: "germanywestcentral", resourceGroupName: "rg-mock" },
  vnet: {
    location: "germanywestcentral",
    natPublicIp: "203.0.113.10",
    privateNetworkSecurityGroupId: "/mock/nsg-private",
    privateSubnetIds: ["/mock/subnet-private-1"],
    publicNetworkSecurityGroupId: "/mock/nsg-public",
    publicSubnetIds: ["/mock/subnet-public-1"],
    sshPort: 2222,
    virtualNetworkName: "vnet-mock",
    vnetId: "/mock/vnet",
  },
  "static-ip": { id: "/mock/public-ip", ipAddress: "203.0.113.20" },
  "key-vault": { id: "/mock/vault", uri: "https://kv-mock.vault.azure.net/", vaultName: "kv-mock" },
  "load-balancer": {
    backendAddressPoolId: "/mock/lb/pool",
    internalLbBackendAddressPoolId: "/mock/ilb/pool",
    internalLbPrivateIp: "10.0.0.100",
  },
  disks: { diskName: ["disk-0"], disks: [{ id: "/mock/disk-0", name: "disk-0" }] },
  nfs: { mountPath: "nfsmock.file.core.windows.net:/nfsmock/nfs" },
};

const outputsOf = (referencedStack) => {
  const project = referencedStack.split("/")[1] ?? referencedStack;
  const suffix = Object.keys(FAKE_OUTPUTS).find((name) => project.endsWith(`-${name}`));

  return suffix ? FAKE_OUTPUTS[suffix] : {};
};

const resources = [];
const pulumi = require(path.join(nodeModules, "@pulumi/pulumi"));

const mocks = {
  newResource: (args) => {
    if (args.type === "pulumi:pulumi:StackReference") {
      return { id: args.name, state: { name: args.name, outputs: outputsOf(args.name), secretOutputNames: [] } };
    }

    resources.push({ name: args.name, type: args.type });

    return { id: `${args.name}-id`, state: { ...args.inputs, name: args.inputs.name ?? args.name } };
  },
  // The functions that read Azure or Entra, such as the subscription, a resource group, a user or a group.
  call: (args) => {
    if (args.token.endsWith("getClientConfig")) {
      return { clientId: "client-mock", objectId: "object-mock", subscriptionId: "sub-mock", tenantId: "tenant-mock" };
    }

    if (args.token.endsWith("getClientToken")) {
      return { token: "token-mock" };
    }

    if (args.token.includes("getUser")) {
      return { objectId: `user-${args.inputs.userPrincipalName ?? args.inputs.mail}` };
    }

    if (args.token.includes("getGroup")) {
      return { objectId: `group-${args.inputs.displayName}` };
    }

    return { location: "germanywestcentral", ...args.inputs };
  },
};

// The entra project finds its roles by name with Azure's REST API.
global.fetch = async (url) => {
  const roleName = new URL(url).searchParams.get("$filter").match(/^roleName eq '(.*)'$/)[1];
  const permissions = [{ actions: ["Mock/*"], notActions: [] }];

  return Response.json({ value: [{ name: `role-${roleName}`, properties: { permissions, roleName } }] });
};

const run = async () => {
  // The self-managed backends' organization, which the stack references default to.
  await pulumi.runtime.setMocks(mocks, projectName, stackName, false, "organization");

  const program = require(path.join(projectDir, "index.ts"));
  const outputs = await (typeof program === "function" ? program() : program);

  // Resources declared inside apply callbacks register a little later.
  await new Promise((resolve) => setTimeout(resolve, 500));

  process.stdout.write(`${JSON.stringify({ outputs: Object.keys(outputs ?? {}).sort(), resources })}\n`);
};

run().catch((error) => {
  process.stdout.write(`${JSON.stringify({ error: error.message })}\n`);
  process.exitCode = 1;
});
