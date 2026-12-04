import { fileURLToPath } from "node:url";

import { describe, expect, it, jest } from "@jest/globals";
import Generator from "yeoman-generator";
import helpers from "yeoman-test";

// Test-only stand-ins for real generators (none exists before resource-group, DEV-45):
// each writes a file named after itself, so the test can tell which one ran.
const buildStandInGenerator = (name) =>
  class extends Generator {
    writing() {
      this.fs.write(this.destinationPath(`${name}.txt`), name);
    }
  };

const FirstStandInGenerator = buildStandInGenerator("first-stand-in");
const SecondStandInGenerator = buildStandInGenerator("second-stand-in");

jest.unstable_mockModule("../generators/app/menu.js", () => ({
  MENU_ENTRIES: [
    { Generator: FirstStandInGenerator, group: "Other", name: "First stand-in", path: "first-stand-in/index.js", value: "first-stand-in" },
    { Generator: SecondStandInGenerator, group: "Other", name: "Second stand-in", path: "second-stand-in/index.js", value: "second-stand-in" },
  ],
  MENU_GROUPS: ["Docker", "Pulumi", "Other"],
}));

const { default: AzureGenerator } = await import("../generators/app/index.js");

const run = () =>
  helpers
    .run(AzureGenerator, { resolved: fileURLToPath(new URL("../generators/app/index.js", import.meta.url)) })
    .withAnswers({ project: "second-stand-in" });

describe("yo dzangolab-azure, choosing a generator", () => {
  it("asks the list first, and nothing else", async () => {
    const result = await run();

    expect(result.askedQuestions.map((question) => question.name)).toEqual(["project"]);
  });

  it("shows the list as a `select` prompt, with no `list` deprecation warning", async () => {
    const warn = jest.spyOn(console, "warn");
    const asked = [];

    await run().onGenerator((generator) => {
      const prompt = generator.prompt.bind(generator);

      generator.prompt = (questions) => {
        asked.push(...questions);

        return prompt(questions);
      };
    });

    const list = asked.find((question) => question.name === "project");

    expect(list.type).toBe("select");
    expect(list.message).toBe("What IaC code do you wish to generate?");
    expect(list.choices[0]).toEqual({ separator: "── Other ──", type: "separator" });
    expect(warn).not.toHaveBeenCalled();

    warn.mockRestore();
  });

  it("runs the chosen generator, and only that one", async () => {
    const result = await run();

    result.assertFileContent("second-stand-in.txt", "second-stand-in");
    result.assertNoFile("first-stand-in.txt");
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

    expect(composed).toEqual([{ Generator: SecondStandInGenerator, path: "second-stand-in/index.js" }]);
  });
});
