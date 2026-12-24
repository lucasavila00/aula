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

/** The path in a site of the player's chunk `name` (`pool-worker`), from the manifest of its build. */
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
  const video = (await siteListOf(page, get)).series.flatMap((series) => series.videos).find((one) => one.id === id);
  if (video == null) throw new Error(`the site list of ${page} has no video ${id}`);
  return new URL(video.manifest, page).href;
}

/** The text of the file of a site at a `file:` URL. */
const read: Get = (url) => readFile(new URL(url.endsWith("/") ? `${url}index.html` : url), "utf8");

/** The name of the manifest of the video `id` of the site of the fixtures, and its content. */
export async function fixtureManifest(
  id: string,
): Promise<{ name: string; json: { entry: string; media: Record<string, string> } }> {
  const page = pathToFileURL(join(FIXTURES_SITE, id, "/")).href;
  const url = await manifestUrl(page, read);
  return { name: url.slice(page.length), json: JSON.parse(await read(url)) };
}

/** The files `asked` (paths on a host) with no hash in their names, each one time. */
export const withNoHash = (asked: readonly string[]): string[] =>
  [...new Set(asked.map((path) => path.replace(/^\//, "").replace(/-[0-9a-f]{8}(\.\w+)$/, "$1")))].toSorted();

/** The files of the player that each prebuilt page downloads: no engine, no `m`, no MathJax and no code of a video, of the
 * build and of a voice. The full page and the card each have an entry of their own too. */
export const PREBUILT_PLAYER: readonly string[] = [
  "aula-npm/assets/app.css",
  "aula-npm/assets/capabilities.js",
  "aula-npm/assets/constants.js",
  "aula-npm/assets/contract.js",
  "aula-npm/assets/errors.js",
  "aula-npm/assets/lazy.js",
  "aula-npm/assets/page-mode.js",
  "aula-npm/assets/parsers.js",
  "aula-npm/assets/player-file.js",
  "aula-npm/assets/player-worklet.js",
  "aula-npm/assets/preload-helper.js",
  "aula-npm/assets/protocol.js",
  "aula-npm/assets/render-task.js",
  "aula-npm/assets/rolldown-runtime.js",
  "aula-npm/assets/run-storage.js",
  "aula-npm/assets/runtime.js",
  "aula-npm/assets/sampler.wasm",
  "aula-npm/assets/saved-worker.js",
  "aula-npm/assets/splash.js",
  "aula-npm/assets/state-post.js",
  "aula-npm/assets/state.js",
  "aula-npm/assets/transfer.js",
  "aula-npm/assets/ui-catalog.js",
  "aula-npm/assets/usingCtx.js",
  "aula-npm/assets/video-types.js",
  "aula-npm/assets/voice-files.js",
  "aula-npm/assets/voice.js",
  "aula-npm/assets/voices.js",
  "aula-npm/assets/worker-scope.js",
];
