import { basename } from "node:path";

import { buildCommonQuestions, toCommonOptions } from "../pulumi/commonOptions.js";
import PulumiGenerator from "../pulumi/index.js";

const DEFAULT_MIN_COUNT = 3;
const DEFAULT_MAX_COUNT = 8;

const isCount = (value) => Number.isInteger(value) && value >= 0;

// The manual sets the bounds of the three numbers, but no error message for an answer outside them.
export const validateMinCount = (minCount) => (isCount(minCount) ? true : "Type a whole number, 0 or more");

export const validateMaxCount = (maxCount, minCount) =>
  isCount(maxCount) && maxCount >= minCount ? true : `Type a whole number, at least the minimum, ${minCount}`;

export const validateDefaultCount = (defaultCount, minCount, maxCount) =>
  isCount(defaultCount) && defaultCount >= minCount && defaultCount <= maxCount
    ? true
    : `Type a whole number between the minimum, ${minCount}, and the maximum, ${maxCount}`;

// An answer given as an option, such as `--minCount 3`, skips the prompt's validation, and may be a string.
const toCount = (answer, validate, message) => {
  const count = answer === "" ? Number.NaN : Number(answer);
  const validation = validate(count);

  if (validation !== true) {
    throw new Error(`${message}? ${validation}`);
  }

  return count;
};

// The number prompt calls `validate` with the answer only, without the answers given before it:
// each question is built once the numbers it depends on are known. `step: "any"` leaves the
// check for whole numbers to `validate`, with its own message.
export const buildMinCountQuestion = () => ({
  default: DEFAULT_MIN_COUNT,
  message: "Minimum number of workers",
  name: "minCount",
  step: "any",
  type: "number",
  validate: validateMinCount,
});

export const buildMaxCountQuestion = (minCount) => ({
  default: DEFAULT_MAX_COUNT,
  message: "Maximum number of workers",
  name: "maxCount",
  step: "any",
  type: "number",
  validate: (maxCount) => validateMaxCount(maxCount, minCount),
});

export const buildDefaultCountQuestion = (minCount, maxCount) => ({
  default: minCount,
  message: "Default number of workers",
  name: "defaultCount",
  step: "any",
  type: "number",
  validate: (defaultCount) => validateDefaultCount(defaultCount, minCount, maxCount),
});

export default class WorkersGenerator extends PulumiGenerator {
  constructor(args, opts) {
    super(args, opts);

    this.name = "workers";

    this.option("minCount", {
      type: Number,
      required: false,
      default: undefined,
      desc: "Minimum number of workers: minCount of the stack",
    });

    this.option("maxCount", {
      type: Number,
      required: false,
      default: undefined,
      desc: "Maximum number of workers, at least the minimum: maxCount of the stack",
    });

    this.option("defaultCount", {
      type: Number,
      required: false,
      default: undefined,
      desc: "Default number of workers, between the minimum and the maximum: defaultCount of the stack",
    });
  }

  async prompting() {
    const currentFolderName = basename(this.destinationRoot());
    const answers = await this._optionOrPrompt([
      ...buildCommonQuestions({ currentFolderName, generatorName: this.name }),
      buildMinCountQuestion(),
    ]);

    const minCount = toCount(answers.minCount, validateMinCount, "Minimum number of workers");
    const maxCount = toCount(
      (await this._optionOrPrompt([buildMaxCountQuestion(minCount)])).maxCount,
      (count) => validateMaxCount(count, minCount),
      "Maximum number of workers",
    );
    const defaultCount = toCount(
      (await this._optionOrPrompt([buildDefaultCountQuestion(minCount, maxCount)])).defaultCount,
      (count) => validateDefaultCount(count, minCount, maxCount),
      "Default number of workers",
    );

    this.props = {
      ...answers,
      ...toCommonOptions(answers),
      defaultCount,
      maxCount,
      minCount,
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
