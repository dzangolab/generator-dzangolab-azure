import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

// Not prompted: the manual's load balancer page has no prompt for it. Run alone, the generator writes `true`;
// the swarm generator passes `false` for a swarm with neither managers nor workers.
export const toEnableInternalLb = (option) => {
  if (option === undefined || option === true || option === "true") {
    return true;
  }

  if (option === false || option === "false") {
    return false;
  }

  throw new Error(`enableInternalLb must be true or false, not "${option}"`);
};

export default class LoadBalancerGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "load-balancer";

    // A String, so that "false" given on the command line stays false.
    this.option("enableInternalLb", {
      type: String,
      required: false,
      default: undefined,
      desc: "true or false: provision the internal load balancer, through which managers and workers join the swarm",
    });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt(buildCommonQuestions({ currentFolderName, generatorName: this.name }));

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      enableInternalLb: toEnableInternalLb(this.options.enableInternalLb),
      resourceGroupProjectName: `${currentFolderName}-resource-group`,
      staticIpProjectName: `${currentFolderName}-static-ip`,
      vnetProjectName: `${currentFolderName}-vnet`,
    };
  }

  async writing() {
    await this._writeProject();
  }
}
