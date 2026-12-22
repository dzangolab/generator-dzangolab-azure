import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

export default class KeyVaultGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "key-vault";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      // The default of adminGroups, [<prefix>], written with the whole prefix: the default stops at its first hyphen.
      adminGroup: currentFolderName,
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
