import Generator from "yeoman-generator";

import optionOrPrompt from "./optionOrPrompt.js";

class PulumiGenerator extends Generator {
  constructor(args, opts) {
    super(args, opts);

    this._optionOrPrompt = optionOrPrompt;

    this.options.versions = {
      nunjucks: "^3",
      pulumi: "^3",
      pulumi_azure_native: "^3",
      pulumi_azuread: "^6",
      pulumi_command: "^1",
      pulumi_random: "^4",
      types_node: "^25",
      types_nunjucks: "^3",
      typescript: "^5",
    };

    this.option("folderName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Folder the project is generated in, inside the current folder"
    });

    this.option("projectName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Pulumi project name"
    });

    this.option("stackName", {
      type: String,
      required: false,
      default: undefined,
      desc: "Pulumi stack to create the config for"
    });
  }
}

export default PulumiGenerator;
