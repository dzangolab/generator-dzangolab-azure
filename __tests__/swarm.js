import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

import { afterEach, beforeEach, describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const swarmPath = fileURLToPath(new URL("../generators/swarm/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: SwarmGenerator, SWARM_PROJECTS } = await import("../generators/swarm/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");
const { toBackend } = await import("../generators/pulumi/index.js");

const answers = {
  folderName: "Other",
  location: "germanywestcentral",
  otherFolderName: "azure",
  projectName: "acme-swarm",
  provisionManagers: true,
  provisionWorkers: true,
  stackName: "staging",
};

const ALL_PROJECTS = [
  "resource-group",
  "vnet",
  "static-ip",
  "disks",
  "nfs",
  "key-vault",
  "secrets",
  "load-balancer",
  "swarm-leader",
  "managers",
  "workers",
  "ansible",
];

// The secrets project's timestamp is the time of generation: only Date is faked, Yeoman needs the real timers.
const fakeDateOnly = () =>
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
    .setSystemTime(new Date("2026-12-14T12:00:00Z"));

const runDirectly = (overrides = {}) =>
  helpers.run(SwarmGenerator, { resolved: swarmPath }).withAnswers({ ...answers, ...overrides });

const askedNames = (result) => result.askedQuestions.map((question) => question.name);

const listFiles = (folder) =>
  readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(folder, join(entry.parentPath, entry.name)))
    .sort();

const contentsOf = (folder) =>
  Object.fromEntries(listFiles(folder).map((file) => [file, readFileSync(join(folder, file), "utf8")]));

const readGenerated = (result, file) => readFileSync(join(result.cwd, "azure", file), "utf8");

beforeEach(() => {
  fakeDateOnly();
});

afterEach(() => {
  jest.useRealTimers();
});

describe("yo dzangolab-azure:swarm", () => {
  it("asks the common prompts, then whether and how many managers and workers, in the manual's order", async () => {
    const result = await runDirectly();

    expect(askedNames(result)).toEqual([
      "projectName",
      "folderName",
      "otherFolderName",
      "stackName",
      "backendName",
      "adminGroup",
      "provisionManagers",
      "managerCount",
      "provisionWorkers",
      "minCount",
      "maxCount",
      "defaultCount",
      // Then the prompts of the projects themselves: only the resource group has any.
      "location",
      "resourceGroupName",
    ]);
  });

  it("asks how many managers and workers only for those it provisions", async () => {
    const result = await runDirectly({ provisionManagers: false, provisionWorkers: false });

    expect(askedNames(result)).toEqual([
      "projectName",
      "folderName",
      "otherFolderName",
      "stackName",
      "backendName",
      "adminGroup",
      "provisionManagers",
      "provisionWorkers",
      "location",
      "resourceGroupName",
    ]);
  });

  it("proposes the current folder's name and swarm as the project name", async () => {
    const result = await runDirectly({ projectName: undefined });

    result.assertFileContent("azure/README.md", `# ${basename(result.cwd)}-swarm`);
  });

  it("generates every project of the swarm, each in a folder named after its generator, and a readme", async () => {
    const result = await runDirectly();

    const folders = readdirSync(join(result.cwd, "azure"), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);

    expect(folders.sort()).toEqual([...ALL_PROJECTS].sort());
    result.assertFile("azure/README.md");
    for (const project of ALL_PROJECTS.filter((name) => name !== "ansible")) {
      result.assertFile(`azure/${project}/Pulumi.staging.yaml`);
    }
    result.assertFile("azure/ansible/staging/hosts");
  });

  it("generates neither the entra, the Pulumi backend nor the bastion project", async () => {
    const result = await runDirectly();

    result.assertNoFile(["azure/entra/Pulumi.yaml", "azure/pulumi-azure-backend/Pulumi.yaml", "azure/bastion/Pulumi.yaml"]);
  });

  it("generates no managers project, and no workers project, for a swarm without them", async () => {
    const result = await runDirectly({ provisionManagers: false, provisionWorkers: false });

    result.assertNoFile(["azure/managers/Pulumi.yaml", "azure/workers/Pulumi.yaml"]);
    result.assertFile("azure/swarm-leader/Pulumi.yaml");
  });

  it("names each project after the current folder and its generator, so the stack references find them", async () => {
    const result = await runDirectly();
    const prefix = basename(result.cwd);

    for (const project of ALL_PROJECTS.filter((name) => name !== "ansible")) {
      result.assertFileContent(`azure/${project}/Pulumi.yaml`, new RegExp(`^name: ${prefix}-${project}$`, "m"));
    }
    result.assertFileContent("azure/vnet/Pulumi.staging.yaml", `resourceGroupStack: ${prefix}-resource-group`);
  });

  it("writes every stack reference and adminGroups in full when the current folder's name has a hyphen, as azure-test", async () => {
    const parent = mkdtempSync(join(tmpdir(), "swarm-hyphen-"));
    const folder = join(parent, "azure-test");
    const node = ["keyVaultStack: azure-test-key-vault", "loadBalancerStack: azure-test-load-balancer", "vnetStack: azure-test-vnet"];

    try {
      mkdirSync(folder);
      await runDirectly({ provisionManagers: true, provisionWorkers: true }).cd(folder);

      for (const [project, settings] of Object.entries({
        "key-vault": ["adminGroups:\n    - \"azure-test\"\n"],
        "load-balancer": ["staticIpStack: azure-test-static-ip", "vnetStack: azure-test-vnet"],
        managers: node,
        nfs: ["vnetStack: azure-test-vnet"],
        secrets: ["keyVaultStack: azure-test-key-vault"],
        "static-ip": ["vnetStack: azure-test-vnet"],
        "swarm-leader": node,
        workers: node,
      })) {
        const config = readFileSync(join(folder, "azure", project, "Pulumi.staging.yaml"), "utf8");

        for (const setting of [...settings, "resourceGroupStack: azure-test-resource-group"]) {
          expect(config).toContain(`  azure-test-${project}:${setting}`);
        }
      }
    } finally {
      rmSync(parent, { force: true, recursive: true });
    }
  });

  describe(".env.example", () => {
    it("makes the backend's names as the backend's defaults do, with the 24-character limits", () => {
      expect(toBackend("azure-test-swarm")).toEqual({
        containerName: "azure-test-swarm",
        keyName: "azure-test-swarm-backend-key",
        storageAccountName: "azuretestswarm",
        vaultName: "azure-test-swarm",
      });
      expect(toBackend("Production-EU-west-environment")).toMatchObject({
        storageAccountName: "productioneuwestenvironm",
        vaultName: "Production-EU-west-envir",
      });
    });

    it("writes the backend's variables in .env.example in each project, and none at the top of the swarm's folder", async () => {
      const result = await runDirectly().withOptions({ backendName: "azure-test-swarm" });

      for (const project of ALL_PROJECTS) {
        result.assertEqualsFileContent(
          `azure/${project}/.env.example`,
          [
            "# Optional. Copy to .env here, or once in a parent folder of the projects that share this backend.",
            "AZURE_STORAGE_ACCOUNT=azuretestswarm",
            "PULUMI_BACKEND_URL=azblob://azure-test-swarm",
            "PULUMI_SECRETS_PROVIDER=azurekeyvault://azure-test-swarm.vault.azure.net/keys/azure-test-swarm-backend-key",
            "AZURE_KEYVAULT_AUTH_VIA_CLI=true",
            "",
            "PULUMI_CONFIG_PASSPHRASE=",
            "",
          ].join("\n"),
        );
      }
      result.assertNoFile(["azure/.env.example", "azure/.envrc.example", "azure/.envrc", "azure/.gitignore"]);
    });

    it("uses the stack name as the backend's name by default", async () => {
      const result = await runDirectly();

      result.assertFileContent("azure/vnet/.env.example", "PULUMI_BACKEND_URL=azblob://staging");
    });

    it("writes it in a project generated on its own too", async () => {
      const entraPath = fileURLToPath(new URL("../generators/entra/index.js", import.meta.url));
      const result = await helpers
        .run(entraPath)
        .withAnswers({ folderName: "acme-entra", groupName: "acme", projectName: "acme-entra", stackName: "staging" });

      result.assertFileContent("acme-entra/.env.example", "PULUMI_BACKEND_URL=azblob://staging");
    });

    it("uses the backend name typed at the prompt, for the swarm and through the menu", async () => {
      const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));
      const vnetAnswers = { folderName: "vnet", generatorName: "vnet", projectName: "acme-vnet", stackName: "staging" };
      const swarm = await runDirectly({ backendName: "acme-backend" });
      const vnet = await helpers.run(appPath).withAnswers({ ...vnetAnswers, backendName: "acme-backend" });

      swarm.assertFileContent("azure/vnet/.env.example", "PULUMI_BACKEND_URL=azblob://acme-backend");
      vnet.assertFileContent("vnet/.env.example", "PULUMI_BACKEND_URL=azblob://acme-backend");
    });

    it("creates the stack with the backend's key in each project's readme", async () => {
      const result = await runDirectly();

      for (const project of ALL_PROJECTS.filter((name) => name !== "ansible")) {
        result.assertFileContent(
          `azure/${project}/README.md`,
          'pulumi stack init --secrets-provider="$PULUMI_SECRETS_PROVIDER" staging',
        );
      }
    });

    it("tells, in the readme, to copy .env.example, then to create each stack with the backend's key", async () => {
      const result = await runDirectly().withOptions({ backendName: "azure-test-swarm" });

      result.assertFileContent("azure/README.md", "made from the name of the Pulumi backend, `azure-test-swarm`");
      result.assertFileContent("azure/README.md", 'pulumi stack init --secrets-provider="$PULUMI_SECRETS_PROVIDER" staging');
    });
  });

  it("turns the internal load balancer on with managers or workers, and off without both", async () => {
    for (const [provisionManagers, provisionWorkers, enabled] of [
      [true, true, "true"],
      [true, false, "true"],
      [false, true, "true"],
      [false, false, "false"],
    ]) {
      const result = await runDirectly({ provisionManagers, provisionWorkers });

      result.assertFileContent(
        "azure/load-balancer/Pulumi.staging.yaml",
        `${basename(result.cwd)}-load-balancer:enableInternalLb: "${enabled}"`,
      );
    }
  });

  it("asks once for the admins' group, and passes it on to the key vault and the readme", async () => {
    const result = await runDirectly({ adminGroup: "acme-users" });

    expect(askedNames(result).filter((name) => name === "adminGroup")).toHaveLength(1);
    result.assertFileContent("azure/key-vault/Pulumi.staging.yaml", 'adminGroups:\n    - "acme-users"\n');
    result.assertFileContent("azure/README.md", "The Entra group `acme-users`");
  });

  it("passes the number of managers and workers on to their projects", async () => {
    const result = await runDirectly({ defaultCount: 4, managerCount: 5, maxCount: 10, minCount: 2 });
    const prefix = basename(result.cwd);

    result.assertFileContent("azure/managers/Pulumi.staging.yaml", `${prefix}-managers:minCount: 5`);
    result.assertFileContent("azure/managers/Pulumi.staging.yaml", `${prefix}-managers:maxCount: 5`);
    result.assertFileContent("azure/workers/Pulumi.staging.yaml", `${prefix}-workers:minCount: 2`);
    result.assertFileContent("azure/workers/Pulumi.staging.yaml", `${prefix}-workers:maxCount: 10`);
    result.assertFileContent("azure/workers/Pulumi.staging.yaml", `${prefix}-workers:defaultCount: 4`);
  });

  it("takes its answers from options, without asking them again", async () => {
    const result = await runDirectly().withOptions({
      adminGroup: "acme-users",
      defaultCount: "3",
      folderName: "azure",
      managerCount: "3",
      maxCount: "8",
      minCount: "3",
      projectName: "acme-swarm",
      provisionManagers: "true",
      provisionWorkers: "false",
      backendName: "acme-backend",
      stackName: "staging",
    });

    expect(askedNames(result)).toEqual(["location", "resourceGroupName"]);
    result.assertFile("azure/managers/Pulumi.yaml");
    result.assertNoFile("azure/workers/Pulumi.yaml");
  });

  it("refuses a provisionManagers or provisionWorkers option that is neither true nor false", async () => {
    await expect(runDirectly().withOptions({ provisionManagers: "no" })).rejects.toThrow(
      'provisionManagers must be true or false, not "no"',
    );
    await expect(runDirectly().withOptions({ provisionWorkers: "yes" })).rejects.toThrow(
      'provisionWorkers must be true or false, not "yes"',
    );
  });

  it("refuses counts given as options that the workers generator would refuse", async () => {
    await expect(runDirectly().withOptions({ maxCount: "2", minCount: "3" })).rejects.toThrow(
      "Maximum number of workers? Type a whole number, at least the minimum, 3",
    );
    await expect(runDirectly().withOptions({ managerCount: "-1" })).rejects.toThrow(
      "How many managers? Type a whole number, 0 or more",
    );
  });

  it("points the sshd playbook to the managers project, or to the swarm leader without managers", async () => {
    const withManagers = await runDirectly();
    const withoutManagers = await runDirectly({ provisionManagers: false });

    withManagers.assertFileContent("azure/ansible/staging/plays/sshd.yml", "/../../../managers/nunjucks/sshd_config.njk");
    withoutManagers.assertFileContent(
      "azure/ansible/staging/plays/sshd.yml",
      "/../../../swarm-leader/nunjucks/sshd_config.njk",
    );
  });

  it("generates each project as its own generator does, given the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "swarm-same-"));

    try {
      await runDirectly().cd(folder);

      const prefix = basename(folder);
      const commonAnswers = { location: answers.location, stackName: "staging" };
      const projectOptions = {
        ansible: { managersFolder: "managers" },
        "load-balancer": { enableInternalLb: true },
        managers: { managerCount: 3 },
        workers: { defaultCount: 3, maxCount: 8, minCount: 3 },
      };

      for (const { Generator: ProjectGenerator, name } of SWARM_PROJECTS) {
        await helpers
          .run(ProjectGenerator, { resolved: fileURLToPath(new URL(`../generators/${name}/index.js`, import.meta.url)) })
          .cd(folder)
          .withOptions(projectOptions[name] ?? {})
          .withAnswers({ ...commonAnswers, folderName: name, projectName: `${prefix}-${name}` });

        const inTheSwarm = contentsOf(join(folder, "azure", name));

        expect(Object.keys(inTheSwarm).length).toBeGreaterThan(0);
        expect(inTheSwarm).toEqual(contentsOf(join(folder, name)));
      }
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "swarm-rerun-"));

    try {
      await runDirectly().cd(folder);
      const first = contentsOf(join(folder, "azure"));

      await runDirectly().cd(folder);

      expect(contentsOf(join(folder, "azure"))).toEqual(first);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes a readme listing the projects in the order of pulumi up, and what the swarm needs first", async () => {
    const result = await runDirectly();
    const readme = readGenerated(result, "README.md");

    const listed = [...readme.matchAll(/^\| [^|]+ \| \[([a-z-]+)\]\(/gm)].map((match) => match[1]);

    expect(listed).toEqual(ALL_PROJECTS);
    expect(readme).toContain("The Entra group whose members run `pulumi up`.");
    expect(readme).toContain("A Pulumi backend, to store the state of the projects.");
    expect(readme).toContain(`\`${basename(result.cwd)}-resource-group\``);
    expect(readme).toContain("3. Destroy the original leader.");
    expect(readme).toContain("4. Provision the workers, with the workers project.");
  });

  it("lists only the projects it generated in the readme, and numbers the nodes accordingly", async () => {
    const result = await runDirectly({ provisionManagers: false });
    const readme = readGenerated(result, "README.md");

    expect(readme).not.toContain("[managers](managers)");
    expect(readme).not.toContain("Destroy the original leader.");
    expect(readme).toContain("2. Provision the workers, with the workers project.");
    expect(readme).toContain("an internal load balancer, through which nodes join the swarm");

    const noNodes = readGenerated(await runDirectly({ provisionManagers: false, provisionWorkers: false }), "README.md");

    expect(noNodes).not.toContain("an internal load balancer, through which nodes join the swarm");
  });
});

describe("yo dzangolab-azure, choosing swarm", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "swarm" });

  it("lists it as swarm, first in the Docker group", () => {
    const docker = MENU_ENTRIES.filter((entry) => entry.group === "Docker");

    expect(docker[0]).toMatchObject({ Generator: SwarmGenerator, name: "swarm", path: "../swarm/index.js", value: "swarm" });
  });

  it("asks the menu and the common prompts once, then its own and the resource group's", async () => {
    const result = await runThroughTheMenu();

    expect(askedNames(result)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "otherFolderName",
      "stackName",
      "backendName",
      "adminGroup",
      "provisionManagers",
      "managerCount",
      "provisionWorkers",
      "minCount",
      "maxCount",
      "defaultCount",
      "location",
      "resourceGroupName",
    ]);
  });

  it("generates the same projects as a direct run, given the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "swarm-menu-"));

    try {
      await runThroughTheMenu().cd(folder);
      const throughTheMenu = contentsOf(join(folder, "azure"));

      rmSync(join(folder, "azure"), { force: true, recursive: true });
      await runDirectly().cd(folder);

      expect(contentsOf(join(folder, "azure"))).toEqual(throughTheMenu);
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });
});
