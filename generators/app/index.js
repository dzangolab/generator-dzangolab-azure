import Generator from "yeoman-generator";

import { MENU_ENTRIES, MENU_GROUPS } from "./menu.js";

// One named separator per group, then its generators; a group with no generator is left out.
export const toChoices = (entries) =>
  MENU_GROUPS.flatMap((group) => {
    const groupEntries = entries.filter((entry) => entry.group === group);

    if (groupEntries.length === 0) {
      return [];
    }

    return [
      { separator: `── ${group} ──`, type: "separator" },
      ...groupEntries.map(({ name, value }) => ({ name, value })),
    ];
  });

export default class AzureGenerator extends Generator {
  async prompting() {
    const choices = toChoices(MENU_ENTRIES);

    if (choices.length === 0) {
      this.log("No generators available yet.");

      return;
    }

    // The list comes first; the chosen generator then asks the common questions itself.
    const { project } = await this.prompt([
      {
        choices,
        message: "What IaC code do you wish to generate?",
        name: "project",
        type: "select",
      },
    ]);

    this.chosenProject = project;
  }

  writing() {
    const chosenEntry = MENU_ENTRIES.find((entry) => entry.value === this.chosenProject);

    if (!chosenEntry) {
      return;
    }

    this.composeWith({ Generator: chosenEntry.Generator, path: chosenEntry.path });
  }
}
