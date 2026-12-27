// `pnpm --filter web-tests sites`: builds the static sites of the web tests (sites.ts) with
// `aula build`, all at the same time. The `test` script runs it before `playwright test`, and CI
// runs it in its own step, with the selected projects in the arguments: only the
// sites that their groups read are built. The servers of playwright.config.ts only serve the
// folders. Each site is built with `--copy-cdn`: it serves the voice and
// music files from its own `aula-cdn/`, which `aula build` fills from the asset cache with the
// product's download. So the web tests never download from the internet (#1530). A failed build
// stops with its error and its exit code.
import { spawn } from "node:child_process";
import { rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { AULA } from "../aula-cli/test/program.ts";
import { selectedGroups } from "./groups.ts";
import { writeHostedSpeech } from "./hosted-speech.ts";
import {
  BASE_PATH,
  BASE_SITE,
  FIXTURES_SITE,
  GOLDEN_METADATA,
  GOLDEN_MIX,
  GOLDEN_SITE,
  GOLDEN_SPEECH,
  HOSTED_METADATA,
  HOSTED_MIX,
  HOSTED_SITE,
  HOSTED_SPEECH,
  OFFLINE_SITE,
  PAGES_SITE,
  PREBUILT_SITE,
  SPANISH_SITE,
} from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

type Site = "pages" | "hosted" | "golden" | "fixtures" | "spanish" | "base" | "offline" | "prebuilt";

/** The project of each site, and the arguments of `aula build` in it. */
const BUILDS: readonly (readonly [Site, string, readonly string[]])[] = [
  ["pages", "fixtures/pages", [PAGES_SITE, "--copy-cdn"]],
  ["hosted", "fixtures/pages", [HOSTED_SITE, "--copy-cdn", "--for-server", HOSTED_METADATA]],
  ["golden", "fixtures", [GOLDEN_SITE, "--for-server", GOLDEN_METADATA]],
  ["fixtures", "fixtures", [FIXTURES_SITE, "--copy-cdn"]],
  ["spanish", "fixtures/language-es", [SPANISH_SITE, "--copy-cdn"]],
  ["base", "fixtures/playlist", [BASE_SITE, "--base", BASE_PATH, "--copy-cdn"]],
  ["offline", "packages/aula-cli/test/fixtures/offline-site", [OFFLINE_SITE, "--copy-cdn"]],
  ["prebuilt", "packages/aula-cli/test/fixtures/offline-site", [PREBUILT_SITE, "--copy-cdn", "--prebuilt"]],
];

/** The sites that each group of tests reads. */
const SITE_OF_GROUP: Readonly<Record<string, readonly Site[]>> = {
  pages: ["pages"],
  site: ["fixtures", "golden"],
  player: ["fixtures", "spanish"],
  base: ["base"],
  offline: ["offline", "prebuilt", "hosted"],
  // The pages site puts the music stems in the asset cache: the fake aula host of the cloud tests serves them.
  cloud: ["fixtures", "pages"],
  "cloud-app": ["hosted"],
};

/** Runs `aula <args>` in the project `project`; resolves to null when it succeeds, else to the reason. */
const aula = (project: string, args: readonly string[]): Promise<string | null | undefined> =>
  new Promise((resolve) => {
    const child = spawn(AULA, args, {
      cwd: path.join(ROOT, project),
      stdio: "inherit",
    });
    child.on("error", (error) => resolve(error.message));
    child.on("exit", (code, signal) =>
      resolve(code === 0 ? null : `exit code ${String(code)}${signal == null ? "" : `, signal ${signal}`}`),
    );
  });

/** The sites of a host: the metadata, the speech and the seconds of a word in it, and the folder of the final sounds. */
const HOSTED: Readonly<Partial<Record<Site, readonly [string, string, number, string]>>> = {
  hosted: [HOSTED_METADATA, HOSTED_SPEECH, 1, HOSTED_MIX],
  golden: [GOLDEN_METADATA, GOLDEN_SPEECH, 0.3, GOLDEN_MIX],
};

/** Builds a site. A host also puts the player in its site, and mixes the final sounds. */
const build = async ([site, project, args]: (typeof BUILDS)[number]): Promise<string | null | undefined> => {
  const failure = await aula(project, ["build", ...args]);
  const hosted = HOSTED[site];
  if (failure != null || hosted == null) return failure;
  const [metadata, speech, seconds, mix] = hosted;
  const player = path.join(args[0] ?? "", "aula-npm");
  await rm(player, { recursive: true, force: true });
  const unwritten = await aula(project, ["player", player]);
  if (unwritten != null) return unwritten;
  await writeHostedSpeech(metadata, speech, seconds);
  return aula(project, ["mix", speech, mix]);
};

const started = performance.now();
const groups = selectedGroups(process.argv.slice(2));
const needed = groups == null ? null : new Set([...groups].flatMap((group) => SITE_OF_GROUP[group] ?? []));
const builds = BUILDS.filter(([site]) => needed == null || needed.has(site));
const results = await Promise.all(builds.map(build));

const failed = builds.flatMap(([, project, args], i) => {
  const reason = results[i];
  return reason == null ? [] : [`${project}: aula build ${args.join(" ")}: ${reason}`];
});
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(
  `The ${String(builds.length)} ${builds.length === 1 ? "site is" : "sites are"} built in ${((performance.now() - started) / 1000).toFixed(1)} s.`,
);
