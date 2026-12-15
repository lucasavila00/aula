// aula's mark has one source in the repository (#1532): packages/aula-engine/src/mark.svg. Every
// other form of it is derived at build time (packages/aula-engine/src/mark.ts), so replacing the
// logo is replacing that file. No other file of the repository holds its path data.
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const SOURCE = "packages/aula-engine/src/mark.svg";

/** The files of the repository (tracked, or new and not ignored) that contain `text`. `git grep`
 * exits with 1 and prints nothing when no file has it. */
function filesWith(text: string): string[] {
  return spawnSync("git", ["grep", "--untracked", "-l", "-F", "-e", text], { cwd: ROOT, encoding: "utf8" })
    .stdout.split("\n")
    .filter((f) => f !== "");
}

test("only mark.svg holds the path data of aula's mark", () => {
  const shapes = [...readFileSync(`${ROOT}${SOURCE}`, "utf8").matchAll(/\bd="([^"]+)"/g)].map((m) => m[1] ?? "");
  expect(shapes.length).toBeGreaterThan(0);
  expect(shapes.map((shape) => [shape, filesWith(shape)])).toEqual(shapes.map((shape) => [shape, [SOURCE]]));
});
