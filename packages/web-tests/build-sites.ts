// `pnpm --filter web-tests sites`: builds the static sites of the web tests (sites.ts) with
// `aula site`, all at the same time. The `test` script runs it before `playwright test`, and CI
// runs it in its own step, with the selected projects in `SELECT` or the arguments: only the
// sites that their groups read are built. The servers of playwright.config.ts only serve the
// folders. At the same time it puts every hosted file of English that the player lists (`hosted`
// of aula-player.json) into aula's asset cache, with the product's download: the aula-cloud tests
// copy them into R2. Each site is built with `--copy-assets`: it serves the voice, Phonon and
// music files from its own `aula-assets/`, which `aula site` fills from the asset cache with the
// product's download. So the web tests never download from the internet (#1530). A failed build
// stops with its error and its exit code.
import { spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { Capabilities } from "@beff/diy";
import type { HttpCapability, LogCapability } from "aula-engine/capability";
import { assetCache, type FsCapability, hostedFile } from "aula-voice/node";

import { selectedGroups } from "./groups.ts";
import { BASE_PATH, BASE_SITE, FIXTURES_SITE, OFFLINE_SITE, PAGES_SITE } from "./sites.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const CLI = fileURLToPath(new URL("../aula-cli/src/cli.ts", import.meta.url));

type Site = "pages" | "fixtures" | "base" | "offline";

/** The repository of each site, and the arguments of `aula site` in it. */
const BUILDS: readonly (readonly [Site, string, readonly string[]])[] = [
  ["pages", "fixtures/pages", [PAGES_SITE, "--copy-assets"]],
  ["fixtures", "fixtures", [FIXTURES_SITE, "--copy-assets"]],
  ["base", "fixtures/series", [BASE_SITE, "--base", BASE_PATH, "--copy-assets"]],
  ["offline", "packages/aula-cli/test/fixtures/offline-site", [OFFLINE_SITE, "--copy-assets"]],
];

/** The sites that each group of tests reads. */
const SITE_OF_GROUP: Readonly<Record<string, readonly Site[]>> = {
  pages: ["pages"],
  site: ["fixtures"],
  base: ["base"],
  offline: ["offline"],
  cloud: ["fixtures"],
  "cloud-upgrade": ["fixtures"],
};

/** Runs `aula site <args>` in the repository `repository`; resolves to null when it succeeds, else to
 * the reason. */
const build = ([, repository, args]: readonly [Site, string, readonly string[]]): Promise<string | null | undefined> =>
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

/** The hosted files of English of the player (`hosted.en` of its aula-player.json), each in aula's
 * asset cache: a missing one is downloaded and its SHA-256 checked. Resolves to null, or to the
 * reason of the first that cannot be had. */
async function hostedOfPlayer(): Promise<string | null | undefined> {
  const manifest: unknown = JSON.parse(
    await fs.readFile(path.join(ROOT, "packages/aula-player/dist/aula-player.json"), "utf8"),
  );
  const files: unknown = Reflect.get(Object(Reflect.get(Object(manifest), "hosted")), "en");
  const capabilities = Capabilities.create<FsCapability | HttpCapability | LogCapability>({
    fs: { ...fs, existsSync, statSync, readFileSync },
    http: (url, init) => fetch(url, init?.headers == null ? {} : { headers: init.headers }),
    log: { out: console.log, write: console.log, err: console.error },
  });
  const cache = assetCache(process.env, os.homedir());
  for (const file of Array.isArray(files) ? files : []) {
    const sha256 = String(Reflect.get(Object(file), "sha256"));
    const name = String(Reflect.get(Object(file), "name"));
    const url = String(Reflect.get(Object(file), "url"));
    const got = await hostedFile(capabilities, cache, { path: `${sha256}/${name}`, sha256, url });
    if (got._tag === "Left") return `${got.left.url}: ${got.left.reason}`;
  }
  return null;
}

const started = performance.now();
const groups = selectedGroups([...process.argv.slice(2), ...(process.env.SELECT?.split(/\s+/).filter(Boolean) ?? [])]);
const needed = groups == null ? null : new Set([...groups].flatMap((group) => SITE_OF_GROUP[group] ?? []));
const builds = BUILDS.filter(([site]) => needed == null || needed.has(site));
const results = await Promise.all([...builds.map(build), hostedOfPlayer()]);
const failed = builds.flatMap(([, repository, args], i) => {
  const reason = results[i];
  return reason == null ? [] : [`${repository}: aula site ${args.join(" ")}: ${reason}`];
});
const hosted = results[builds.length];
if (hosted != null) failed.push(`the hosted files of the player: ${hosted}`);
if (failed.length > 0) {
  for (const line of failed) console.error(line);
  process.exit(1);
}
console.log(
  `The ${String(builds.length)} ${builds.length === 1 ? "site is" : "sites are"} built in ${((performance.now() - started) / 1000).toFixed(1)} s.`,
);
