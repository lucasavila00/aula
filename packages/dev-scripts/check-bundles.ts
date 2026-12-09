// `pnpm check:bundles`: no file of the web app's build (packages/aula-cli-src/web/site, made by
// `pnpm install`) uses a feature of the language above the supported browsers (`BROWSERS`, #1051).
// es-check reads each file and compares each feature with the browsers' data. A feature that
// core-js polyfills passes: the build adds each core-js module that the browsers need
// (aula-app's vite.ts). The syntax must be lowered by the build. CI's lint job runs this check.
import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

import { BROWSERS } from "@beff/aula-bundle/browsers";

const SITE = fileURLToPath(new URL("../aula-cli-src/web/site", import.meta.url));

/** The features above the list that the app uses on purpose, each with its reason.
 * - `AtomicsWaitAsync`: Phonon's thread build tests for it, and has a fallback (Firefox 134).
 * - `TopLevelAwait`: only `pool-worker.js` has one, and no module imports it. Safari before 27
 *   fails only when several modules import a module with a top-level await (WebKit bug 242740). */
const IGNORE = ["AtomicsWaitAsync", "TopLevelAwait"];

if (!existsSync(SITE)) throw new Error(`${SITE} does not exist: run pnpm install (it builds the site)`);
// The browserslist names of `BROWSERS`: iOS Safari is `ios_saf`.
const query = [
  `chrome >= ${BROWSERS.chrome}`,
  `edge >= ${BROWSERS.edge}`,
  `firefox >= ${BROWSERS.firefox}`,
  `safari >= ${BROWSERS.safari}`,
  `ios_saf >= ${BROWSERS.ios}`,
].join(", ");
const result = spawnSync(
  "pnpm",
  [
    "exec",
    "es-check",
    "checkBrowser",
    `${SITE}/**/*.js`,
    "--module",
    "--checkFeatures",
    "--ignorePolyfillable=core-js",
    `--ignore=${IGNORE.join(",")}`,
    `--browserslistQuery=${query}`,
  ],
  { cwd: import.meta.dirname, stdio: "inherit" },
);
if (result.error !== undefined) throw result.error;
process.exitCode = result.status ?? 1;
