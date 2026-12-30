// `pnpm --filter web-tests sites`: builds the static sites of the web tests (sites.ts) with
// `aula build`, all at the same time, and then the sites of the hosts (hosted-site.ts), which start with the
// files that those builds put in the asset cache. The `test` script runs it before `playwright test`, and CI
// runs it in its own step, with the selected projects in the arguments: only the
// sites that their groups read are built. The servers of playwright.config.ts only serve the
// folders. Each static site is built with `--copy-cdn`: it serves the voice and
// music files from its own `aula-cdn/`, which `aula build` fills from the asset cache with the
// product's download. So the web tests never download from the internet (#1530). A failed build
// stops with its error and its exit code.
// The group `cloud-app` also reads the files of the web app of aula-cloud (app-server.ts), which it builds first.
import { execFile, spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

import { FIXTURES } from "checkout-program/copied-fixture";
import { AULA } from "checkout-program/program";
import { selectedGroups } from "./groups.ts";
import { buildHosted } from "./hosted-site.ts";
import {
  BASE_PATH,
  BASE_SITE,
  FIXTURES_SITE,
  GOLDEN_SITE,
  HOSTED_SITE,
  OFFLINE_SITE,
  PAGES_SITE,
  PREBUILT_SITE,
  SPANISH_SITE,
} from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

type Site = "pages" | "hosted" | "golden" | "fixtures" | "spanish" | "base" | "offline" | "prebuilt";

/** The project of each static site, and the arguments of `aula build` in it. */
const BUILDS: readonly (readonly [Site, string, readonly string[]])[] = [
  ["pages", "fixtures/pages", [PAGES_SITE, "--copy-cdn"]],
  ["fixtures", "fixtures", [FIXTURES_SITE, "--copy-cdn"]],
  ["spanish", "fixtures/language-es", [SPANISH_SITE, "--copy-cdn"]],
  ["base", "fixtures/playlist", [BASE_SITE, "--base", BASE_PATH, "--copy-cdn"]],
  ["offline", "packages/aula-cli/test/fixtures/offline-site", [OFFLINE_SITE, "--copy-cdn"]],
  ["prebuilt", "packages/aula-cli/test/fixtures/offline-site", [PREBUILT_SITE, "--copy-cdn", "--prebuilt"]],
];

/** The sites that each group of tests reads. */
const SITE_OF_GROUP: Readonly<Record<string, readonly Site[]>> = {
  pages: ["pages"],
  site: ["fixtures"],
  golden: ["golden"],
  player: ["fixtures", "spanish"],
  base: ["base"],
  offline: ["offline", "prebuilt", "hosted"],
  // The pages site puts the music stems in the asset cache: the fake aula host of the cloud tests serves them.
  cloud: ["fixtures", "pages"],
  // Only for the voice files, which its build puts in the asset cache.
  "one-vm": ["base"],
  "cloud-app": ["hosted"],
};

/** The project of each site of a host, its folder, and the seconds of a word in its speech. */
const HOSTED: readonly (readonly [Site, string, string, number])[] = [
  ["hosted", path.join(FIXTURES, "pages"), HOSTED_SITE, 1],
  ["golden", FIXTURES, GOLDEN_SITE, 0.3],
];

/** Runs `aula <args>` in the project `project`, with more variables of the environment `env`; resolves to null when it
 * succeeds, else to the reason. */
const aula = (
  project: string,
  args: readonly string[],
  env?: Readonly<Record<string, string>> | null | undefined,
): Promise<string | null | undefined> =>
  new Promise((resolve) => {
    const child = spawn(AULA, args, {
      cwd: path.resolve(ROOT, project),
      stdio: "inherit",
      // Not the settings of the person who runs the tests.
      env: { ...process.env, XDG_CONFIG_HOME: "/nonexistent", ...env },
    });
    child.on("error", (error) => resolve(error.message));
    child.on("exit", (code, signal) =>
      resolve(code === 0 ? null : `exit code ${String(code)}${signal == null ? "" : `, signal ${signal}`}`),
    );
  });

const started = performance.now();
const groups = selectedGroups(process.argv.slice(2));
const needed = groups == null ? null : new Set([...groups].flatMap((group) => SITE_OF_GROUP[group] ?? []));
const isNeeded = (site: Site) => needed == null || needed.has(site);
if (groups == null || groups.has("cloud-app"))
  await promisify(execFile)("pnpm", ["--dir", path.join(ROOT, "packages/aula-cloud-client"), "build"]);
const statics = BUILDS.filter(([site]) => isNeeded(site)).map(async ([, project, args]) => {
  const reason = await aula(project, ["build", ...args]);
  return reason == null ? null : `${project}: aula build ${args.join(" ")}: ${reason}`;
});
const reasons = await Promise.all(statics);
const hosts = HOSTED.filter(([site]) => isNeeded(site)).map(async ([, project, site, seconds]) => {
  const reason = await buildHosted(project, site, seconds, aula);
  return reason == null ? null : `${project}: the site of a host: ${reason}`;
});
reasons.push(...(await Promise.all(hosts)));
const failed = reasons.filter((reason) => reason != null);
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(
  `The ${String(reasons.length)} ${reasons.length === 1 ? "site is" : "sites are"} built in ${((performance.now() - started) / 1000).toFixed(1)} s.`,
);
