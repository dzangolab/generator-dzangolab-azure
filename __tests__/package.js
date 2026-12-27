import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, it } from "@jest/globals";

const cwd = fileURLToPath(new URL("..", import.meta.url));
const run = (command, args) => execFileSync(command, args, { cwd, encoding: "utf8" });

// npm leaves some files out of the package without a warning, such as every .gitignore.
it("packs every file of the generators", () => {
  const [{ files }] = JSON.parse(run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"]));
  const paths = files.map(({ path }) => path);
  const tracked = run("git", ["ls-files", "generators"]).trim().split("\n");

  expect(tracked.filter((path) => !paths.includes(path))).toEqual([]);
});
