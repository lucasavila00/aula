// `pnpm --filter web-tests sites`: builds the 4 static sites of the web tests (sites.ts) with
// `aula site`, all at the same time. The `test` script runs it before `playwright test`, and CI
// runs it in its own step. The servers of playwright.config.ts only serve the folders.
// Each site is built with `--copy-assets`: it serves the voice, Phonon and music files from its own
// `aula-assets/`, which `aula site` fills from the asset cache with the product's download. So the
// web tests never download from the internet (#1530). A failed build stops with its error and its
// exit code.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BASE_PATH, BASE_SITE, FIXTURES_SITE, OFFLINE_SITE, PAGES_SITE } from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = fileURLToPath(new URL("../aula-cli/src/cli.ts", import.meta.url));

/** The repository of each site, and the arguments of `aula site` in it. */
const BUILDS: readonly (readonly [string, readonly string[]])[] = [
  ["fixtures/pages", [PAGES_SITE, "--copy-assets"]],
  ["fixtures", [FIXTURES_SITE, "--copy-assets"]],
  ["fixtures/series", [BASE_SITE, "--base", BASE_PATH, "--copy-assets"]],
  ["packages/aula-cli/test/fixtures/offline-site", [OFFLINE_SITE, "--copy-assets"]],
];

/** Runs `aula site <args>` in the repository `repository`; resolves to null when it succeeds, else to
 * the reason. */
const build = ([repository, args]: readonly [string, readonly string[]]): Promise<string | null | undefined> =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [CLI, "site", ...args], {
      cwd: path.join(ROOT, repository),
      stdio: "inherit",
    });
    child.on("error", (error) => resolve(error.message));
    child.on("exit", (code, signal) =>
      resolve(code === 0 ? null : `exit code ${String(code)}${signal == null ? "" : `, signal ${signal}`}`),
    );
  });

const started = performance.now();
const results = await Promise.all(BUILDS.map(build));
const failed = BUILDS.flatMap(([repository, args], i) => {
  const reason = results[i];
  return reason == null ? [] : [`${repository}: aula site ${args.join(" ")}: ${reason}`];
});
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(`The ${String(BUILDS.length)} sites are built in ${((performance.now() - started) / 1000).toFixed(1)} s.`);
