// `pnpm --filter web-tests sites`: builds the 4 static sites of the web tests (sites.ts) with
// `aula site`, all at the same time. The `test` script runs it before `playwright test`, and CI
// runs it in its own step. The servers of playwright.config.ts only serve the folders.
// A failed build stops with its error and its exit code.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

import { BASE_PATH, BASE_SITE, EXAMPLES_SITE, OFFLINE_SITE, PROJECTS_SITE } from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = fileURLToPath(new URL("../aula-cli-src/src/cli.ts", import.meta.url));

/** The arguments of `aula site` for each site. */
const BUILDS: readonly (readonly string[])[] = [
  ["projects", PROJECTS_SITE],
  ["examples", EXAMPLES_SITE],
  ["examples/series", BASE_SITE, "--base", BASE_PATH],
  ["packages/aula-cli-src/src/fixtures/offline-site", OFFLINE_SITE, "--copy-assets"],
];

/** Runs `aula site <args>`; resolves to null when it succeeds, else to the reason. */
const build = (args: readonly string[]): Promise<string | null> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "site", ...args], { cwd: ROOT, stdio: "inherit" });
    child.on("error", (error) => resolve(error.message));
    child.on("exit", (code, signal) =>
      resolve(code === 0 ? null : `exit code ${String(code)}${signal === null ? "" : `, signal ${signal}`}`),
    );
  });

const started = performance.now();
const results = await Promise.all(BUILDS.map(build));
const failed = BUILDS.flatMap((args, i) => {
  const reason = results[i];
  return reason === null || reason === undefined ? [] : [`aula site ${args.join(" ")}: ${reason}`];
});
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(`The ${String(BUILDS.length)} sites are built in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
