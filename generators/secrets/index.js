import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

// The time of generation, as YYYYMMDDHHmm in UTC, such as 202612061200: the stack config's
// `timestamp`, which keeps the random passwords until it changes.
export const toTimestamp = (date) => date.toISOString().slice(0, 16).replace(/\D/g, "");

export default class SecretsGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "secrets";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      keyVaultProjectName: `${currentFolderName}-key-vault`,
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
      timestamp: toTimestamp(new Date()),
    };
  }

  async writing() {
    await this._writeProject();
  }
}
