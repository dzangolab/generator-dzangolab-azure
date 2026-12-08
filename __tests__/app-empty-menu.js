import { fileURLToPath } from "node:url";

import { describe, expect, it, jest } from "@jest/globals";
import helpers from "yeoman-test";

// The menu is empty here on purpose, so these tests keep proving "before any generator exists"
// after the first generator is added to the real menu.
jest.unstable_mockModule("../generators/app/menu.js", () => ({
  buildMenuQuestion: () => {
    throw new Error("the menu must not be shown when it is empty");
  },
  MENU_ENTRIES: [],
}));

const { default: AzureGenerator } = await import("../generators/app/index.js");

const run = (logged = []) =>
  helpers
    .run(AzureGenerator, { resolved: fileURLToPath(new URL("../generators/app/index.js", import.meta.url)) })
    .onGenerator((generator) => {
      generator.log = (message) => logged.push(message);
    });

describe("yo dzangolab-azure, before any generator exists", () => {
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
