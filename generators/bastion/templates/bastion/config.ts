import * as fs from "fs";
import * as path from "path";

import { Config, getOrganization, getProject, getStack, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";
import { Environment, FileSystemLoader } from "nunjucks";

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

export const getConfig = async () => {
  const stackConfig = new Config();
  const stack = getStack();

  const prefix = getProject().split("-")[0];
  const defaultReference = (project: string) => `${getOrganization()}/${prefix}-${project}/${stack}`;

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ??
    (await getOutputs<[string]>(stackConfig.get("resourceGroupStack"), ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  const [location, publicSubnetIds, publicNetworkSecurityGroupId, vnetSshPort] = await requireOutputs<
    [string, string[], string, number]
  >(stackConfig.get("vnetStack") ?? defaultReference("vnet"), [
    "location",
    "publicSubnetIds",
    "publicNetworkSecurityGroupId",
    "sshPort",
  ]);

  // The ssh-keys folder is next to the project's folder, as for the projects of the swarm.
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
  ];

  const smtp = {
    from: stackConfig.require("smtpFrom"),
    host: stackConfig.require("smtpHost"),
    port: stackConfig.getNumber("smtpPort") ?? 465,
    user: stackConfig.require("smtpUser"),
  };

  const alertEmail = stackConfig.require("alertEmail");
  const cloudInitTemplate = stackConfig.get("cloudInitTemplate") || "./nunjucks/cloud-init.ubuntu.njx";
  const sshPort = stackConfig.getNumber("sshPort") ?? vnetSshPort;

  // Secret, because it holds the SMTP password.
  const customData = stackConfig.requireSecret("smtpPassword").apply((smtpPassword) =>
    generateCustomData(cloudInitTemplate, {
      alertEmail,
      groups,
      smtp: { ...smtp, password: smtpPassword },
      sshPort,
      users,
    }),
  );

  return {
    customData,
    imageOffer: stackConfig.get("imageOffer") || "ubuntu-26_04-lts",
    imagePublisher: stackConfig.get("imagePublisher") || "Canonical",
    imageSku: stackConfig.get("imageSku") || "server",
    imageVersion: stackConfig.get("imageVersion") || "latest",
    location,
    name: stackConfig.get("name") || stack,
    protect: stackConfig.getBoolean("protect"),
    publicNetworkSecurityGroupId,
    publicSubnetId: publicSubnetIds[0],
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    sshPort,
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    vmName: stackConfig.get("vmName"),
    vmSize: stackConfig.get("vmSize") || "Standard_F1als_v7",
  };
};

function generateCustomData(template: string, context: { [key: string]: unknown }): string {
  const env = new Environment([new FileSystemLoader()], { autoescape: false });

  return Buffer.from(env.render(template, context)).toString("base64");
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
