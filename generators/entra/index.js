import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const DIRECTORY_ROLE_CHOICES = [
  { name: "Read access to the directory", value: "Directory Readers" },
  { name: "Create and manage Entra groups", value: "Groups Administrator" },
];

const DEFAULT_DIRECTORY_ROLES = ["Directory Readers"];

export const validateGroupName = (groupName) => (groupName.trim() === "" ? "Type the name of the group" : true);

// A list typed at the prompt or given as an option is one string, such as "a@acme.com, b@acme.com".
export const toList = (value) =>
  (Array.isArray(value) ? value : value.split(",")).map((item) => item.trim()).filter(Boolean);

export const buildEntraQuestions = () => [
  { message: "Name of the group", name: "groupName", type: "input", validate: validateGroupName },
  { default: "", message: "ID of an existing group", name: "groupObjectId", type: "input" },
  { default: "", message: "Owners", name: "owners", type: "input" },
  { default: "", message: "Members", name: "members", type: "input" },
  { default: true, message: "Is the group for a Docker swarm?", name: "dockerSwarm", type: "confirm" },
  // No by default: the resource group's stack may not exist yet, and reading it would fail with "unknown stack".
  {
    default: false,
    message: "Does the group get its roles in a resource group?",
    name: "resourceGroup",
    type: "confirm",
  },
  {
    choices: DIRECTORY_ROLE_CHOICES,
    default: DEFAULT_DIRECTORY_ROLES,
    message: "Directory roles",
    name: "directoryRoles",
    type: "checkbox",
  },
];

export default class EntraGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "entra";

    this.option("groupName", { type: String, desc: "Name of the Entra group" });
    this.option("groupObjectId", { type: String, desc: "Object ID of an existing group to import" });
    this.option("owners", { type: String, desc: "Emails of the owners, separated by commas" });
    this.option("members", { type: String, desc: "Emails of the members, separated by commas" });
    // A String, so that "false" stays false: `_optionOrPrompt` turns it into false for a confirm question.
    this.option("dockerSwarm", { type: String, desc: "true or false: give the group the roles of a Docker swarm" });
    this.option("resourceGroup", { type: String, desc: "true or false: read the resource group's stack" });
    this.option("directoryRoles", { type: String, desc: "Directory roles of each member, separated by commas" });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      ...buildEntraQuestions(),
    ]);

    const validation = validateGroupName(answers.groupName);

    if (validation !== true) {
      throw new Error(validation);
    }

    // Any other text, such as "no", would count as yes.
    for (const name of ["dockerSwarm", "resourceGroup"]) {
      if (typeof answers[name] !== "boolean") {
        throw new Error(`${name} must be true or false, not "${answers[name]}"`);
      }
    }

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      directoryRoles: toList(answers.directoryRoles),
      groupName: answers.groupName.trim(),
      groupObjectId: answers.groupObjectId.trim(),
      members: toList(answers.members),
      owners: toList(answers.owners),
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
