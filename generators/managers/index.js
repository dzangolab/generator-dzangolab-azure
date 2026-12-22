import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

export const DEFAULT_MANAGER_COUNT = 3;

// The answer may come as an option, such as `--managerCount 5`, in which case it is a string.
export const validateManagerCount = (managerCount) => {
  const count = Number(managerCount);

  return managerCount !== "" && Number.isInteger(count) && count >= 0 ? true : "Type a whole number, 0 or more";
};

export const buildManagerQuestions = () => [
  {
    default: DEFAULT_MANAGER_COUNT,
    message: "How many managers?",
    name: "managerCount",
    type: "number",
    validate: validateManagerCount,
  },
];

export default class ManagersGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "managers";

    this.option("managerCount", {
      type: Number,
      required: false,
      default: undefined,
      desc: "Number of managers in the scale set: minCount and maxCount of the stack",
    });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      ...buildManagerQuestions(),
    ]);

    const validation = validateManagerCount(answers.managerCount);

    if (validation !== true) {
      throw new Error(`How many managers? ${validation}`);
    }

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      managerCount: Number(answers.managerCount),
      keyVaultProjectName: `${currentFolderName}-key-vault`,
      loadBalancerProjectName: `${currentFolderName}-load-balancer`,
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
      vnetProjectName: `${currentFolderName}-vnet`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
