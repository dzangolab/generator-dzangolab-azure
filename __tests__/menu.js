import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "@jest/globals";

import { buildMenuQuestion, MENU_ENTRIES, MENU_GROUPS, toChoices } from "../generators/app/menu.js";

const appFolder = new URL("../generators/app/", import.meta.url);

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
});

describe("buildMenuQuestion", () => {
  it("asks which generator to run as a `select` prompt, not the deprecated `list`", () => {
    const question = buildMenuQuestion([buildMenuEntry("Other", "vnet")]);

    expect(question).toMatchObject({ message: "What IaC code do you wish to generate?", name: "project", type: "select" });
  });
});

describe("the menu", () => {
  it("puts every generator in one of the groups Docker, Pulumi, Other, so none is silently hidden", () => {
    for (const menuEntry of MENU_ENTRIES) {
      expect(MENU_GROUPS).toContain(menuEntry.group);
    }
  });

  it("gives every generator a path, relative to generators/app/, that exists", () => {
    for (const menuEntry of MENU_ENTRIES) {
      expect(existsSync(fileURLToPath(new URL(menuEntry.path, appFolder)))).toBe(true);
    }
  });
});
