import { describe, expect, it, jest } from "@jest/globals";

import optionOrPrompt from "../generators/pulumi/optionOrPrompt.js";
import {
  buildCommonQuestions,
  toCommonOptions,
  validateFolderName,
  validateStackName,
} from "../generators/pulumi/commonOptions.js";

const questions = buildCommonQuestions({ currentFolderName: "infra", generatorName: "resource-group" });

const findQuestion = (name) => questions.find((question) => question.name === name);

describe("buildCommonQuestions", () => {
  it("asks the project name, the folder name, the stack name and the backend name, in that order", () => {
    expect(questions.map((question) => question.name)).toEqual([
      "projectName",
      "folderName",
      "otherFolderName",
      "stackName",
      "backendName",
    ]);
  });

  it("proposes the stack name as the backend name, and refuses an invalid one", () => {
    const { default: defaultName, validate } = findQuestion("backendName");

    expect(defaultName({ stackName: "staging" })).toBe("staging");
    expect(validate("dec-28-backend")).toBe(true);
    expect(validate("my backend")).toBe("Invalid Pulumi backend name");
  });

  it("does not ask the backend's own project for a backend name", () => {
    const names = buildCommonQuestions({ currentFolderName: "infra", generatorName: "pulumi-azure-backend" }).map(({ name }) => name);

    expect(names).not.toContain("backendName");
  });

  it("proposes the current folder's name, a hyphen and the generator's name as the project name", () => {
    expect(findQuestion("projectName").default).toBe("infra-resource-group");
  });

  it("offers the project name, the generator's name and Other as folder names", () => {
    expect(findQuestion("folderName").choices({ projectName: "acme-resources" })).toEqual([
      "acme-resources",
      "resource-group",
      "Other",
    ]);
  });

  it("offers a name once when the project name is the generator's name", () => {
    expect(findQuestion("folderName").choices({ projectName: "resource-group" })).toEqual([
      "resource-group",
      "Other",
    ]);
  });

  it("does not offer a project name that is not a single folder name", () => {
    expect(findQuestion("folderName").choices({ projectName: "../infra" })).toEqual(["resource-group", "Other"]);
  });

  it("asks for a typed folder name only when Other is chosen", () => {
    const { when } = findQuestion("otherFolderName");

    expect(when({ folderName: "Other" })).toBe(true);
    expect(when({ folderName: "resource-group" })).toBe(false);
  });
});

describe("buildCommonQuestions, for a generator given the answers as options", () => {
  it("asks none of them again", async () => {
    const prompt = jest.fn(async () => ({}));
    const generator = { options: { backendName: "infra", folderName: "infra-rg", projectName: "infra-resource-group", stackName: "prod" }, prompt };

    await optionOrPrompt.call(generator, questions);

    const stillAsked = prompt.mock.calls.flatMap(([prompts]) => prompts);
    expect(stillAsked.map((question) => question.name)).toEqual(["otherFolderName"]);
    expect(stillAsked[0].when({})).toBe(false);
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
    expect(toCommonOptions({ folderName: "resource-group", projectName: "infra-resource-group", stackName: "prod" })).toEqual({
      backendName: "prod",
      folderName: "resource-group",
      projectName: "infra-resource-group",
      stackName: "prod",
    });
  });

  it("passes the typed folder name on when Other was chosen", () => {
    expect(toCommonOptions({ folderName: "Other", otherFolderName: "infra-rg", projectName: "p", stackName: "prod" })).toMatchObject({
      folderName: "infra-rg",
    });
  });
});
