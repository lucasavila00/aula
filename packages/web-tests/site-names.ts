// The names of the files of a site as a page finds them: each name has the hash of the content of its
// file, so a test reads it from the file that names it.
import { readdirSync, readFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import type { SiteList } from "aula-engine";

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

/** Gets the text at a URL. */
type Get = (url: string) => Promise<string>;

/** The site list that the page at `page` (`<site>/<video>/`) names. `get` reads a file of the site. */
async function siteListOf(page: string, get: Get): Promise<SiteList> {
  const list = /"list":"([^"]+)"/.exec(await get(page))?.[1];
  if (list == null) throw new Error(`the page ${page} names no site list`);
  return JSON.parse(await get(new URL(`../${list}`, page).href));
}

/** The URL of the manifest of the bundle of the video whose page is at `page` (`<site>/<video>/`), from the
 * site list. `get` reads a file of the site. */
export async function manifestUrl(page: string, get: Get): Promise<string> {
  const { pathname } = new URL(page);
  const id = decodeURIComponent(pathname.split("/").at(-2) ?? "");
  const video = (await siteListOf(page, get)).playlists
    .flatMap((playlist) => playlist.videos)
    .find((one) => one.id === id);
  if (video == null) throw new Error(`the site list of ${page} has no video ${id}`);
  return new URL(video.manifest, page).href;
}

/** The text of the file of a site at a `file:` URL. */
const read: Get = (url) => readFile(new URL(url.endsWith("/") ? `${url}index.html` : url), "utf8");

/** The name of the manifest of the video `id` of the site of the fixtures, and its content. */
export async function fixtureManifest(id: string): Promise<{ name: string; json: { media: Record<string, string> } }> {
  const page = pathToFileURL(join(FIXTURES_SITE, id, "/")).href;
  const url = await manifestUrl(page, read);
  return { name: url.slice(page.length), json: JSON.parse(await read(url)) };
}

/** The files `asked` (paths on a host) with no hash in their names, each one time. */
export const withNoHash = (asked: readonly string[]): string[] =>
  [...new Set(asked.map((path) => path.replace(/^\//, "").replace(/-[0-9a-f]{8}(\.\w+)$/, "$1")))].toSorted();

/** The files of the site and of the player that the page of a prebuilt video asks for before its first picture, with
 * the size of each one with gzip. A name has no hash, and the page itself has the empty name (prebuilt.spec.ts). */
export const FIRST_LOAD: Readonly<Record<string, number>> = {
  "": 8405,
  "aula-npm/assets/app.css": 36_296,
  "aula-npm/assets/constants.js": 983,
  "aula-npm/assets/contract.js": 460,
  "aula-npm/assets/crash.js": 518,
  "aula-npm/assets/errors.js": 400,
  "aula-npm/assets/icon-html.js": 2279,
  "aula-npm/assets/index.js": 1555,
  "aula-npm/assets/lazy.js": 590,
  "aula-npm/assets/parsers.js": 7934,
  "aula-npm/assets/player-file.js": 246,
  "aula-npm/assets/player-worklet.js": 24_343,
  "aula-npm/assets/preload-helper.js": 114,
  "aula-npm/assets/protocol.js": 55,
  "aula-npm/assets/render-task.js": 6109,
  "aula-npm/assets/rolldown-runtime.js": 448,
  "aula-npm/assets/route.js": 357,
  "aula-npm/assets/run-storage.js": 540,
  "aula-npm/assets/runtime.js": 6090,
  "aula-npm/assets/sampler.wasm": 657_978,
  "aula-npm/assets/saved-worker.js": 4159,
  "aula-npm/assets/scene.js": 123,
  "aula-npm/assets/services.js": 17_258,
  "aula-npm/assets/state-post.js": 455,
  "aula-npm/assets/state.js": 5964,
  "aula-npm/assets/tasks.js": 1057,
  "aula-npm/assets/transfer.js": 2556,
  "aula-npm/assets/ui-catalog.js": 5288,
  "aula-npm/assets/usingCtx.js": 539,
  "aula-npm/assets/video-types.js": 54,
  "aula-npm/assets/views.js": 12_287,
  "aula-npm/assets/voice-files.js": 846,
  "aula-npm/assets/voices.js": 154,
  "aula-npm/assets/wasm.js": 22_831,
  "aula-npm/assets/worker-scope.js": 599,
  "site.json": 6474,
};

/** The files of the player that only the full page downloads, not the card: its entry, and the views with their router. */
export const FULL_PLAYER: readonly string[] = [
  "aula-npm/assets/CSPContext-iv67i0qqhihg8mur.js",
  "aula-npm/assets/index.js",
  "aula-npm/assets/route.js",
  "aula-npm/assets/site.js",
];

/** The files of the player that each prebuilt page downloads: those before the first picture, then the code of React, of
 * the menu and of the error screen. No engine, no `m`, no MathJax and no code of a video, of the build and of a voice.
 * Two files have the name `crash.js`: the data of a crash, before the first picture, and the error screen. */
export const PREBUILT_PLAYER: readonly string[] = [
  ...Object.keys(FIRST_LOAD).filter((name) => name.startsWith("aula-npm/") && !FULL_PLAYER.includes(name)),
  "aula-npm/assets/client.js",
  "aula-npm/assets/settings.js",
  "aula-npm/assets/useButton-ibndjdpj698yerp2.js",
  "aula-npm/assets/useSelector.js",
  "aula-npm/assets/with-selector.js",
];
