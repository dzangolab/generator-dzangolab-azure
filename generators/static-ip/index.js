import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

export default class StaticIpGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "static-ip";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
      vnetProjectName: `${currentFolderName}-vnet`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
