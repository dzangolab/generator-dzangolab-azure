import { describe, expect, it, jest } from "@jest/globals";

import PulumiGenerator from "../generators/pulumi/index.js";
import optionOrPrompt from "../generators/pulumi/optionOrPrompt.js";

const generatorWith = (name, options, props = {}) => {
  const generator = Object.create(PulumiGenerator.prototype);

  return Object.assign(generator, { name, options, props });
};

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

  it("turns \"true\" and \"false\" passed as options into booleans", async () => {
    const context = { options: { location: "FALSE", projectName: "true" }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe(false);
    expect(props.projectName).toBe(true);
  });

  it("keeps a text option and a false option as they are", async () => {
    const context = { options: { location: "westeurope", projectName: false }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe("westeurope");
    expect(props.projectName).toBe(false);
  });

  it("keeps a number option as a number", async () => {
    const context = { options: { location: 3, projectName: "acme-resource-group" }, prompt: jest.fn() };

    const props = await optionOrPrompt.call(context, prompts);

    expect(props.location).toBe(3);
  });
});

describe("PulumiGenerator", () => {
  it("prefixes the default project name when a prefix is set", () => {
    expect(generatorWith("resource-group", { prefix: "acme" })._getDefaultProjectName()).toBe("acme-resource-group");
    expect(generatorWith("resource-group", {})._getDefaultProjectName()).toBe("resource-group");
  });

  it("drops the prefix from the folder name unless asked to keep it", () => {
    const props = { projectName: "acme-resource-group" };

    expect(generatorWith("resource-group", { prefix: "acme" }, props)._getFolderName()).toBe("resource-group");
    expect(
      generatorWith("resource-group", { prefix: "acme", usePrefixInFolderName: true }, props)._getFolderName(),
    ).toBe("acme-resource-group");
  });

  it("keeps a project name that only starts with the prefix letters", () => {
    const props = { projectName: "acmecorp-vnet" };

    expect(generatorWith("vnet", { prefix: "acme" }, props)._getFolderName()).toBe("acmecorp-vnet");
  });

  it("keeps the folder name when there is no prefix", () => {
    expect(generatorWith("resource-group", {}, { projectName: "resource-group" })._getFolderName()).toBe("resource-group");
  });
});
