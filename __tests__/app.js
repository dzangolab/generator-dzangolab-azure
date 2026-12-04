import { fileURLToPath } from "node:url";

import { describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

// The registry is empty here on purpose, so these tests keep proving "before any generator exists"
// after the first generator is added to the real menu.
jest.unstable_mockModule("../generators/app/menu.js", () => ({
  MENU_ENTRIES: [],
  MENU_GROUPS: ["Docker", "Pulumi", "Other"],
}));

const { default: AzureGenerator, toChoices } = await import("../generators/app/index.js");

const appPath = fileURLToPath(new URL("../generators/app/index.js", import.meta.url));

const buildMenuEntry = (group, value) => ({ group, name: value, value });

describe("toChoices", () => {
  it("shows the groups Docker, Pulumi, Other in that order, each under its own name", () => {
    const choices = toChoices([buildMenuEntry("Other", "vnet"), buildMenuEntry("Pulumi", "pulumi-azure-backend"), buildMenuEntry("Docker", "swarm")]);

    expect(choices).toEqual([
      { separator: "── Docker ──", type: "separator" },
      { name: "swarm", value: "swarm" },
      { separator: "── Pulumi ──", type: "separator" },
      { name: "pulumi-azure-backend", value: "pulumi-azure-backend" },
      { separator: "── Other ──", type: "separator" },
      { name: "vnet", value: "vnet" },
    ]);
  });

  it("keeps the generators of a group in the order they are listed", () => {
    const docker = ["swarm", "leader", "managers", "workers", "ansible"];

    const values = toChoices(docker.map((value) => buildMenuEntry("Docker", value))).map((choice) => choice.value);

    expect(values).toEqual([undefined, ...docker]);
  });

  it("hides a group that has no generator", () => {
    const choices = toChoices([buildMenuEntry("Other", "vnet")]);

    expect(choices.filter((choice) => choice.type === "separator")).toEqual([
      { separator: "── Other ──", type: "separator" },
    ]);
  });

  it("never gives a separator without a name, the generator-dzangolab-iac `undefined` heading", () => {
    const choices = toChoices([buildMenuEntry("Docker", "swarm"), buildMenuEntry("Pulumi", "pulumi-azure-backend"), buildMenuEntry("Other", "vnet")]);

    for (const choice of choices.filter((each) => each.type === "separator")) {
      expect(typeof choice.separator).toBe("string");
    }
  });

  it("gives no choice at all when there is no generator", () => {
    expect(toChoices([])).toEqual([]);
  });
});

describe("yo dzangolab-azure, before any generator exists", () => {
  const run = (logged = []) =>
    helpers.run(AzureGenerator, { resolved: appPath }).onGenerator((generator) => {
      generator.log = (message) => logged.push(message);
    });

  it("asks no question", async () => {
    const result = await run();

    expect(result.askedQuestions).toEqual([]);
  });

  it("says no generator is available yet, and writes no file", async () => {
    const logged = [];
    const result = await run(logged);

    expect(logged).toEqual(["No generators available yet."]);
    expect(Object.keys(result.getSnapshot())).toEqual([]);
  });
});
