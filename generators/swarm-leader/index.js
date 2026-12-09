import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

export default class SwarmLeaderGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "swarm-leader";
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      nfsProjectName: `${currentFolderName}-nfs`,
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
