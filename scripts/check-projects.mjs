// Checks the generated Pulumi projects without Azure: no account, no credentials.
//
// 1. Generates every Pulumi project: a whole swarm, with managers and workers, then the bastion, entra and the
//    Pulumi backend, which the swarm doesn't include.
// 2. Installs their packages once, beside them.
// 3. Type-checks each project with tsc, against the real Pulumi packages.
// 4. Runs each project with Pulumi's mocks, and compares the resources it declares, and its stack outputs,
//    with those of its page in the manual.
//
// Usage: node scripts/check-projects.mjs [--dir <folder>]
// The folder is kept, so that a second run with the same --dir doesn't install the packages again.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import helpers from "yeoman-test";

const repo = fileURLToPath(new URL("..", import.meta.url));
const generatorPath = (name) => join(repo, "generators", name, "index.js");

const STACK = "staging";
// The projects find each other's stacks by the prefix of their names, before the first hyphen.
const PREFIX = "acme";

// The settings the generated stack configs leave to the developer, given here so that the projects run.
const VM_SETTINGS = {
  alertEmail: "ops@example.com",
  disks: [{ mountPath: "/mnt/nfs", stack: `${PREFIX}-nfs`, type: "nfs" }],
  smtpFrom: "ops@example.com",
  smtpHost: "smtp.example.com",
  smtpPassword: "mock",
  smtpUser: "ops",
  users: [{ name: "alice" }],
};

// For each project: the resources it declares, as type: count, and its stack outputs, as in the manual.
const EXPECTED = {
  bastion: {
    outputs: ["privateIp", "publicIp", "vmId", "vmName"],
    resources: {
      "azure-native:compute:VirtualMachine": 1,
      "azure-native:network:NetworkInterface": 1,
      "azure-native:network:PublicIPAddress": 1,
      "command:local:Command": 1,
    },
  },
  disks: {
    outputs: ["diskName", "disks"],
    resources: { "azure-native:compute:Disk": 1 },
  },
  entra: {
    outputs: ["group", "roleAssignments"],
    resources: {
      "azure-native:authorization:RoleAssignment": 3,
      "azuread:index/group:Group": 1,
    },
  },
  // Generated with "No resource group yet": the group only.
  "entra-no-resource-group": {
    outputs: ["group", "roleAssignments"],
    resources: { "azuread:index/group:Group": 1 },
  },
  "key-vault": {
    outputs: ["id", "uri", "vaultName"],
    resources: { "azure-native:authorization:RoleAssignment": 1, "azure-native:keyvault:Vault": 1 },
  },
  "load-balancer": {
    outputs: [
      "backendAddressPoolId",
      "internalLbBackendAddressPoolId",
      "internalLbId",
      "internalLbPrivateIp",
      "lbId",
      "loadBalancerName",
      "publicIpId",
    ],
    resources: { "azure-native:network:LoadBalancer": 2, "random:index/randomString:RandomString": 1 },
  },
  managers: {
    outputs: ["vmScaleSetName", "vmssId"],
    resources: {
      "azure-native:authorization:RoleAssignment": 1,
      "azure-native:compute:VirtualMachineScaleSet": 1,
      "azure-native:monitor:AutoscaleSetting": 1,
    },
  },
  nfs: {
    outputs: ["accountName", "fileShareName", "mountHost", "mountPath", "privateEndpointId", "storageAccountId"],
    resources: {
      "azure-native:network:PrivateDnsZoneGroup": 1,
      "azure-native:network:PrivateEndpoint": 1,
      "azure-native:privatedns:PrivateZone": 1,
      "azure-native:privatedns:VirtualNetworkLink": 1,
      "azure-native:storage:FileShare": 1,
      "azure-native:storage:StorageAccount": 1,
    },
  },
  // With a group for the users of the backend: the group, its provider, and its roles on the container and the vault.
  "pulumi-azure-backend": {
    outputs: [
      "containerName",
      "pulumiBackendLoginCommand",
      "pulumiBackendUrl",
      "pulumiSecretsProviderUrl",
      "pulumiStackInitCommand",
      "storageAccountName",
    ],
    resources: {
      "azure-native:authorization:RoleAssignment": 2,
      "azure-native:keyvault:Key": 1,
      "azure-native:keyvault:Vault": 1,
      "azure-native:storage:BlobContainer": 1,
      "azure-native:storage:BlobServiceProperties": 1,
      "azure-native:storage:StorageAccount": 1,
      "azuread:index/group:Group": 1,
      "command:local:Command": 1,
      "pulumi:providers:azure-native": 1,
      "pulumi:providers:azuread": 1,
    },
  },
  // With the generated config: no groups, so no role assignments; no lock; the azurekv secrets provider, so a
  // key vault and a key. The provider pins the subscription and tenant of .envrc, and the local command refuses
  // to delete a container that still holds state, unless forceDestroy: neither creates anything in Azure.
  "pulumi-azure-backend-no-group": {
    outputs: [
      "containerName",
      "pulumiBackendLoginCommand",
      "pulumiBackendUrl",
      "pulumiSecretsProviderUrl",
      "pulumiStackInitCommand",
      "storageAccountName",
    ],
    resources: {
      "azure-native:keyvault:Key": 1,
      "azure-native:keyvault:Vault": 1,
      "azure-native:storage:BlobContainer": 1,
      "azure-native:storage:BlobServiceProperties": 1,
      "azure-native:storage:StorageAccount": 1,
      "command:local:Command": 1,
      "pulumi:providers:azure-native": 1,
    },
  },
  "resource-group": {
    outputs: ["id", "location", "name", "resourceGroupName"],
    resources: { "azure-native:resources:ResourceGroup": 1 },
  },
  secrets: {
    outputs: ["passwords", "secrets"],
    resources: { "azure-native:keyvault:Secret": 1, "random:index/randomPassword:RandomPassword": 1 },
  },
  "static-ip": {
    outputs: ["id", "ipAddress", "publicIpAddressName"],
    resources: { "azure-native:network:PublicIPAddress": 1 },
  },
  "swarm-leader": {
    outputs: ["privateIp", "vmId", "vmName"],
    resources: {
      "azure-native:authorization:RoleAssignment": 1,
      "azure-native:compute:VirtualMachine": 1,
      "azure-native:network:NetworkInterface": 1,
      "random:index/randomString:RandomString": 1,
    },
  },
  vnet: {
    outputs: [
      "location",
      "natPublicIp",
      "privateNetworkSecurityGroupId",
      "privateSubnetIds",
      "publicNetworkSecurityGroupId",
      "publicSubnetIds",
      "sshPort",
      "virtualNetworkName",
      "vnetId",
    ],
    resources: {
      "azure-native:network:NatGateway": 1,
      "azure-native:network:NetworkSecurityGroup": 2,
      "azure-native:network:PublicIPAddress": 1,
      "azure-native:network:Subnet": 6,
      "azure-native:network:VirtualNetwork": 1,
      "random:index/randomInteger:RandomInteger": 1,
    },
  },
  workers: {
    outputs: ["vmScaleSetName", "vmssId"],
    resources: {
      "azure-native:authorization:RoleAssignment": 1,
      "azure-native:compute:VirtualMachineScaleSet": 1,
      "azure-native:monitor:AutoscaleSetting": 1,
    },
  },
};

const EXTRA_SETTINGS = { bastion: VM_SETTINGS, managers: VM_SETTINGS, "swarm-leader": VM_SETTINGS, workers: VM_SETTINGS };

const parseArguments = () => {
  const index = process.argv.indexOf("--dir");

  if (index === -1) {
    return mkdtempSync(join(tmpdir(), "check-projects-"));
  }

  const folder = resolve(process.argv[index + 1]);

  mkdirSync(folder, { recursive: true });

  return folder;
};

const generate = async (folder) => {
  const { default: SwarmGenerator } = await import(generatorPath("swarm"));
  const { default: BastionGenerator } = await import(generatorPath("bastion"));
  const { default: EntraGenerator } = await import(generatorPath("entra"));
  const { default: BackendGenerator } = await import(generatorPath("pulumi-azure-backend"));

  // Answered with options, so that nothing is asked; the resource group's prompts take their defaults.
  await helpers.run(SwarmGenerator, { resolved: generatorPath("swarm") }).cd(folder).withOptions({
    adminGroup: PREFIX,
    defaultCount: 3,
    folderName: "azure",
    managerCount: 3,
    maxCount: 8,
    minCount: 3,
    projectName: `${PREFIX}-swarm`,
    provisionManagers: "true",
    provisionWorkers: "true",
    backendName: STACK,
    stackName: STACK,
  });

  await helpers.run(BastionGenerator, { resolved: generatorPath("bastion") }).cd(folder).withOptions({
    folderName: "azure/bastion",
    projectName: `${PREFIX}-bastion`,
    backendName: STACK,
    stackName: STACK,
  });

  const entraOptions = {
    dockerSwarm: "true",
    groupName: `${PREFIX}-${STACK}`,
    groupObjectId: "",
    members: "alice@example.com",
    owners: "alice@example.com",
    projectName: `${PREFIX}-entra`,
    backendName: STACK,
    stackName: STACK,
  };

  await helpers
    .run(EntraGenerator, { resolved: generatorPath("entra") })
    .cd(folder)
    .withOptions({ ...entraOptions, folderName: "azure/entra", resourceGroupStack: `${PREFIX}-resource-group` });

  await helpers
    .run(EntraGenerator, { resolved: generatorPath("entra") })
    .cd(folder)
    .withOptions({ ...entraOptions, folderName: "azure/entra-no-resource-group", resourceGroup: "none" });

  const backendOptions = {
    members: "alice@example.com",
    owners: "alice@example.com",
    projectName: `${PREFIX}-pulumi-azure-backend`,
    resourceGroupName: "pulumi-backends",
    stackName: STACK,
  };

  await helpers
    .run(BackendGenerator, { resolved: generatorPath("pulumi-azure-backend") })
    .cd(folder)
    .withOptions({ ...backendOptions, folderName: "azure/pulumi-azure-backend", groupName: `${PREFIX}-backend-users` });

  await helpers
    .run(BackendGenerator, { resolved: generatorPath("pulumi-azure-backend") })
    .cd(folder)
    .withOptions({ ...backendOptions, folderName: "azure/pulumi-azure-backend-no-group", groupName: "" });
};

// One set of packages for every project, beside them: Node finds them in the parent folder.
const install = (azure, projects) => {
  if (existsSync(join(azure, "node_modules"))) {
    console.log("Packages already installed: skipping npm install.");

    return;
  }

  const merged = { dependencies: {}, devDependencies: {}, name: "check-projects", private: true };

  for (const project of projects) {
    const packageJson = JSON.parse(readFileSync(join(azure, project, "package.json"), "utf8"));

    Object.assign(merged.dependencies, packageJson.dependencies);
    Object.assign(merged.devDependencies, packageJson.devDependencies);
  }

  writeFileSync(join(azure, "package.json"), `${JSON.stringify(merged, null, 2)}\n`);
  console.log("Installing the packages of the projects…");
  execFileSync("npm", ["install", "--no-audit", "--no-fund", "--loglevel=error"], { cwd: azure, stdio: "inherit" });
};

const typeCheck = (azure, project) => {
  const result = spawnSync(join(azure, "node_modules", ".bin", "tsc"), ["--noEmit", "-p", "."], {
    cwd: join(azure, project),
    encoding: "utf8",
  });

  return result.status === 0 ? [] : result.stdout.split("\n").filter((line) => line.includes("error TS"));
};

const countByType = (resources) =>
  resources.reduce((counts, { type }) => ({ ...counts, [type]: (counts[type] ?? 0) + 1 }), {});

const sortKeys = (object) => Object.fromEntries(Object.entries(object).sort(([a], [b]) => a.localeCompare(b)));

const mockRun = (azure, project) => {
  const tsx = import.meta.resolve("tsx");
  const result = spawnSync(
    process.execPath,
    ["--import", tsx, join(repo, "scripts", "mock-run.cjs"), join(azure, project), JSON.stringify(EXTRA_SETTINGS[project] ?? {})],
    {
      encoding: "utf8",
      env: { ...process.env, AZURE_SUBSCRIPTION_ID: "sub-mock", AZURE_TENANT_ID: "tenant-mock" },
    },
  );
  const lastLine = result.stdout.trim().split("\n").at(-1) ?? "";

  try {
    return JSON.parse(lastLine);
  } catch {
    return { error: (result.stderr || result.stdout).trim().split("\n").slice(0, 3).join(" ") };
  }
};

const compare = (project, run) => {
  if (run.error) {
    return [`fails: ${run.error}`];
  }

  const expected = EXPECTED[project];
  const counts = sortKeys(countByType(run.resources));
  const problems = [];

  if (!expected) {
    return [`no expectation yet; it declares ${JSON.stringify(counts)}, outputs ${run.outputs.join(", ")}`];
  }

  if (JSON.stringify(counts) !== JSON.stringify(sortKeys(expected.resources))) {
    problems.push(`declares ${JSON.stringify(counts)}, expected ${JSON.stringify(sortKeys(expected.resources))}`);
  }

  if (JSON.stringify(run.outputs) !== JSON.stringify([...expected.outputs].sort())) {
    problems.push(`outputs ${run.outputs.join(", ")}, expected ${[...expected.outputs].sort().join(", ")}`);
  }

  return problems;
};

const main = async () => {
  const folder = parseArguments();
  const azure = join(folder, PREFIX, "azure");

  mkdirSync(join(folder, PREFIX), { recursive: true });
  console.log(`Generating the projects in ${azure}`);
  await generate(join(folder, PREFIX));

  // The public SSH keys of the users of VM_SETTINGS, in the folder the swarm's virtual machines read them from.
  mkdirSync(join(azure, "ssh-keys"), { recursive: true });
  writeFileSync(join(azure, "ssh-keys", "alice.pub"), "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMockKeyForChecksOnly alice\n");

  const projects = readdirSync(azure, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && existsSync(join(azure, entry.name, "Pulumi.yaml")))
    .map((entry) => entry.name)
    .sort();

  const missing = Object.keys(EXPECTED).filter((project) => !projects.includes(project));

  install(azure, projects);

  let failed = missing.length > 0;

  for (const project of missing) {
    console.log(`✗ ${project}: not generated`);
  }

  for (const project of projects) {
    const problems = [...typeCheck(azure, project).map((error) => `tsc: ${error}`), ...compare(project, mockRun(azure, project))];

    failed ||= problems.length > 0;
    console.log(`${problems.length === 0 ? "✓" : "✗"} ${project}`);

    for (const problem of problems) {
      console.log(`    ${problem}`);
    }
  }

  process.exitCode = failed ? 1 : 0;
};

await main();
