import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

// A storage account name is 3 to 24 lowercase letters and digits, as in the manual's example
// `acmenfsstaging`: the project and the stack names, without the other characters.
export const toAccountName = (projectName, stackName) =>
  `${projectName}${stackName}`.toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 24);

export default class NfsGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "nfs";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    const commonOptions = toCommonOptions(answers);

    this.props = {
      ...answers,
      ...commonOptions,
      accountName: toAccountName(commonOptions.projectName, commonOptions.stackName),
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
      vnetProjectName: `${currentFolderName}-vnet`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
