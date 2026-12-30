import { basename } from "node:path";

import { validateGroupName } from "../entra/index.js";
import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

// The project looks the group up by its name: it doesn't create it.
export const buildAdminGroupQuestion = (currentFolderName) => ({
  default: currentFolderName,
  message: "Name of the Entra group of the key vault's admins (it must exist before pulumi up)",
  name: "adminGroup",
  type: "input",
  validate: validateGroupName,
});

export default class KeyVaultGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "key-vault";

    this.option("adminGroup", { type: String, desc: "Name of the existing Entra group of the key vault's admins" });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      buildAdminGroupQuestion(currentFolderName),
    ]);

    // An option skips the validation of the prompt.
    if (validateGroupName(answers.adminGroup) !== true) {
      throw new Error("adminGroup is empty");
    }

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      adminGroup: answers.adminGroup.trim(),
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
