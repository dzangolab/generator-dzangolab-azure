import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

export default class PulumiAzureBackendGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "pulumi-azure-backend";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
    };
  }

  async writing() {
    await this._writeProject();
  }
}
