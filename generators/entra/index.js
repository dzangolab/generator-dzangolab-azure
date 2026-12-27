import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const DEFAULT_STACK = "default";
const NO_RESOURCE_GROUP = "none";
const OTHER_STACK = "stack";
const RESOURCE_GROUP_NAME = "name";

export const validateGroupName = (groupName) => (groupName.trim() === "" ? "Type the name of the group" : true);

// A list typed at the prompt or given as an option is one string, such as "a@acme.com, b@acme.com".
export const toList = (value) =>
  (Array.isArray(value) ? value : value.split(",")).map((item) => item.trim()).filter(Boolean);

const validateRequired = (value) => (value.trim() === "" ? "Give the associated resource group" : true);

export const buildEntraQuestions = (defaultResourceGroupStack) => [
  { message: "Name of the group", name: "groupName", type: "input", validate: validateGroupName },
  { default: "", message: "ID of an existing group", name: "groupObjectId", type: "input" },
  { default: "", message: "Owners", name: "owners", type: "input" },
  { default: "", message: "Members", name: "members", type: "input" },
  { default: true, message: "Is the group for a Docker swarm?", name: "dockerSwarm", type: "confirm" },
  {
    choices: ({ stackName }) => [
      { name: `Resource group stack: ${defaultResourceGroupStack}, stack ${stackName}`, value: DEFAULT_STACK },
      { name: "Other resource group stack", value: OTHER_STACK },
      { name: "Resource group name", value: RESOURCE_GROUP_NAME },
      { name: "No resource group yet", value: NO_RESOURCE_GROUP },
    ],
    message: "Associated resource group",
    name: "resourceGroup",
    type: "select",
    // Given as an option, the stack or the name is the answer.
    when: ({ resourceGroupName, resourceGroupStack }) =>
      resourceGroupName === undefined && resourceGroupStack === undefined,
  },
  {
    message: "Name of the resource group's stack",
    name: "resourceGroupStack",
    type: "input",
    validate: validateRequired,
    when: ({ resourceGroup }) => resourceGroup === OTHER_STACK,
  },
  {
    message: "Name of the resource group",
    name: "resourceGroupName",
    type: "input",
    validate: validateRequired,
    when: ({ resourceGroup }) => resourceGroup === RESOURCE_GROUP_NAME,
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
    this.option("resourceGroupStack", { type: String, desc: "Stack of the associated resource group" });
    this.option("resourceGroupName", { type: String, desc: "Name of the associated resource group, instead of its stack" });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const defaultResourceGroupStack = `${currentFolderName}-resource-group`;
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      ...buildEntraQuestions(defaultResourceGroupStack),
    ]);

    const validation = validateGroupName(answers.groupName);

    if (validation !== true) {
      throw new Error(validation);
    }

    // Any other text, such as "no", would count as yes and give the group the swarm's roles.
    if (typeof answers.dockerSwarm !== "boolean") {
      throw new Error(`dockerSwarm must be true or false, not "${answers.dockerSwarm}"`);
    }

    // Options skip the validation of the prompts.
    for (const name of ["resourceGroupName", "resourceGroupStack"]) {
      if (answers[name] !== undefined && validateRequired(answers[name]) !== true) {
        throw new Error(`${name} is empty`);
      }
    }

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      groupName: answers.groupName.trim(),
      groupObjectId: answers.groupObjectId.trim(),
      members: toList(answers.members),
      noResourceGroup: answers.resourceGroup === NO_RESOURCE_GROUP,
      owners: toList(answers.owners),
      resourceGroupName: answers.resourceGroupName?.trim(),
      resourceGroupStack: answers.resourceGroupStack?.trim() ?? defaultResourceGroupStack,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
