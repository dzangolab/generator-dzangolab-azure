import { basename } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it, jest } from "@jest/globals";
import Generator from "yeoman-generator";
import helpers from "yeoman-test";

// Test-only stand-ins for real generators (none exists before resource-group): each writes the
// options it was composed with to a file named after itself, so the test can tell which one ran.
const buildStandInGenerator = (name) =>
  class extends Generator {
    writing() {
      const { folderName, projectName, stackName } = this.options;

      this.fs.writeJSON(this.destinationPath(`${name}.json`), { folderName, projectName, stackName });
    }
  };

const FirstStandInGenerator = buildStandInGenerator("first-stand-in");
const SecondStandInGenerator = buildStandInGenerator("second-stand-in");

// Jest ESM mocks apply only to imports made after them, so the real menu builder is imported first.
const { buildMenuQuestion } = await import("../generators/app/menu.js");

jest.unstable_mockModule("../generators/app/menu.js", () => ({
  buildMenuQuestion,
  MENU_ENTRIES: [
    { Generator: FirstStandInGenerator, group: "Other", name: "First stand-in", path: "../first-stand-in/index.js", value: "first-stand-in" },
    { Generator: SecondStandInGenerator, group: "Other", name: "Second stand-in", path: "../second-stand-in/index.js", value: "second-stand-in" },
  ],
}));

const { default: AzureGenerator } = await import("../generators/app/index.js");

const answers = {
  folderName: "acme-resources",
  generatorName: "second-stand-in",
  projectName: "acme-resources",
  stackName: "prod",
};

const run = (overrides = {}) =>
  helpers
    .run(AzureGenerator, { resolved: fileURLToPath(new URL("../generators/app/index.js", import.meta.url)) })
    .withAnswers({ ...answers, ...overrides });

describe("yo dzangolab-azure, choosing a generator", () => {
  it("asks the menu first, then the project name, the folder name and the stack name", async () => {
    const result = await run();

    expect(result.askedQuestions.map((question) => question.name)).toEqual([
      "generatorName",
      "projectName",
      "folderName",
      "stackName",
      "backendName",
    ]);
  });

  it("runs the chosen generator, and only that one, with the three common answers", async () => {
    const result = await run();

    result.assertJsonFileContent("second-stand-in.json", {
      folderName: "acme-resources",
      projectName: "acme-resources",
      stackName: "prod",
    });
    result.assertNoFile("first-stand-in.json");
  });

  it("composes the chosen generator with its own path", async () => {
    const composed = [];

    await run().onGenerator((generator) => {
      const composeWith = generator.composeWith.bind(generator);

      generator.composeWith = (generatorReference, ...rest) => {
        composed.push(generatorReference);

        return composeWith(generatorReference, ...rest);
      };
    });

    expect(composed).toEqual([{ Generator: SecondStandInGenerator, path: "../second-stand-in/index.js" }]);
  });

  it("waits for the chosen generator to be composed before the run ends", async () => {
    const result = await run().onGenerator((generator) => {
      const composeWith = generator.composeWith.bind(generator);

      generator.composeWith = async (...composeArguments) => {
        await new Promise((resolve) => setTimeout(resolve, 200));

        return composeWith(...composeArguments);
      };
    });

    result.assertFile("second-stand-in.json");
  });

  it("proposes the current folder's name and the chosen generator's name as the project name", async () => {
    const result = await run({ projectName: undefined });

    result.assertJsonFileContent("second-stand-in.json", { projectName: `${basename(result.cwd)}-second-stand-in` });
  });

  it("passes a typed folder name on when Other is chosen", async () => {
    const result = await run({ folderName: "Other", otherFolderName: "infra-rg" });

    expect(result.askedQuestions.map((question) => question.name)).toContain("otherFolderName");
    result.assertJsonFileContent("second-stand-in.json", { folderName: "infra-rg" });
  });
});
