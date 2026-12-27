import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

// Not a Pulumi project: the folder holds a `.gitignore` and one sub-folder of Ansible files for each stack.
// It extends PulumiGenerator for the three common options, `_optionOrPrompt` and `.env.example` only.
export default class AnsibleGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "ansible";

    // Not prompted: the swarm generator passes them. Run alone, the folder gets placeholders.
    this.option("keyVaultName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Name of the key vault the playbooks read secrets from",
    });

    this.option("managersFolder", {
      type: String,
      required: false,
      default: undefined,
      desc: "Folder of the managers project, beside this one, that holds nunjucks/sshd_config.njk",
    });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      keyVaultName: this.options.keyVaultName,
      managersFolder: this.options.managersFolder,
    };
  }

  async writing() {
    const templateData = { ...this.options, ...this.props };

    await this._writeEnvExample();

    await this.fs.copyTplAsync(
      this.templatePath(this.name, ".gitignore"),
      this.destinationPath(this.props.folderName, ".gitignore"),
      templateData,
    );

    await this.fs.copyTplAsync(
      this.templatePath(this.name, "stack"),
      this.destinationPath(this.props.folderName, this.props.stackName),
      templateData,
      {},
      { globOptions: { dot: true } },
    );
  }
}
