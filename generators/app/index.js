import { basename } from "node:path";

import Generator from "yeoman-generator";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import { buildMenuQuestion, MENU_ENTRIES } from "./menu.js";

export default class AzureGenerator extends Generator {
  async prompting() {
    const { generatorName } = await this.prompt([buildMenuQuestion(MENU_ENTRIES)]);
    const commonAnswers = await this.prompt(
      buildCommonQuestions({ currentFolderName: basename(this.destinationRoot()), generatorName }),
    );

    this.chosenEntry = MENU_ENTRIES.find((entry) => entry.value === generatorName);
    this.commonOptions = toCommonOptions(commonAnswers);
  }

  async writing() {
    await this.composeWith({ Generator: this.chosenEntry.Generator, path: this.chosenEntry.path }, this.commonOptions);
  }
}
