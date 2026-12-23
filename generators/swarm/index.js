import { basename, join } from "node:path";

import Generator from "yeoman-generator";

import AnsibleGenerator from "../ansible/index.js";
import DisksGenerator from "../disks/index.js";
import KeyVaultGenerator from "../key-vault/index.js";
import LoadBalancerGenerator from "../load-balancer/index.js";
import ManagersGenerator, { buildManagerQuestions, validateManagerCount } from "../managers/index.js";
import NfsGenerator from "../nfs/index.js";
import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import optionOrPrompt from "../pulumi/optionOrPrompt.js";
import ResourceGroupGenerator from "../resource-group/index.js";
import SecretsGenerator from "../secrets/index.js";
import StaticIpGenerator from "../static-ip/index.js";
import SwarmLeaderGenerator from "../swarm-leader/index.js";
import VnetGenerator from "../vnet/index.js";
import WorkersGenerator, {
  buildDefaultCountQuestion,
  buildMaxCountQuestion,
  buildMinCountQuestion,
  validateDefaultCount,
  validateMaxCount,
  validateMinCount,
} from "../workers/index.js";

// The projects of the swarm, in the order of `pulumi up`, as in the manual's Docker swarm page,
// "Generated projects". Each goes in a folder named after its generator, inside the swarm's folder.
// Bastion is left out: productkb parks it (see the Docker swarm generator feature, Boundaries).
export const SWARM_PROJECTS = [
  { Generator: ResourceGroupGenerator, name: "resource-group" },
  { Generator: VnetGenerator, name: "vnet" },
  { Generator: StaticIpGenerator, name: "static-ip" },
  { Generator: DisksGenerator, name: "disks" },
  { Generator: NfsGenerator, name: "nfs" },
  { Generator: KeyVaultGenerator, name: "key-vault" },
  { Generator: SecretsGenerator, name: "secrets" },
  { Generator: LoadBalancerGenerator, name: "load-balancer" },
  { Generator: SwarmLeaderGenerator, name: "swarm-leader" },
  { Generator: ManagersGenerator, name: "managers", when: ({ provisionManagers }) => provisionManagers },
  { Generator: WorkersGenerator, name: "workers", when: ({ provisionWorkers }) => provisionWorkers },
  { Generator: AnsibleGenerator, name: "ansible" },
].map((project) => ({ ...project, path: `../${project.name}/index.js` }));

// The names of the backend's resources, from its name, as the backend's config.ts makes their defaults.
// Storage account and key vault names are global to Azure, and limited to 24 characters.
export const toBackend = (backendName) => ({
  containerName: backendName,
  keyName: `${backendName}-backend-key`,
  storageAccountName: backendName.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24),
  vaultName: backendName.slice(0, 24),
});

// An answer given as an option, such as `--minCount 3`, skips the prompt's validation, and may be a string.
const toCount = (answer, validate, message) => {
  const count = answer === "" ? Number.NaN : Number(answer);
  const validation = validate(count);

  if (validation !== true) {
    throw new Error(`${message}? ${validation}`);
  }

  return count;
};

const toBoolean = (answer, name) => {
  if (typeof answer !== "boolean") {
    throw new Error(`${name} must be true or false, not "${answer}"`);
  }

  return answer;
};

export default class SwarmGenerator extends Generator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "swarm";
    this._optionOrPrompt = optionOrPrompt;

    this.option("folderName", { type: String, desc: "Folder the projects are generated in, inside the current folder" });
    this.option("projectName", { type: String, desc: "Name of the collection, the title of its readme" });
    this.option("stackName", { type: String, desc: "Pulumi stack every project creates the config for" });
    // Strings, so that "false" stays false: `_optionOrPrompt` turns it into false for a confirm question.
    this.option("backendName", { type: String, desc: "Name of the Pulumi backend that stores the state of the projects" });
    this.option("provisionManagers", { type: String, desc: "true or false: generate the managers project" });
    this.option("managerCount", { type: Number, desc: "Number of managers, without the original leader" });
    this.option("provisionWorkers", { type: String, desc: "true or false: generate the workers project" });
    this.option("minCount", { type: Number, desc: "Minimum number of workers" });
    this.option("maxCount", { type: Number, desc: "Maximum number of workers, at least the minimum" });
    this.option("defaultCount", { type: Number, desc: "Default number of workers, between the minimum and the maximum" });
  }

  async prompting() {
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName: basename(this.destinationRoot()), generatorName: this.name }),
      {
        // A backend is usually named after the group of projects whose state it stores.
        default: ({ stackName }) => stackName,
        message: "Name of the Pulumi backend",
        name: "backendName",
        validate: (name) => (name?.trim() ? true : "Give the name of the Pulumi backend"),
      },
      { message: "Provision managers?", name: "provisionManagers", type: "confirm" },
    ]);

    const provisionManagers = toBoolean(answers.provisionManagers, "provisionManagers");
    const managerCount = provisionManagers
      ? toCount(
          (await this._optionOrPrompt(buildManagerQuestions())).managerCount,
          validateManagerCount,
          "How many managers",
        )
      : undefined;

    const provisionWorkers = toBoolean(
      (await this._optionOrPrompt([{ message: "Provision workers?", name: "provisionWorkers", type: "confirm" }]))
        .provisionWorkers,
      "provisionWorkers",
    );

    this.props = {
      ...toCommonOptions(answers),
      backendName: answers.backendName,
      managerCount,
      provisionManagers,
      provisionWorkers,
    };

    if (provisionWorkers) {
      // Each question is built once the numbers it depends on are known, as in the workers generator.
      const minCount = toCount(
        (await this._optionOrPrompt([buildMinCountQuestion()])).minCount,
        validateMinCount,
        "Minimum number of workers",
      );
      const maxCount = toCount(
        (await this._optionOrPrompt([buildMaxCountQuestion(minCount)])).maxCount,
        (count) => validateMaxCount(count, minCount),
        "Maximum number of workers",
      );
      const defaultCount = toCount(
        (await this._optionOrPrompt([buildDefaultCountQuestion(minCount, maxCount)])).defaultCount,
        (count) => validateDefaultCount(count, minCount, maxCount),
        "Default number of workers",
      );

      Object.assign(this.props, { defaultCount, maxCount, minCount });
    }
  }

  // The options of each project's generator, besides the three common ones.
  _projectOptions(name) {
    const { defaultCount, managerCount, maxCount, minCount, provisionManagers, provisionWorkers } = this.props;

    switch (name) {
      case "load-balancer":
        // Managers and workers join the swarm through the internal load balancer.
        return { enableInternalLb: provisionManagers || provisionWorkers };
      case "managers":
        return { managerCount };
      case "workers":
        return { defaultCount, maxCount, minCount };
      case "ansible":
        // The sshd playbook reads nunjucks/sshd_config.njk; without managers, the swarm leader has the same one.
        return { managersFolder: provisionManagers ? "managers" : "swarm-leader" };
      default:
        return {};
    }
  }

  async writing() {
    const { folderName, projectName, stackName } = this.props;
    const currentFolderName = basename(this.destinationRoot());
    const projects = SWARM_PROJECTS.filter((project) => !project.when || project.when(this.props));

    // Each project is named and placed as when its own generator runs in the current folder, so that its
    // stack references, such as `<current folder>-resource-group`, find the other projects of the swarm.
    for (const { Generator: ProjectGenerator, name, path } of projects) {
      await this.composeWith(
        { Generator: ProjectGenerator, path },
        {
          ...this._projectOptions(name),
          folderName: join(folderName, name),
          projectName: `${currentFolderName}-${name}`,
          stackName,
        },
      );
    }

    // The projects of the swarm have no .envrc of their own: direnv loads the one of their parent folder.
    await this.fs.copyTplAsync(this.templatePath(".envrc.example"), this.destinationPath(folderName, ".envrc.example"), {
      backendName: this.props.backendName,
      ...toBackend(this.props.backendName),
    });

    this.fs.copy(this.templatePath(".gitignore"), this.destinationPath(folderName, ".gitignore"));

    await this.fs.copyTplAsync(this.templatePath("README.md"), this.destinationPath(folderName, "README.md"), {
      backendName: this.props.backendName,
      currentFolderName,
      projectName,
      projects: projects.map((project) => project.name),
      provisionManagers: this.props.provisionManagers,
      provisionWorkers: this.props.provisionWorkers,
      stackName,
    });
  }
}
