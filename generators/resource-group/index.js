import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const DEFAULT_LOCATION = "germanywestcentral";

// The questions and settings are those of the user manual's resource group page:
// https://github.com/dzangolab/docs-dzangolab-iac-generator/blob/c2c0f38/docs/Azure/resource-group.md
export default class ResourceGroupGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "resource-group";
  }

  async prompting() {
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName: basename(this.destinationRoot()), generatorName: this.name }),
      {
        default: DEFAULT_LOCATION,
        message: "Azure region",
        name: "location",
        type: "input",
      },
      {
        default: (answers) => answers.projectName,
        message: "Name of the resource group",
        name: "resourceGroupName",
        type: "input",
      },
    ]);

    this.props = { ...answers, ...toCommonOptions(answers) };
  }

  async writing() {
    await this._writeProject();
  }
}
