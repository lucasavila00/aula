// `pnpm --filter web-tests sites`: builds the static sites of the web tests (sites.ts) with
// `aula build`, all at the same time. The `test` script runs it before `playwright test`, and CI
// runs it in its own step, with the selected projects in `SELECT` or the arguments: only the
// sites that their groups read are built. The servers of playwright.config.ts only serve the
// folders. Each site is built with `--copy-cdn`: it serves the voice, Phonon and
// music files from its own `aula-cdn/`, which `aula build` fills from the asset cache with the
// product's download. So the web tests never download from the internet (#1530). A failed build
// stops with its error and its exit code.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import { type AssetsCapability, memoryStorage, type PinnedFile, type RunStorageCapability } from "aula-engine";
import type { HttpCapability } from "aula-engine/capability";
import { diskFiles } from "aula-engine/test";
import { assetCache, type FsCapability, hostedBytes } from "aula-voice/program";

import { AULA } from "../aula-cli/test/program.ts";
import { selectedGroups } from "./groups.ts";
import { HOSTED_ORIGIN } from "./hosts.ts";
import { BASE_PATH, BASE_SITE, FIXTURES_SITE, OFFLINE_SITE, PAGES_SITE, SPANISH_SITE } from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));

type Site = "pages" | "fixtures" | "spanish" | "base" | "offline";

/** The repository of each site, and the arguments of `aula build` in it. */
const BUILDS: readonly (readonly [Site, string, readonly string[]])[] = [
  ["pages", "fixtures/pages", [PAGES_SITE, "--copy-cdn"]],
  ["fixtures", "fixtures", [FIXTURES_SITE, "--copy-cdn"]],
  ["spanish", "fixtures/language-es", [SPANISH_SITE, "--copy-cdn"]],
  ["base", "fixtures/series", [BASE_SITE, "--base", BASE_PATH, "--copy-cdn"]],
  ["offline", "packages/aula-cli/test/fixtures/offline-site", [OFFLINE_SITE, "--copy-cdn"]],
];

/** The sites that each group of tests reads. */
const SITE_OF_GROUP: Readonly<Record<string, readonly Site[]>> = {
  pages: ["pages"],
  site: ["fixtures"],
  player: ["fixtures", "spanish"],
  base: ["base"],
  offline: ["offline"],
  // The pages site puts the music stems in the asset cache: the fake aula host of the cloud tests serves them.
  cloud: ["fixtures", "pages"],
  "cloud-server": ["fixtures", "pages"],
};

/** Runs `aula build <args>` in the repository `repository`; resolves to null when it succeeds, else to
 * the reason. */
const build = ([, repository, args]: readonly [Site, string, readonly string[]]): Promise<string | null | undefined> =>
  new Promise((resolve) => {
    const child = spawn(AULA, ["build", ...args], {
      cwd: path.join(ROOT, repository),
      stdio: "inherit",
    });
    child.on("error", (error) => resolve(error.message));
    child.on("exit", (code, signal) =>
      resolve(code === 0 ? null : `exit code ${String(code)}${signal == null ? "" : `, signal ${signal}`}`),
    );
  });

const started = performance.now();
const groups = selectedGroups([...process.argv.slice(2), ...(process.env.SELECT?.split(/\s+/).filter(Boolean) ?? [])]);
const needed = groups == null ? null : new Set([...groups].flatMap((group) => SITE_OF_GROUP[group] ?? []));
const builds = BUILDS.filter(([site]) => needed == null || needed.has(site));
const results = await Promise.all(builds.map(build));

/** The English weight files that older releases of aula pin (the rows of `aula-cdn/hosted.tsv`
 * under the English model folder). The cloud test builds with the first and the last aula of
 * each contract from npm, and its fake aula host serves only the files of the asset cache. */
function olderEnglishWeights(): PinnedFile[] {
  const folder = "aula-cdn/aula-voice/models/aula-voice/";
  return readFileSync(path.join(ROOT, "crates/aula-cdn/hosted.tsv"), "utf8")
    .split("\n")
    .map((line) => line.split("\t"))
    .flatMap(([key = "", sha256 = "", bytes = ""]) =>
      key.startsWith(folder) && key.endsWith("/aula-voice.avw")
        ? [
            {
              host: `${HOSTED_ORIGIN}/${key.slice(0, key.lastIndexOf("/") + 1)}`,
              name: "aula-voice.avw",
              bytes: Number(bytes),
              sha256,
            },
          ]
        : [],
    );
}

if (groups == null || groups.has("cloud") || groups.has("cloud-server")) {
  const bag = Capabilities.create<AssetsCapability | FsCapability | HttpCapability | RunStorageCapability>({
    runStorage: memoryStorage(),
    assets: {
      ...diskFiles,
      hosted: (file: PinnedFile) =>
        Promise.resolve({ _tag: "Left" as const, left: `no hosted file here (${file.name})` }),
    },
    fs: { ...fs, existsSync, statSync, readFileSync },
    http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
  });
  const cache = assetCache(process.env, os.homedir());
  for (const file of olderEnglishWeights()) {
    const got = await hostedBytes(bag, cache, null, file);
    if (got._tag === "Left") {
      console.error(got.left);
      process.exit(1);
    }
  }
}
const failed = builds.flatMap(([, repository, args], i) => {
  const reason = results[i];
  return reason == null ? [] : [`${repository}: aula build ${args.join(" ")}: ${reason}`];
});
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(
  `The ${String(builds.length)} ${builds.length === 1 ? "site is" : "sites are"} built in ${((performance.now() - started) / 1000).toFixed(1)} s.`,
);
