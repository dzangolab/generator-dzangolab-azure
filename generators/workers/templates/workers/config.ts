import * as fs from "fs";
import * as path from "path";

import { getClientConfig } from "@pulumi/azure-native/authorization";
import { Config, getOrganization, getProject, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";
import { Environment, FileSystemLoader } from "nunjucks";

interface DiskConfigEntry {
  id?: string;
  stack?: string;
  index?: number;
  mountPath: string;
  type?: string;
}

interface GroupConfig {
  name: string;
  ssh: boolean;
  sudo: boolean;
}

interface UserConfig {
  name: string;
  groups?: string;
}

export interface User {
  name: string;
  groups: string;
  "ssh-keys": string[];
}

function loadUserKeys(username: string, sshKeysDir: string): string[] {
  return fs
    .readdirSync(sshKeysDir)
    .filter(
      (f) =>
        f.endsWith(".pub") &&
        (f === `${username}.pub` ||
          f.startsWith(`${username}@`) ||
          f.startsWith(`${username}-`)),
    )
    .map((f) => fs.readFileSync(path.join(sshKeysDir, f), "utf-8").trim());
}

function generateCustomData(
  template: string,
  context: { [key: string]: any },
): string {
  const env = new Environment([new FileSystemLoader()], { autoescape: false });
  const raw = env.render(template, context);
  return Buffer.from(raw).toString("base64");
}

export const getConfig = async () => {
  const stackConfig = new Config();
  const { subscriptionId } = await getClientConfig();

  // The swarm's prefix, for the host names: the project's name without its own suffix, as `acme` in `acme-workers`.
  const prefix = getProject().replace(/-workers$/, "");

  const minCount = stackConfig.getNumber("minCount") ?? 3;
  const maxCount = stackConfig.getNumber("maxCount") ?? 8;
  const defaultCount = stackConfig.getNumber("defaultCount") ?? minCount;

  if (minCount > maxCount || defaultCount < minCount || defaultCount > maxCount) {
    throw new Error(
      `defaultCount (${defaultCount}) must lie between minCount (${minCount}) and maxCount (${maxCount})`,
    );
  }

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ??
    (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const [location, privateNsgId, privateSubnetIds, sshPortOutput] = (await getOutputs<any>(
    "vnetStack",
    ["location", "privateNetworkSecurityGroupId", "privateSubnetIds", "sshPort"],
    stackConfig.require("vnetStack"),
  ))!;

  const [keyVaultId, keyVaultName] = (await getOutputs("keyVaultStack", ["id", "vaultName"], stackConfig.require("keyVaultStack")))!;

  let lbBackendPoolId: string;
  let internalLbBackendPoolId: string;
  let internalLbPrivateIp: string;

  try {
    [lbBackendPoolId, internalLbBackendPoolId, internalLbPrivateIp] = (await getOutputs(
      "loadBalancerStack",
      ["backendAddressPoolId", "internalLbBackendAddressPoolId", "internalLbPrivateIp"],
      stackConfig.require("loadBalancerStack"),
    ))!;
  } catch (error) {
    throw new Error(
      `${(error as Error).message}. The workers need the internal load balancer: set enableInternalLb to true ` +
        "in the load balancer project, and run pulumi up there first",
    );
  }

  const diskConfigs: DiskConfigEntry[] = stackConfig.getObject<DiskConfigEntry[]>("disks") ?? [];

  const disks: {
    id: string;
    mountPath: string;
    type: string;
    lun: number;
  }[] = [];
  const diskKeys = new Set<string>();
  const nfsDisks: { source: string; mountPath: string }[] = [];
  const mountPaths = new Set<string>();

  for (const disk of diskConfigs) {
    if (!disk.id && !disk.stack) {
      throw new Error(
        `disks entry for "${disk.mountPath}": either id or stack must be specified`,
      );
    }

    if (mountPaths.has(disk.mountPath)) {
      console.warn(`disks: duplicate mount path "${disk.mountPath}" — skipping`);
      continue;
    }
    mountPaths.add(disk.mountPath);

    if (disk.type === "nfs") {
      nfsDisks.push({
        source: disk.id ?? (await readOutputs(disk.stack!, ["mountPath"]))[0],
        mountPath: disk.mountPath,
      });
      continue;
    }

    const index = disk.index ?? 0;
    const key = disk.id ?? `${disk.stack}:${index}`;
    if (diskKeys.has(key)) {
      console.warn(`disks: duplicate entry for ${key} — skipping`);
      continue;
    }

    let id = disk.id;

    if (!id) {
      const [stackDisks] = await readOutputs<{ id: string; name: string }[]>(disk.stack!, ["disks"]);

      if (index >= stackDisks.length) {
        console.warn(`disks: disk #${index} not found in ${disk.stack} — skipping`);
        continue;
      }

      id = stackDisks[index].id;
    }

    diskKeys.add(key);
    disks.push({
      id,
      mountPath: disk.mountPath,
      type: disk.type ?? "ext4",
      lun: disks.length,
    });
  }

  const netbirdSetupKey = stackConfig.get("netbirdSetupKey");
  const netbirdManagementUrl = stackConfig.get("netbirdManagementUrl");

  function parseNetbirdUrl(url: string): { scheme: string; host: string } {
    const parsed = new URL(url);
    const defaultPort = parsed.protocol === "https:" ? "443" : "80";
    const host = parsed.hostname + ":" + (parsed.port || defaultPort);
    return { scheme: parsed.protocol.replace(":", ""), host };
  }

  const netbird = netbirdManagementUrl
    ? (() => {
        const { scheme, host } = parseNetbirdUrl(netbirdManagementUrl);
        return { custom: true, managementScheme: scheme, managementHost: host, adminScheme: scheme, adminHost: host };
      })()
    : {
        custom: false,
        managementScheme: "https", managementHost: "api.netbird.io:443",
        adminScheme: "https", adminHost: "app.netbird.io:443",
      };
  const packages = stackConfig.getObject<string[]>("packages") ?? [];
  const swapSize = stackConfig.getNumber("swapSize") ?? 0;
  const swapFile = stackConfig.get("swapFile") ?? "/swapfile";

  const sshPort: number = stackConfig.getNumber("sshPort") ?? sshPortOutput;

  // The ssh-keys folder is next to the project's folder, shared by the projects of the swarm.
  const sshKeysDir = path.resolve(__dirname, "../ssh-keys");

  if (!fs.existsSync(sshKeysDir)) {
    throw new Error(`Put the public SSH keys of the users in ${sshKeysDir}`);
  }

  const userConfigs = stackConfig.requireObject<UserConfig[]>("users");
  const users: User[] = userConfigs.map((u) => ({
    name: u.name,
    groups: u.groups ?? "admins",
    "ssh-keys": loadUserKeys(u.name, sshKeysDir),
  }));

  const groups: GroupConfig[] = stackConfig.getObject<GroupConfig[]>(
    "groups",
  ) ?? [
    { name: "sshusers", ssh: true, sudo: false },
    { name: "admins", ssh: true, sudo: true },
    { name: "data", ssh: false, sudo: false },
  ];

  const smtp = {
    host: stackConfig.require("smtpHost"),
    port: stackConfig.getNumber("smtpPort") ?? 465,
    from: stackConfig.require("smtpFrom"),
    user: stackConfig.require("smtpUser"),
    password: stackConfig.requireSecret("smtpPassword"),
  };
  const alertEmail = stackConfig.require("alertEmail");

  // The SMTP password is a secret, and so is the custom data it is rendered into.
  const customData = smtp.password.apply((password) =>
    generateCustomData(
      stackConfig.get("cloudInitTemplate") ||
        "./nunjucks/cloud-init.ubuntu.njx",
      {
        alertEmail,
        disks,
        groups,
        nfsDisks,
        netbird,
        netbirdSetupKey,
        packages,
        smtp: { ...smtp, password },
        hostnamePrefix: prefix,
        internalLbPrivateIp,
        keyVaultName,
        swapSize,
        swapFile,
        sshPort,
        users,
      },
    ),
  );

  return {
    computerNamePrefix: `${prefix}-worker-`,
    customData,
    defaultCount,
    disks,
    groups,
    imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",
    imagePublisher: stackConfig.get("imagePublisher") || "Canonical",
    imageSku: stackConfig.get("imageSku") || "server",
    imageVersion: stackConfig.get("imageVersion") || "latest",
    internalLbBackendPoolId,
    keyVaultId,
    lbBackendPoolId,
    location: location as string,
    maxCount,
    minCount,
    name: stackConfig.get("name") || getStack(),
    netbird,
    osDiskSizeGb: stackConfig.getNumber("osDiskSizeGb") || 30,
    privateNsgId: privateNsgId as string,
    privateSubnetIds: privateSubnetIds as string[],
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    subscriptionId,
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    users,
    vmScaleSetName: stackConfig.get("vmScaleSetName"),
    vmSize: stackConfig.get("vmSize") || "Standard_B4ms",
  };
};

const SELF_MANAGED_BACKEND_ORGANIZATION = "organization";

const stackReferences: { [stackName: string]: StackReference } = {};

function getValue<T>(outputDetails: StackReferenceOutputDetails, outputName: string): T {
  const value = outputDetails.value ?? outputDetails.secretValue;

  if (value === undefined) {
    throw new Error(`${outputName} has no value`);
  }

  return value;
}

// Reads the outputs of the stack that a reference setting names, or of defaultReference when the setting is not set.
async function getOutputs<T = string>(
  settingName: string,
  defaultOutputNames: string[],
  defaultReference?: string,
): Promise<T[] | undefined> {
  const reference = new Config().get(settingName) ?? defaultReference;

  if (!reference) {
    return undefined;
  }

  return readOutputs<T>(reference, defaultOutputNames);
}

async function readOutputs<T = string>(reference: string, defaultOutputNames: string[]): Promise<T[]> {
  const [stackPath, outputNamesSetting] = reference.split(":");
  const outputNames = outputNamesSetting ? outputNamesSetting.split(",") : defaultOutputNames;
  const stackName = toStackName(stackPath);

  stackReferences[stackName] ??= new StackReference(stackName);

  return Promise.all(
    outputNames.map(async (outputName) =>
      getValue<T>(await stackReferences[stackName].getOutputDetails(outputName), `${stackName}:${outputName}`)
    )
  );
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
