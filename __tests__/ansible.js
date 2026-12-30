import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";
import helpers from "yeoman-test";

import { MENU_ENTRIES } from "../generators/app/menu.js";

const ansiblePath = fileURLToPath(new URL("../generators/ansible/index.js", import.meta.url));
const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const { default: AnsibleGenerator } = await import("../generators/ansible/index.js");
const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-ansible",
  projectName: "acme-ansible",
  stackName: "staging",
};

const runDirectly = (overrides = {}, options = {}) =>
  helpers
    .run(AnsibleGenerator, { resolved: ansiblePath })
    .withAnswers({ ...answers, ...overrides })
    .withOptions(options);

const STACK_FILES = [
  "README.md",
  "ansible.cfg",
  "group_vars/all.yml",
  "group_vars/portainer.yml",
  "group_vars/traefik.yml",
  "hosts",
  "justfile",
  "plays/docker.yml",
  "plays/groups.yml",
  "plays/host-services.yml",
  "plays/portainer.yml",
  "plays/ssh-keys.yml",
  "plays/sshd.yml",
  "plays/traefik.yml",
  "requirements.yml",
  "ssh-keys/.gitkeep",
];

const RECIPES = [
  "apt-update",
  "docker",
  "docker-labels",
  "docker-networks",
  "docker-nfs",
  "docker-secrets",
  "host-services",
  "install",
  "portainer",
  "portainer-down",
  "ssh-keys",
  "sshd",
  "traefik",
  "traefik-down",
  "users",
];

const ALLOWED_TARGETS = ["portainer", "swarm", "swarm_managers", "swarm_managers[0]", "swarm_workers", "traefik"];

const PLAYS = ["docker", "groups", "host-services", "portainer", "ssh-keys", "sshd", "traefik"];

const readGenerated = (result, file) => readFileSync(join(result.cwd, "acme-ansible", "staging", file), "utf8");

const recipeNames = (justfile) => [...justfile.matchAll(/^([a-z-]+)(?: \*args)?:$/gm)].map(([, name]) => name);

const playTargets = (play) => [...play.matchAll(/^ {2}hosts: (.+)$/gm)].map(([, hosts]) => hosts);

describe("yo dzangolab-azure:ansible", () => {
  it("asks only the three common prompts", async () => {
    const result = await runDirectly();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["projectName", "folderName", "stackName", "backendName"]);
  });

  it("writes a .gitignore and a sub-folder named after the stack, with no Pulumi files", async () => {
    const result = await runDirectly();

    result.assertFile("acme-ansible/.gitignore");
    result.assertFile(STACK_FILES.map((file) => `acme-ansible/staging/${file}`));
    result.assertNoFile(["acme-ansible/Pulumi.yaml", "acme-ansible/staging/Pulumi.yaml", "acme-ansible/package.json"]);
  });

  it("adds a sibling sub-folder for a second stack", async () => {
    const folder = mkdtempSync(join(tmpdir(), "ansible-stacks-"));

    try {
      await runDirectly().cd(folder);
      await runDirectly({ stackName: "production" }).cd(folder);

      expect(readFileSync(join(folder, "acme-ansible", "staging", "hosts"), "utf8")).toContain("staging-leader");
      expect(readFileSync(join(folder, "acme-ansible", "production", "hosts"), "utf8")).toContain("production-leader");
    } finally {
      rmSync(folder, { force: true, recursive: true });
    }
  });

  it("writes the same content when run again with the same answers", async () => {
    const folder = mkdtempSync(join(tmpdir(), "ansible-rerun-"));
    const contentsByFile = () =>
      Object.fromEntries(
        STACK_FILES.map((file) => [file, readFileSync(join(folder, "acme-ansible", "staging", file), "utf8")]),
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

  it("ignores the .env files, the installed roles, the retry files and the vault password files", async () => {
    const result = await runDirectly();

    for (const line of [".env*", "!.env.example", "*/roles/", ".ansible-retry/", "*.retry", ".vault_pass*"]) {
      result.assertFileContent("acme-ansible/.gitignore", line);
    }
  });

  it("writes the manual's Ansible settings", async () => {
    const result = await runDirectly();

    expect(readGenerated(result, "ansible.cfg")).toBe(
      [
        "[defaults]",
        "host_key_auto_add = True",
        "host_key_checking = False",
        "inventory = ./hosts",
        "pipelining = True",
        "retry_files_save_path = ./.ansible-retry",
        "roles_path = ./roles",
        "",
      ].join("\n"),
    );
  });

  it("writes the inventory: the original leader as an SSH alias, and an example line for managers and workers", async () => {
    const hosts = readGenerated(await runDirectly(), "hosts");

    expect(hosts).toContain("[swarm:children]\nswarm_managers\nswarm_workers\n");
    expect(hosts).toContain("[swarm_managers]\n");
    expect(hosts).toContain("\nswarm_leader ansible_host=staging-leader\n");
    expect(hosts).toContain("# staging-manager-1 ansible_host=staging-manager-1\n");
    expect(hosts).toContain("[swarm_workers]\n");
    expect(hosts).toContain("# staging-worker-1 ansible_host=staging-worker-1\n");
    expect(hosts).toContain("[portainer]\n");
    expect(hosts).toContain("[traefik]\n");
    expect(hosts).toContain("ansible_python_interpreter=/usr/bin/python3");
    expect(hosts).not.toMatch(/\d+\.\d+\.\d+\.\d+|netbird/i);
  });

  it("builds the portainer and traefik groups from the first manager, on every run and with any tag", async () => {
    const groups = readGenerated(await runDirectly(), "plays/groups.yml");

    expect(playTargets(groups)).toEqual(["swarm_managers[0]"]);
    expect(groups).toContain("- always");
    expect(groups).toContain("ansible.builtin.group_by");
    expect(groups).toMatch(/- portainer\n\s+- traefik/);
  });

  it("pins the collections and the role to a version", async () => {
    const requirements = readGenerated(await runDirectly(), "requirements.yml");

    expect(requirements).toContain('- name: dzangolab.devops\n    version: "0.2.0"');
    expect(requirements).toContain('- name: dzangolab.docker\n    version: "2.0.0"');
    expect(requirements).toContain("version: 965dbcf35e596c0e8784ab8adf636ae3e3139da9");
    expect(requirements).not.toContain("master");
  });

  it("writes the manual's recipes, after `default`, which lists them", async () => {
    const justfile = readGenerated(await runDirectly(), "justfile");

    expect(recipeNames(justfile)).toEqual(["default", ...RECIPES]);
    expect(justfile).toContain("default:\n    @just --list\n");
    expect(justfile).toContain('docker-secrets *args:\n    ansible-playbook plays/docker.yml --tags "secrets" {{args}}');
    expect(justfile).toContain("ssh-keys *args:\n    ansible-playbook plays/ssh-keys.yml {{args}}");
    expect(justfile).toContain("users *args:\n    ansible-playbook dzangolab.devops.users {{args}}");
    expect(justfile).not.toContain("-vvvv");
  });

  it("passes extra arguments on to ansible-playbook in every recipe that runs a playbook", async () => {
    const justfile = readGenerated(await runDirectly(), "justfile");

    for (const recipe of RECIPES.filter((name) => name !== "install")) {
      expect(justfile).toMatch(new RegExp(`^${recipe} \\*args:\\n    ansible-playbook .+ \\{\\{args\\}\\}$`, "m"));
    }
  });

  it("targets only the hosts the manual allows, never the original leader", async () => {
    const result = await runDirectly();

    for (const play of PLAYS) {
      const targets = playTargets(readGenerated(result, `plays/${play}.yml`));

      expect(targets.length).toBeGreaterThan(0);
      expect(targets.filter((target) => !ALLOWED_TARGETS.includes(target))).toEqual([]);
    }
  });

  it("builds the groups before every playbook that targets portainer or traefik", async () => {
    const result = await runDirectly();

    for (const play of ["docker", "portainer", "traefik"]) {
      expect(readGenerated(result, `plays/${play}.yml`)).toMatch(
        /^---\n- name: .+\n {2}ansible\.builtin\.import_playbook: groups\.yml\n/,
      );
    }
  });

  it("runs sshd and ssh-keys on all the nodes of the swarm, without printing the keys", async () => {
    const result = await runDirectly();

    expect(playTargets(readGenerated(result, "plays/sshd.yml"))).toEqual(["swarm"]);
    expect(playTargets(readGenerated(result, "plays/ssh-keys.yml"))).toEqual(["swarm"]);
    expect(readGenerated(result, "plays/ssh-keys.yml")).not.toContain("debug");
  });

  it("prunes Docker daily and rotates container logs on every node", async () => {
    const docker = readGenerated(await runDirectly(), "plays/docker.yml");

    expect(docker).toMatch(/- name: Prune system daily\n {2}hosts: swarm\n/);
    expect(docker).toContain("timer_command: /usr/bin/docker system prune -a -f\n");
    expect(docker).toMatch(/- name: Setup logrotate for docker container logs\n {2}hosts: swarm\n/);
  });

  it("creates the Docker secrets on the first manager, never printing a value and skipping a secret it can't read", async () => {
    const docker = readGenerated(await runDirectly(), "plays/docker.yml");
    const secretsPlay = docker.slice(docker.indexOf("- name: Create docker secrets from the key vault"));

    expect(playTargets(secretsPlay)).toEqual(["swarm_managers[0]"]);
    expect(secretsPlay).toContain("- secrets");
    expect(secretsPlay).toContain('loop: "{{ docker_secrets | default({}, true) | dict2items }}"');
    expect(secretsPlay.match(/no_log: true/g)).toHaveLength(2);
    expect(secretsPlay).toContain("become: false");
    expect(secretsPlay).toContain("ignore_errors: true");
    expect(secretsPlay).toContain("Failed to fetch secret");
    expect(secretsPlay).toContain('- "{{ item.item.key }}-{{ item.item.value }}"');
    expect(secretsPlay).toContain('stdin: "{{ item.stdout }}"');
    expect(secretsPlay).not.toContain("printf");
    expect(secretsPlay).toContain("'already exists' not in docker_secret_result.stderr");
  });

  it("reads the Traefik dashboard password from the key vault without printing it", async () => {
    const traefik = readGenerated(await runDirectly(), "plays/traefik.yml");

    expect(traefik).toContain("--name traefik-dashboard-password");
    expect(traefik).toContain("htpasswd -in admin");
    expect(traefik).toContain('stdin: "{{ traefik_dashboard_password.stdout }}"');
    expect(traefik).not.toContain("htpasswd -bn");
    expect(traefik.match(/no_log: true/g)).toHaveLength(2);
    expect(traefik).not.toContain("/mnt/nfs");
  });

  it("creates the Portainer folder on the portainer host, not on an NFS server", async () => {
    const portainer = readGenerated(await runDirectly(), "plays/portainer.yml");

    expect(playTargets(portainer)).toEqual(["portainer", "portainer"]);
    expect(portainer).not.toContain("nfs_server");
    expect(portainer).not.toContain("/mnt/nfs");
  });

  it("writes the manual's variables of all hosts, with placeholders", async () => {
    const all = readGenerated(await runDirectly(), "group_vars/all.yml");

    for (const line of [
      "azure_keyvault_name: KEY_VAULT_NAME",
      "# pulumi stack output vaultName --stack staging",
      "deploy_dir: /mnt/nfs",
      "deploy_group: data",
      "deploy_user: azureadmin",
      "docker_secrets: {}",
      "domain: DOMAIN",
      "network_private: private",
      "network_public: public",
      "nfs: false",
      'ssh_key_folder: "{{ inventory_dir }}/ssh-keys"',
      "ssh_keys:\n  - KEY",
      "users__groups:\n  - admins\n  - data\n  - docker",
      'users__key_dir: "{{ inventory_dir }}/ssh-keys"',
      "users__list: []",
      "users__protected:\n  - azureadmin",
    ]) {
      expect(all).toContain(line);
    }

    expect(all).not.toMatch(/aws_|dzango|_date:/);
  });

  it("writes the Portainer and Traefik variables, with the shared owner and the ACME email placeholder", async () => {
    const result = await runDirectly();
    const portainer = readGenerated(result, "group_vars/portainer.yml");
    const traefik = readGenerated(result, "group_vars/traefik.yml");

    expect(portainer).toContain('portainer__domain: "portainer.{{ domain }}"');
    expect(portainer).toContain('portainer__deploy_group: "{{ deploy_group }}"');
    expect(portainer).toContain('portainer__deploy_user: "{{ deploy_user }}"');
    expect(portainer).toContain("portainer__version: 2.45.4");
    expect(portainer).not.toMatch(/nfs_ip|nfs_data_dir/);
    expect(traefik).toContain("traefik__acme_email: EMAIL");
    expect(traefik).toContain('traefik__domain: "traefik.{{ domain }}"');
    expect(traefik).toContain('traefik__deploy_group: "{{ deploy_group }}"');
    expect(traefik).toContain('traefik__deploy_user: "{{ deploy_user }}"');
    expect(traefik).toContain("traefik__version: v3.7.5");
  });

  it("writes the key vault name and the managers folder when the swarm generator passes them", async () => {
    const result = await runDirectly({}, { keyVaultName: "acme-kv", managersFolder: "acme-managers" });

    expect(readGenerated(result, "group_vars/all.yml")).toContain("azure_keyvault_name: acme-kv\n");
    expect(readGenerated(result, "group_vars/all.yml")).not.toContain("KEY_VAULT_NAME");
    expect(readGenerated(result, "plays/sshd.yml")).toContain(
      'sshd_template: "{{ playbook_dir }}/../../../acme-managers/nunjucks/sshd_config.njk"',
    );
  });

  it("writes a placeholder for the managers folder when run alone", async () => {
    const sshd = readGenerated(await runDirectly(), "plays/sshd.yml");

    expect(sshd).toContain('sshd_template: "{{ playbook_dir }}/../../../MANAGERS_FOLDER/nunjucks/sshd_config.njk"');
  });

  it("leaves the Jinja of the playbooks as it is: the template has no EJS tags", async () => {
    const docker = readGenerated(await runDirectly(), "plays/docker.yml");
    const template = readFileSync(
      fileURLToPath(new URL("../generators/ansible/templates/ansible/stack/plays/docker.yml", import.meta.url)),
      "utf8",
    );

    expect(docker).toBe(template);
  });
});

describe("yo dzangolab-azure, choosing ansible", () => {
  const runThroughTheMenu = () =>
    helpers.run(AzureGenerator, { resolved: appPath }).withAnswers({ ...answers, generatorName: "ansible" });

  it("lists it as ansible, last in the Docker group", () => {
    const dockerEntries = MENU_ENTRIES.filter((entry) => entry.group === "Docker");

    expect(dockerEntries.at(-1)).toMatchObject({
      Generator: AnsibleGenerator,
      group: "Docker",
      name: "ansible",
      path: "../ansible/index.js",
      value: "ansible",
    });
  });

  it("generates the same folder as a direct run, given the same answers", async () => {
    const throughTheMenu = await runThroughTheMenu();
    const directly = await runDirectly();

    const contentsByFile = (result) =>
      Object.fromEntries(
        Object.entries(result.getSnapshot()).map(([file, { contents }]) => [file.split("acme-ansible/")[1], contents]),
      );

    expect(contentsByFile(throughTheMenu)).toEqual(contentsByFile(directly));
  });
});
