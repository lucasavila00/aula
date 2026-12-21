// The names of the files of a site as a page finds them: each name has the hash of the content of its
// file, so a test reads it from the file that names it.
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import { FIXTURES_SITE } from "./sites.ts";

/** Gets the text at a URL. */
type Get = (url: string) => Promise<string>;

/** The URL of the manifest of the bundle of the video whose page is at `page` (`<site>/<video>/`): the
 * page names the site list, and the list names the manifest. `get` reads a file of the site. */
export async function manifestUrl(page: string, get: Get): Promise<string> {
  const { pathname } = new URL(page);
  const id = decodeURIComponent(pathname.split("/").at(-2) ?? "");
  const list = /"list":"([^"]+)"/.exec(await get(page))?.[1];
  if (list == null) throw new Error(`the page ${page} names no site list`);
  const json: { right: { paths: { videos: { id: string; manifest: string }[] } } } = JSON.parse(
    await get(new URL(`../${list}`, page).href),
  );
  const video = json.right.paths.videos.find((one) => one.id === id);
  if (video == null) throw new Error(`the site list ${list} has no video ${id}`);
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
