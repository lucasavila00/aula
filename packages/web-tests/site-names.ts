// The names of the files of a site as a page finds them: each name has the hash of the content of its
// file, so a test reads it from the file that names it.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import type { SiteList } from "aula-engine";
import type { PageData } from "aula-engine/site";

import { FIXTURES_SITE } from "./sites.ts";

/** The built page of the CLI: each site has its files. */
const PLAYER = fileURLToPath(new URL("../aula-cli/web/site/", import.meta.url));

/** A file of the manifest: a chunk has a name. */
interface ManifestChunk {
  name?: string | null | undefined;
  file: string;
  isEntry?: boolean | null | undefined;
  isDynamicEntry?: boolean | null | undefined;
}

/** The path in a site of the player's chunk `name` (`paint-worker`), from the manifest of its build. */
export function playerChunk(name: string): string {
  const manifest: Record<string, ManifestChunk> = JSON.parse(readFileSync(join(PLAYER, ".vite/manifest.json"), "utf8"));
  const chunk = Object.values(manifest).find(
    (one) => one.name === name && (one.isEntry === true || one.isDynamicEntry === true),
  );
  if (chunk == null) throw new Error(`the build of the player has no chunk ${name}`);
  return `aula-npm/${chunk.file}`;
}

/** The site list of the site of the fixtures, with the name of its file. */
export function fixtureSiteList(): { name: string; list: SiteList } {
  const name = readdirSync(FIXTURES_SITE).find((file) => /^site-[0-9a-f]+\.json$/.test(file));
  if (name == null) throw new Error(`the site in ${FIXTURES_SITE} has no site list`);
  return { name, list: JSON.parse(readFileSync(join(FIXTURES_SITE, name), "utf8")) };
}

/** The data of the root page of the site in `folder`. */
export function pageDataIn(folder: string): PageData {
  const page = readFileSync(join(folder, "index.html"), "utf8");
  return JSON.parse(/<script id="aula-page" type="application\/json">(.*?)<\/script>/.exec(page)?.[1] ?? "");
}

/** The files `asked` (paths on a host) with no hash in their names, each one time. */
export const withNoHash = (asked: readonly string[]): string[] =>
  [...new Set(asked.map((path) => path.replace(/^\//, "").replace(/-[0-9a-f]{8}(\.\w+)$/, "$1")))].toSorted();

/** The files of the site and of the player that the page of a prebuilt video asks for before its first picture, with
 * the size of each one with gzip. A name has no hash, and the page itself has the empty name (prebuilt.spec.ts). */
export const FIRST_LOAD: Readonly<Record<string, number>> = {
  "": 8153,
  "aula-npm/assets/app.css": 36_637,
  "aula-npm/assets/asset-cache.js": 13_301,
  "aula-npm/assets/bitmap-worker.js": 275,
  "aula-npm/assets/bitmaps.js": 1521,
  "aula-npm/assets/capability.js": 1712,
  "aula-npm/assets/index.js": 1582,
  "aula-npm/assets/paint-worker.js": 11_874,
  "aula-npm/assets/player-worklet.js": 24_240,
  "aula-npm/assets/rolldown-runtime.js": 448,
  "aula-npm/assets/sampler.wasm": 743_997,
  "aula-npm/assets/services.js": 41_026,
  "aula-npm/assets/transfer.js": 23_602,
  "aula-npm/assets/wasm.js": 315,
  "aula-npm/assets/worker-scope.js": 1531,
  "site.json": 1126,
};

/** The files of the player that only the full page downloads, not the card: its entry, and the views with their router. */
export const FULL_PLAYER: readonly string[] = [
  "aula-npm/assets/CSPContext-iv67i0qqhihg8mur.js",
  "aula-npm/assets/index.js",
  "aula-npm/assets/site.js",
];

/** The files of the player that each prebuilt page downloads: those before the first picture, then the code of React, of
 * the menu and of the error screen. No engine, no `m`, no MathJax and no code of a video, of the build and of a voice.
 * `crash.js` is the error screen. */
export const PREBUILT_PLAYER: readonly string[] = [
  ...Object.keys(FIRST_LOAD).filter((name) => name.startsWith("aula-npm/") && !FULL_PLAYER.includes(name)),
  "aula-npm/assets/client.js",
  "aula-npm/assets/crash.js",
  "aula-npm/assets/settings.js",
  "aula-npm/assets/useButton-ibndjdpj698yerp2.js",
];
