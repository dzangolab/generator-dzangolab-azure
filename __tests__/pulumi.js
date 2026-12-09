import { fileURLToPath } from "node:url";

import { describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

import PulumiGenerator from "../generators/pulumi/index.js";
import optionOrPrompt from "../generators/pulumi/optionOrPrompt.js";

describe("optionOrPrompt", () => {
  const prompts = [
    { name: "projectName", type: "input" },
    { name: "location", type: "input" },
  ];

  it("asks only the questions not passed as options", async () => {
    const prompt = jest.fn().mockResolvedValue({ location: "germanywestcentral" });
    const context = { options: { projectName: "acme-resource-group" }, prompt };

    const props = await optionOrPrompt.call(context, prompts);

    expect(prompt).toHaveBeenCalledWith([prompts[1]]);
    expect(props.location).toBe("germanywestcentral");
    expect(props.projectName).toBe("acme-resource-group");
  });

  it("asks nothing when every answer was passed", async () => {
    const prompt = jest.fn();
    const context = { options: { location: "westeurope", projectName: "acme-resource-group" }, prompt };

    const props = await optionOrPrompt.call(context, prompts);

    expect(prompt).not.toHaveBeenCalled();
    expect(props.location).toBe("westeurope");
    expect(props.projectName).toBe("acme-resource-group");
  });

  it("turns \"true\" and \"false\" passed for a yes/no question into booleans", async () => {
    const yesNoQuestions = [
      { name: "protect", type: "confirm" },
      { name: "retainOnDelete", type: "confirm" },
    ];
    const context = { options: { protect: "true", retainOnDelete: "FALSE" }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, yesNoQuestions);

    expect(props.protect).toBe(true);
    expect(props.retainOnDelete).toBe(false);
  });

  it("keeps \"true\" and \"false\" passed for a text question as text", async () => {
    const context = { options: { location: "FALSE", projectName: "true" }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe("FALSE");
    expect(props.projectName).toBe("true");
  });

  it("keeps a text option and a false option as they are", async () => {
    const context = { options: { location: "westeurope", projectName: false }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe("westeurope");
    expect(props.projectName).toBe(false);
  });

  it("gives a later question's default the answers passed as options", async () => {
    const prompt = jest.fn().mockResolvedValue({});
    const context = { options: { projectName: "acme-resource-group" }, prompt };
    const resourceGroupNameQuestion = { default: (answers) => answers.projectName, name: "resourceGroupName" };

    await optionOrPrompt.call(context, [prompts[0], resourceGroupNameQuestion]);

    const [[askedQuestions]] = prompt.mock.calls;
    expect(askedQuestions[0].default({})).toBe("acme-resource-group");
  });

  it("lets a typed answer win over an option of the same name in a later question's default", async () => {
    const prompt = jest.fn().mockResolvedValue({});
    const context = { options: { projectName: "acme-resource-group" }, prompt };
    const echoQuestion = { default: (answers) => answers.projectName, name: "echo" };

    await optionOrPrompt.call(context, [prompts[0], echoQuestion]);

    const [[askedQuestions]] = prompt.mock.calls;
    expect(askedQuestions[0].default({ projectName: "typed" })).toBe("typed");
  });

  it("keeps a number option as a number", async () => {
    const context = { options: { location: 3, projectName: "acme-resource-group" }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe(3);
  });
});

describe("PulumiGenerator", () => {
  it("takes the three common answers as options, and no prefix, environment or stack config switch", async () => {
    const runContext = helpers.create(PulumiGenerator, { resolved: fileURLToPath(new URL("../generators/pulumi/index.js", import.meta.url)) });
    await runContext.build();
    const optionNames = Object.keys(runContext.generator._options);

    expect(optionNames).toEqual(expect.arrayContaining(["folderName", "projectName", "stackName"]));
    for (const removedOption of ["createStackConfig", "environment", "prefix", "usePrefixInFolderName"]) {
      expect(optionNames).not.toContain(removedOption);
    }
  });
});
