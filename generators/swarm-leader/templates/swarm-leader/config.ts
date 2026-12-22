import * as fs from "fs";
import * as path from "path";

import { getClientConfig } from "@pulumi/azure-native/authorization";
import { all, Config, getOrganization, getProject, getStack, log, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";
import { Environment, FileSystemLoader } from "nunjucks";

interface DiskConfigEntry {
  id?: string;
  index?: number;
  mountPath: string;
  stack?: string;
  type?: string;
}

interface GroupConfig {
  name: string;
  ssh: boolean;
  sudo: boolean;
}

interface UserConfig {
  groups?: string;
  name: string;
}

export interface User {
  groups: string;
  name: string;
  "ssh-keys": string[];
}

const DISK_TYPES = ["ext4", "xfs", "nfs"];

export const getConfig = async () => {
  const stackConfig = new Config();
  const stack = getStack();
  const { subscriptionId } = await getClientConfig();

  const prefix = getProject().split("-")[0];
  const defaultReference = (project: string) => `${getOrganization()}/${prefix}-${project}/${stack}`;

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ??
    (await getOutputs<[string]>(stackConfig.get("resourceGroupStack"), ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const [location, privateNetworkSecurityGroupId, privateSubnetIds, vnetSshPort] = await requireOutputs<
    [string, string, string[], number]
  >(stackConfig.get("vnetStack") ?? defaultReference("vnet"), [
    "location",
    "privateNetworkSecurityGroupId",
    "privateSubnetIds",
    "sshPort",
  ]);

  const [keyVaultId, keyVaultName] = await requireOutputs<[string, string]>(
    stackConfig.get("keyVaultStack") ?? defaultReference("key-vault"),
    ["id", "vaultName"],
  );

  // The load balancer has internalLbBackendAddressPoolId only when it has an internal load balancer.
  const loadBalancerBackendAddressPoolIds = await requireOutputs<[string, string | undefined]>(
    stackConfig.get("loadBalancerStack") ?? defaultReference("load-balancer"),
    ["backendAddressPoolId", "internalLbBackendAddressPoolId"],
    1,
  );

  const disks: { id: string; lun: number; mountPath: string; type: string }[] = [];
  const nfsDisks: { mountPath: string; source: string }[] = [];
  const diskIds = new Set<string>();
  const mountPaths = new Set<string>();

  for (const disk of stackConfig.getObject<DiskConfigEntry[]>("disks") ?? []) {
    if (!disk.id && !disk.stack) {
      throw new Error(`disks entry for "${disk.mountPath}": either id or stack must be specified`);
    }

    if (!disk.mountPath) {
      throw new Error(`disks entry for "${disk.id ?? disk.stack}": mountPath must be specified`);
    }

    const type = disk.type ?? "ext4";

    if (!DISK_TYPES.includes(type)) {
      throw new Error(`disks entry for "${disk.mountPath}": type must be one of ${DISK_TYPES.join(", ")}`);
    }

    if (mountPaths.has(disk.mountPath)) {
      log.warn(`disks: duplicate mount path "${disk.mountPath}" — skipping`);
      continue;
    }

    mountPaths.add(disk.mountPath);

    if (type === "nfs") {
      nfsDisks.push({
        mountPath: disk.mountPath,
        source: disk.id ?? (await requireOutputs<[string]>(disk.stack!, ["mountPath"]))[0],
      });
      continue;
    }

    const id = disk.id ?? (await getDiskId(disk.stack!, disk.index ?? 0));

    if (diskIds.has(id)) {
      log.warn(`disks: duplicate entry for ${id} — skipping`);
      continue;
    }

    diskIds.add(id);
    disks.push({ id, lun: disks.length, mountPath: disk.mountPath, type });
  }

  const netbirdManagementUrl = stackConfig.get("netbirdManagementUrl");

  const netbird = netbirdManagementUrl
    ? (() => {
        const { scheme, host } = parseNetbirdUrl(netbirdManagementUrl);

        return { custom: true, managementScheme: scheme, managementHost: host, adminScheme: scheme, adminHost: host };
      })()
    : {
        custom: false,
        managementScheme: "https",
        managementHost: "api.netbird.io:443",
        adminScheme: "https",
        adminHost: "app.netbird.io:443",
      };

  // The ssh-keys folder is next to the project's folder, shared by the projects of the swarm.
  const sshKeysDir = path.resolve(__dirname, "../ssh-keys");

  if (!fs.existsSync(sshKeysDir)) {
    throw new Error(`Put the public SSH keys of the users in ${sshKeysDir}`);
  }

  const users: User[] = stackConfig.requireObject<UserConfig[]>("users").map((user) => ({
    groups: user.groups ?? "admins",
    name: user.name,
    "ssh-keys": loadUserKeys(user.name, sshKeysDir),
  }));

  const groups = stackConfig.getObject<GroupConfig[]>("groups") ?? [
    { name: "sshusers", ssh: true, sudo: false },
    { name: "admins", ssh: true, sudo: true },
    { name: "data", ssh: false, sudo: false },
  ];

  const smtp = {
    from: stackConfig.require("smtpFrom"),
    host: stackConfig.require("smtpHost"),
    port: stackConfig.getNumber("smtpPort") ?? 465,
    user: stackConfig.require("smtpUser"),
  };

  const alertEmail = stackConfig.require("alertEmail");
  const cloudInitTemplate = stackConfig.get("cloudInitTemplate") || "./nunjucks/cloud-init.ubuntu.njx";
  const dockerNetworks = stackConfig.getObject<string[]>("dockerNetworks") ?? ["public", "private"];
  const packages = stackConfig.getObject<string[]>("packages") ?? [];
  const sshPort = stackConfig.getNumber("sshPort") ?? vnetSshPort;
  const swapFile = stackConfig.get("swapFile") ?? "/swapfile";
  const swapSize = stackConfig.getNumber("swapSize") ?? 0;

  // Secret, because it holds the NetBird setup key and the SMTP password.
  const customData = all([stackConfig.getSecret("netbirdSetupKey"), stackConfig.requireSecret("smtpPassword")]).apply(
    ([netbirdSetupKey, smtpPassword]) =>
      generateCustomData(cloudInitTemplate, {
        alertEmail,
        disks,
        dockerNetworks,
        groups,
        keyVaultName,
        netbird,
        netbirdSetupKey,
        nfsDisks,
        packages,
        smtp: { ...smtp, password: smtpPassword },
        sshPort,
        swapFile,
        swapSize,
        users,
      }),
  );

  return {
    customData,
    disks,
    imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",
    imagePublisher: stackConfig.get("imagePublisher") || "Canonical",
    imageSku: stackConfig.get("imageSku") || "server",
    imageVersion: stackConfig.get("imageVersion") || "latest",
    keyVaultId,
    loadBalancerBackendAddressPoolIds: loadBalancerBackendAddressPoolIds.filter((id): id is string => !!id),
    location,
    name: stackConfig.get("name") || stack,
    osDiskSizeGb: stackConfig.getNumber("osDiskSizeGb") ?? 30,
    privateNetworkSecurityGroupId,
    privateSubnetId: privateSubnetIds[0],
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    subscriptionId,
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    vmName: stackConfig.get("vmName"),
    vmSize: stackConfig.get("vmSize") || "Standard_D4as_v6",
  };
};

function generateCustomData(template: string, context: { [key: string]: unknown }): string {
  const env = new Environment([new FileSystemLoader()], { autoescape: false });

  return Buffer.from(env.render(template, context)).toString("base64");
}

async function getDiskId(reference: string, index: number): Promise<string> {
  const [stackDisks] = await requireOutputs<[{ id: string }[]]>(reference, ["disks"]);

  if (index >= stackDisks.length) {
    throw new Error(`disks: disk #${index} not found in ${reference}`);
  }

  return stackDisks[index].id;
}

function loadUserKeys(username: string, sshKeysDir: string): string[] {
  return fs
    .readdirSync(sshKeysDir)
    .filter(
      (file) =>
        file.endsWith(".pub") &&
        (file === `${username}.pub` || file.startsWith(`${username}@`) || file.startsWith(`${username}-`)),
    )
    .map((file) => fs.readFileSync(path.join(sshKeysDir, file), "utf-8").trim());
}

function parseNetbirdUrl(url: string): { scheme: string; host: string } {
  const parsed = new URL(url);
  const defaultPort = parsed.protocol === "https:" ? "443" : "80";

  return { scheme: parsed.protocol.replace(":", ""), host: `${parsed.hostname}:${parsed.port || defaultPort}` };
}

const SELF_MANAGED_BACKEND_ORGANIZATION = "organization";

const stackReferences: { [stackName: string]: StackReference } = {};

function getValue<T>(outputDetails: StackReferenceOutputDetails, outputName: string): T {
  const value = outputDetails.value ?? outputDetails.secretValue;

  if (value === undefined) {
    throw new Error(`${outputName} has no value`);
  }

  return value;
}

// Reads the outputs a reference setting names, or undefined when the setting is not set.
async function getOutputs<T extends unknown[]>(
  reference: string | undefined,
  defaultOutputNames: string[],
): Promise<T | undefined> {
  return reference ? requireOutputs<T>(reference, defaultOutputNames) : undefined;
}

// Reads the outputs of `[<organization>/]<project>[/<stack>][:<output>[,<output>...]]`. The outputs
// from position `requiredCount` on may be missing, and are then undefined.
async function requireOutputs<T extends unknown[]>(
  reference: string,
  defaultOutputNames: string[],
  requiredCount = defaultOutputNames.length,
): Promise<T> {
  const [stackPath, outputNamesSetting] = reference.split(":");
  const outputNames = outputNamesSetting ? outputNamesSetting.split(",") : defaultOutputNames;
  const stackName = toStackName(stackPath);

  stackReferences[stackName] ??= new StackReference(stackName);

  return (await Promise.all(
    outputNames.map(async (outputName, index) => {
      const outputDetails = await stackReferences[stackName].getOutputDetails(outputName);

      return index < requiredCount
        ? getValue(outputDetails, `${stackName}:${outputName}`)
        : (outputDetails.value ?? outputDetails.secretValue);
    }),
  )) as T;
}

function toStackName(stackPath: string): string {
  const organization = getOrganization();
  const parts = stackPath.split("/");

  switch (parts.length) {
    case 1:
      return `${organization}/${stackPath}/${getStack()}`;
    case 2:
      return organization === SELF_MANAGED_BACKEND_ORGANIZATION
        ? `${organization}/${stackPath}`
        : `${stackPath}/${getStack()}`;
    case 3:
      return stackPath;
    default:
      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);
  }
}
