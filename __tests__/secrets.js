import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

const secretsPath = fileURLToPath(new URL("../generators/secrets/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: SecretsGenerator, toTimestamp } = await import("../generators/secrets/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-secrets",
  projectName: "acme-secrets",
  stackName: "staging",
};

// The time of generation, which the stack config's timestamp is made from.
const NOW = new Date("2026-12-06T12:00:00Z");

// Only Date is faked: Yeoman needs the real timers to run.
const fakeDateOnly = (now) =>
  jest
    .useFakeTimers({
      doNotFake: [
        "hrtime",
        "nextTick",
        "performance",
        "queueMicrotask",
        "setImmediate",
        "clearImmediate",
        "setInterval",
        "clearInterval",
        "setTimeout",
        "clearTimeout",
      ],
    })
    .setSystemTime(now);

const runDirectly = (overrides = {}) =>
  helpers.run(SecretsGenerator, { resolved: secretsPath }).withAnswers({ ...answers, ...overrides });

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
  "keyVaultStack",
  "passwordLength",
  "passwords",
  "protect",
  "resourceGroupName",
  "resourceGroupStack",
  "retainOnDelete",
  "secrets",
  "tags",
  "timestamp",
];

const PASSWORD_RULES = [
  "length",
  "lower",
  "minLower",
  "minNumeric",
  "minSpecial",
  "minUpper",
  "numeric",
  "overrideSpecial",
  "special",
  "upper",
];

const STACK_OUTPUTS = ["passwords", "secrets"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-secrets", file), "utf8");

const tableKeys = (markdown, heading) => {
  const section = markdown.slice(markdown.indexOf(heading));
  const table = section.slice(0, section.indexOf("\n\n", section.indexOf("|")));

  return [...table.matchAll(/^\| `(\w+)` \|/gm)].map(([, key]) => key);
};

beforeEach(() => fakeDateOnly(NOW));
afterEach(() => jest.useRealTimers());

describe("toTimestamp", () => {
  it("writes the date and time as YYYYMMDDHHmm, in UTC", () => {
    expect(toTimestamp(new Date("2026-12-06T09:05:59Z"))).toBe("202612060905");
  });
});

describe("yo dzangolab-azure:secrets", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("generates the Pulumi project in the chosen folder, with the stack config named after the stack", async () => {
    const result = await runDirectly();

    result.assertFile(GENERATED_FILES.map((file) => `acme-secrets/${file}`));
    result.assertNoFile("acme-secrets/Pulumi.stack.yaml");
  });

  it("names the Pulumi project and the npm package after the project, without naming Dzango's production", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-secrets/Pulumi.yaml", /^name: acme-secrets$/m);
    result.assertFileContent("acme-secrets/Pulumi.yaml", /^description: Azure Key Vault secrets$/m);
    result.assertNoFileContent("acme-secrets/Pulumi.yaml", /dzango|production/i);
    result.assertJsonFileContent("acme-secrets/package.json", { main: "index.ts", name: "acme-secrets" });
  });

  it("proposes the current folder's name and secrets as the project name", async () => {
    const result = await runDirectly({ folderName: "secrets", projectName: undefined });

    result.assertFileContent("secrets/Pulumi.yaml", `name: ${basename(result.cwd)}-secrets`);
  });

  it("writes the stack config with only the Traefik dashboard password, and the time of generation as timestamp", async () => {
    const result = await runDirectly();

    result.assertEqualsFileContent(
      "acme-secrets/Pulumi.staging.yaml",
      [
        "config:",
        `  acme-secrets:keyVaultStack: ${basename(result.cwd)}-key-vault`,
        "  acme-secrets:passwords:",
        "    traefik-dashboard-password:",
        "      special: false",
        '  acme-secrets:protect: "true"',
        `  acme-secrets:resourceGroupStack: ${basename(result.cwd)}-resource-group`,
        '  acme-secrets:retainOnDelete: "true"',
        "  acme-secrets:tags:",
        "    env: staging",
        '  acme-secrets:timestamp: "202612061200"',
        "",
      ].join("\n"),
    );
  });

  it("generates into a folder that already exists, and keeps the files already there", async () => {
    const result = await runDirectly().withFiles({ "acme-secrets/notes.md": "kept" });

    result.assertFileContent("acme-secrets/notes.md", "kept");
    result.assertFile("acme-secrets/index.ts");
  });

  it("writes a new timestamp when run again later, and the same content in every other file", async () => {
    const folder = mkdtempSync(join(tmpdir(), "secrets-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(GENERATED_FILES.map((file) => [file, readFileSync(join(folder, "acme-secrets", file), "utf8")]));

    try {
      await runDirectly().cd(folder);
      const firstContents = contentsByFile();

      fakeDateOnly(new Date("2026-12-07T08:30:00Z"));
      await runDirectly().cd(folder);
      const { "Pulumi.staging.yaml": stackConfig, ...otherContents } = contentsByFile();
      const { "Pulumi.staging.yaml": firstStackConfig, ...firstOtherContents } = firstContents;

      expect(otherContents).toEqual(firstOtherContents);
      expect(stackConfig).toBe(firstStackConfig.replace('"202612061200"', '"202612070830"'));
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the base generator's versions into package.json, with @pulumi/random for the passwords", async () => {
    const result = await runDirectly();
    const { versions } = result.generator.options;

    result.assertJsonFileContent("acme-secrets/package.json", {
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
      'passwordLength: stackConfig.getNumber("passwordLength") ?? 36,',
      'const passwords = stackConfig.requireObject<Passwords>("passwords");',
      'protect: stackConfig.getBoolean("protect"),',
      'retainOnDelete: stackConfig.getBoolean("retainOnDelete"),',
      'secrets: stackConfig.getSecretObject<{ [name: string]: string }>("secrets") ?? output<{ [name: string]: string }>({}),',
      'tags: stackConfig.getObject<{ [key: string]: string }>("tags"),',
      'timestamp: stackConfig.require("timestamp"),',
    ]) {
      result.assertFileContent("acme-secrets/config.ts", line);
    }
  });

  it("accepts every password rule of the manual", async () => {
    const result = await runDirectly();
    const configTs = readGenerated(result, "config.ts");
    const constraints = configTs.slice(configTs.indexOf("type Constraints"), configTs.indexOf("};"));

    expect([...constraints.matchAll(/^ {2}(\w+)\?:/gm)].map(([, rule]) => rule)).toEqual(PASSWORD_RULES);
  });

  it("takes resourceGroupName first, then the resourceGroupName output of resourceGroupStack, and fails without both", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-secrets/config.ts",
      'stackConfig.get("resourceGroupName") ?? (await getOutputs("resourceGroupStack", ["resourceGroupName"]))?.[0];',
    );
    result.assertFileContent(
      "acme-secrets/config.ts",
      '"Set resourceGroupName, or resourceGroupStack to the stack of the resource group project"',
    );
  });

  it("reads the vaultName output of keyVaultStack, by default <organization>/<prefix>-key-vault/<stack>", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-secrets/config.ts",
      'const keyVaultStack = `${getOrganization()}/${getProject().split("-")[0]}-key-vault/${getStack()}`;',
    );
    result.assertFileContent(
      "acme-secrets/config.ts",
      'const [vaultName] = await getOutputs("keyVaultStack", ["vaultName"], keyVaultStack);',
    );
    result.assertFileContent("acme-secrets/config.ts", "const reference = new Config().get(settingName) ?? defaultReference;");
  });

  it("fails when a name is in both passwords and secrets", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-secrets/config.ts", "const namesInBoth = secretNames.filter((name) => name in passwords);");
    result.assertFileContent(
      "acme-secrets/config.ts",
      "throw new Error(`A secret can't be in both passwords and secrets: ${namesInBoth.join(\", \")}`);",
    );
  });

  it("refuses a stack reference that is not [<organization>/]<project>[/<stack>]", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-secrets/config.ts",
      "default:\n      throw new Error(`${stackPath} is not [<organization>/]<project>[/<stack>]`);",
    );
  });

  it("reads a referenced output whether it is a secret or not", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-secrets/config.ts", "const value = outputDetails.value ?? outputDetails.secretValue;");
  });

  it("names each secret in Azure exactly after its key, in the key vault, with the tags", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-secrets/index.ts",
      [
        "    new Secret(",
        "      name,",
        "      {",
        "        properties: { value },",
        "        resourceGroupName: config.resourceGroupName,",
        "        secretName: name,",
        "        tags: config.tags,",
        "        vaultName: config.vaultName,",
        "      },",
        "      options",
        "    );",
      ].join("\n"),
    );
  });

  it("stores a given value, and a random password kept until timestamp changes, with passwordLength unless the rules set a length", async () => {
    const result = await runDirectly();

    result.assertFileContent(
      "acme-secrets/index.ts",
      "secrets[name] = createSecret(name, config.secrets.apply((values) => values[name])).id;",
    );
    result.assertFileContent(
      "acme-secrets/index.ts",
      [
        "        keepers: { timestamp: config.timestamp },",
        "        length: config.passwordLength,",
        "        ...constraints,",
      ].join("\n"),
    );
    result.assertFileContent("acme-secrets/index.ts", "secrets[name] = createSecret(name, password.result).id;");
  });

  it("protects and retains every resource, the random passwords included", async () => {
    const result = await runDirectly();
    const indexTs = readGenerated(result, "index.ts");

    expect(indexTs.match(/^ {6}options\n/gm)).toHaveLength(2);
    result.assertFileContent("acme-secrets/index.ts", "protect: config.protect,\n    retainOnDelete: config.retainOnDelete,");
  });

  it("returns the two stack outputs of the manual", async () => {
    const result = await runDirectly();

    result.assertFileContent("acme-secrets/index.ts", "return { passwords, secrets };");
  });

  it("documents the settings, the password rules and the stack outputs of the manual in the generated README", async () => {
    const result = await runDirectly();
    const readme = readGenerated(result, "README.md");

    expect(tableKeys(readme, "## Settings")).toEqual(SETTINGS);
    expect(tableKeys(readme, "### Passwords")).toEqual(PASSWORD_RULES);
    expect(tableKeys(readme, "## Stack outputs")).toEqual(STACK_OUTPUTS);

    result.assertFileContent("acme-secrets/README.md", "| `keyVaultStack` | string | `<organization>/<prefix>-key-vault/<stack>` |");
    result.assertFileContent("acme-secrets/README.md", "| `passwordLength` | number | `36` |");
    result.assertFileContent("acme-secrets/README.md", "pulumi config set --secret --path 'secrets.smtp-password' '<value>'");
    result.assertFileContent("acme-secrets/README.md", "When Yeoman asks to overwrite `Pulumi.staging.yaml`, keep it, or keep its `timestamp`.");
    result.assertFileContent("acme-secrets/README.md", `refers to the project \`${basename(result.cwd)}-resource-group\``);
  });
});

describe("yo dzangolab-azure, choosing secrets", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "secrets" });

  it("offers secrets in the Other group", async () => {
    const { MENU_ENTRIES } = await import("../generators/app/menu.js");

    expect(MENU_ENTRIES).toContainEqual(
      expect.objectContaining({ Generator: SecretsGenerator, group: "Other", name: "secrets", value: "secrets" }),
    );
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
          file.split("acme-secrets/")[1],
          contents.replaceAll(basename(result.cwd), "<folder>"),
        ]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
