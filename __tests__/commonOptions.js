import { describe, expect, it } from "@jest/globals";

import {
  buildCommonQuestions,
  toCommonOptions,
  validateFolderName,
  validateStackName,
} from "../generators/pulumi/commonOptions.js";

const questions = buildCommonQuestions({ currentFolderName: "infra", generatorName: "resource-group" });

const findQuestion = (name) => questions.find((question) => question.name === name);

describe("buildCommonQuestions", () => {
  it("asks the project name, the folder name and the stack name, in that order", () => {
    expect(questions.map((question) => question.name)).toEqual([
      "projectName",
      "chosenFolderName",
      "otherFolderName",
      "stackName",
    ]);
  });

  it("proposes the current folder's name, a hyphen and the generator's name as the project name", () => {
    expect(findQuestion("projectName").default).toBe("infra-resource-group");
  });

  it("offers the project name, the generator's name and Other as folder names", () => {
    expect(findQuestion("chosenFolderName").choices({ projectName: "acme-resources" })).toEqual([
      "acme-resources",
      "resource-group",
      "Other",
    ]);
  });

  it("offers a name once when the project name is the generator's name", () => {
    expect(findQuestion("chosenFolderName").choices({ projectName: "resource-group" })).toEqual([
      "resource-group",
      "Other",
    ]);
  });

  it("asks for a typed folder name only when Other is chosen", () => {
    const { when } = findQuestion("otherFolderName");

    expect(when({ chosenFolderName: "Other" })).toBe(true);
    expect(when({ chosenFolderName: "resource-group" })).toBe(false);
  });
});

describe("validateFolderName", () => {
  it("accepts a plain folder name", () => {
    expect(validateFolderName("infra-rg")).toBe(true);
  });

  it.each(["../infra", "a/b", "a\\b", "", " ", ".", ".."])('refuses "%s" with "Invalid folder name"', (folderName) => {
    expect(validateFolderName(folderName)).toBe("Invalid folder name");
  });
});

describe("validateStackName", () => {
  it.each(["prod", "weu-20260612", "my_stack.v2"])('accepts "%s"', (stackName) => {
    expect(validateStackName(stackName)).toBe(true);
  });

  it.each(["", "prod stack", "org/prod", "prod!"])('refuses "%s" with "Invalid Pulumi stack name"', (stackName) => {
    expect(validateStackName(stackName)).toBe("Invalid Pulumi stack name");
  });
});

describe("toCommonOptions", () => {
  it("passes the chosen folder name on", () => {
    expect(toCommonOptions({ chosenFolderName: "resource-group", projectName: "infra-resource-group", stackName: "prod" })).toEqual({
      folderName: "resource-group",
      projectName: "infra-resource-group",
      stackName: "prod",
    });
  });

  it("passes the typed folder name on when Other was chosen", () => {
    expect(toCommonOptions({ chosenFolderName: "Other", otherFolderName: "infra-rg", projectName: "p", stackName: "prod" })).toMatchObject({
      folderName: "infra-rg",
    });
  });
});
