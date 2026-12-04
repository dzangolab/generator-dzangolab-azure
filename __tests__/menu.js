import { describe, expect, it } from "@jest/globals";

import { MENU_ENTRIES, MENU_GROUPS } from "../generators/app/menu.js";

describe("the menu", () => {
  it("puts every generator in one of the groups Docker, Pulumi, Other, so none is silently hidden", () => {
    for (const menuEntry of MENU_ENTRIES) {
      expect(MENU_GROUPS).toContain(menuEntry.group);
    }
  });
});
