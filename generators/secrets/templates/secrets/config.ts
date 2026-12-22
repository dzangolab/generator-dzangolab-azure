import { Config, getOrganization, getProject, getStack, output, StackReference } from "@pulumi/pulumi";
import type { StackReferenceOutputDetails } from "@pulumi/pulumi";

// See https://www.pulumi.com/registry/packages/random/api-docs/randompassword/#inputs
type Constraints = {
  length?: number;
  lower?: boolean;
  minLower?: number;
  minNumeric?: number;
  minSpecial?: number;
  minUpper?: number;
  numeric?: boolean;
  overrideSpecial?: string;
  special?: boolean;
  upper?: boolean;
};

export type Passwords = { [name: string]: Constraints };

export const getConfig = async () => {
  const stackConfig = new Config();

  const resourceGroupName =
    stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];

  if (!resourceGroupName) {
    throw new Error("Set resourceGroupName, or resourceGroupStack to the stack of the resource group project");
  }

  // <prefix> is the part of this project's name before its first hyphen.
  const keyVaultStack = `${getOrganization()}/${getProject().split("-")[0]}-key-vault/${getStack()}`;
  const [vaultName] = await getOutputs("keyVaultStack", ["vaultName"], keyVaultStack);

  const passwords = stackConfig.requireObject<Passwords>("passwords");
  const secretNames = Object.keys(stackConfig.getObject<{ [name: string]: string }>("secrets") ?? {});

  const namesInBoth = secretNames.filter((name) => name in passwords);

  if (namesInBoth.length > 0) {
    throw new Error(`A secret can't be in both passwords and secrets: ${namesInBoth.join(", ")}`);
  }

  return {
    passwordLength: stackConfig.getNumber("passwordLength") ?? 36,
    passwords,
    protect: stackConfig.getBoolean("protect"),
    resourceGroupName,
    retainOnDelete: stackConfig.getBoolean("retainOnDelete"),
    secretNames,
    secrets: stackConfig.getSecretObject<{ [name: string]: string }>("secrets") ?? output<{ [name: string]: string }>({}),
    tags: stackConfig.getObject<{ [key: string]: string }>("tags"),
    timestamp: stackConfig.require("timestamp"),
    vaultName,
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

async function getOutputs<T = string>(settingName: string, defaultOutputNames: string[]): Promise<T[] | undefined>;
async function getOutputs<T = string>(
  settingName: string,
  defaultOutputNames: string[],
  defaultReference: string
): Promise<T[]>;
async function getOutputs<T = string>(
  settingName: string,
  defaultOutputNames: string[],
  defaultReference?: string
): Promise<T[] | undefined> {
  const reference = new Config().get(settingName) ?? defaultReference;

  if (!reference) {
    return undefined;
  }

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
