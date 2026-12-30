import { execFileSync } from "node:child_process";
import { basename } from "node:path";

import { toList } from "../entra/index.js";
import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const GUID_PATTERN = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

// A field of the `az login` account, or nothing without the Azure CLI, a login or that subscription.
const readAzureAccount = (field, ...args) => {
  try {
    return execFileSync("az", ["account", "show", ...args, "--query", field, "--output", "tsv"], {
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      timeout: 15_000,
    }).trim();
  } catch {
    return "";
  }
};

const validateId = (id) => (id === "" || GUID_PATTERN.test(id) ? true : "Type an ID, or leave it empty to set it in .env");

const AZURE_QUESTIONS = [
  {
    default: () => readAzureAccount("id"),
    message: "ID of the Azure subscription",
    name: "subscriptionId",
    type: "input",
    validate: validateId,
  },
  {
    // The tenant of the subscription typed above, which may not be the current one.
    default: ({ subscriptionId }) =>
      subscriptionId ? readAzureAccount("tenantId", "--subscription", subscriptionId) : "",
    message: "ID of the Entra tenant",
    name: "tenantId",
    type: "input",
    validate: validateId,
  },
];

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

    this.option("subscriptionId", { type: String, desc: "ID of the Azure subscription, for .env.example" });
    this.option("tenantId", { type: String, desc: "ID of the Entra tenant, for .env.example" });
    this.option("groupName", { type: String, desc: "Name of the Entra group to create for the users of the backend" });
    this.option("owners", { type: String, desc: "Emails of the owners of the group, separated by commas" });
    this.option("members", { type: String, desc: "Emails of the members of the group, separated by commas" });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      ...AZURE_QUESTIONS,
      ...USERS_GROUP_QUESTIONS,
    ]);

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      groupName: answers.groupName.trim(),
      members: toList(answers.members ?? ""),
      owners: toList(answers.owners ?? ""),
    };
  }

  async writing() {
    await this._writeProject();
  }
}
