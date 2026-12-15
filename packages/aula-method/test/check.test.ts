import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

type CheckJson = {
  findings: { code: string }[];
};

/** True when `value` looks like the JSON of `aula check --json`. */
function isCheckJson(value: unknown): value is CheckJson {
  if (value == null || typeof value !== "object") return false;
  if (!("findings" in value) || !Array.isArray(value.findings)) return false;
  return value.findings.every((f: unknown) => {
    if (f == null || typeof f !== "object" || !("code" in f)) return false;
    return typeof f.code === "string";
  });
}

/** Runs `aula check --json` in a fixture root of this kit, as kit authors do. */
function check(folder: string): CheckJson {
  const run = spawnSync("npx", ["aula", "check", "--json"], {
    encoding: "utf8",
    cwd: path.join(PACKAGE, folder),
  });
  // `aula check` exits with 1 when the project has an error; the JSON is still on stdout.
  const parsed: unknown = JSON.parse(run.stdout);
  if (!isCheckJson(parsed)) throw new Error("aula check --json: unexpected JSON");
  return parsed;
}

test("a paragraph with no mechanism gets the warning", { timeout: 60_000 }, () => {
  const { findings } = check("test/fixture");
  expect(findings.map((f) => f.code)).toContain("method-no-mechanism");
});
