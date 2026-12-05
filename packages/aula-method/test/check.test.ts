import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

import { expect, test } from "vitest";

const PACKAGE = fileURLToPath(new URL("..", import.meta.url));

type CheckJson = {
  findings: { message: string }[];
};

/** Runs `aula check --json` on a fixture folder of this kit, as kit authors do. */
function check(folder: string): CheckJson {
  try {
    return JSON.parse(
      execFileSync("npx", ["aula", "check", folder, "--json"], {
        encoding: "utf8",
        cwd: PACKAGE,
      }),
    ) as CheckJson;
  } catch (error) {
    // `aula check` exits with 1 when the project has an error; the JSON is still on stdout.
    return JSON.parse((error as { stdout: string }).stdout) as CheckJson;
  }
}

test(
  "a paragraph with no mechanism gets the warning",
  { timeout: 60_000 },
  () => {
    const { findings } = check("test/fixture");
    expect(findings.map((f) => f.message)).toContain(
      "the paragraph has no mechanism: name the one mechanism that the viewer must understand",
    );
  },
);
