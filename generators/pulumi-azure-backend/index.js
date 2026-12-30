import { basename } from "node:path";

import { toList } from "../entra/index.js";
import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const RESOURCE_GROUP_QUESTION = {
  default: "pulumi-backends",
  message: "Name of the resource group of the backend (it must exist before pulumi up)",
  name: "resourceGroupName",
  type: "input",
};

const hasGroupName = ({ groupName }) => groupName.trim() !== "";

const USERS_GROUP_QUESTIONS = [
  {
    default: "",
    message: "Name of the Entra group to create for the users of the backend (leave empty for none)",
    name: "groupName",
    type: "input",
  },
  { default: "", message: "Owners of the group", name: "owners", type: "input", when: hasGroupName },
  { default: "", message: "Members of the group", name: "members", type: "input", when: hasGroupName },
];

export default class PulumiAzureBackendGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "pulumi-azure-backend";

    this.option("resourceGroupName", { type: String, desc: "Name of the existing resource group of the backend" });
    this.option("groupName", { type: String, desc: "Name of the Entra group to create for the users of the backend" });
    this.option("owners", { type: String, desc: "Emails of the owners of the group, separated by commas" });
    this.option("members", { type: String, desc: "Emails of the members of the group, separated by commas" });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      RESOURCE_GROUP_QUESTION,
      ...USERS_GROUP_QUESTIONS,
    ]);

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      groupName: answers.groupName.trim(),
      members: toList(answers.members ?? ""),
      owners: toList(answers.owners ?? ""),
      resourceGroupName: answers.resourceGroupName.trim(),
    };
  }

  async writing() {
    await this._writeProject();
  }
}
