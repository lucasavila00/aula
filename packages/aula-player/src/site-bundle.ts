// The files of the page: the site list at the site root and the bundle of each video
// (`<video>/`), as `aula build` writes them and `aula dev` serves them (ADR 04). The page's data
// names the site list (`PageData.list`, src/page-data.ts): its name has the hash of its content, so
// a page never reads a list of another build (#1314). The list is a
// `SiteListJson` of aula-engine: what the site lists (its title, its series and their videos, so
// the list shows before the engine loads), every path of the site (the manifest of the bundle of
// each video among them) and the catalog; or the diagnostics of the code, which only `aula dev`
// serves.
//
// A video plays from its bundle: the build worker reads its manifest (`aula-bundle-<hash>.json`,
// which the list names) with the engine, imports its entry file (`code/…`, ADR 16) and reads the
// files that its scenes import (`media/`): the manifest gives the file of each path of the
// repository. The page only downloads the files of the folder. So a bundle plays from any folder
// that the list names. `aula dev` sends an event on `changes` after each change of the files, and
// the page then gets the name of the new list; a static host has no `changes`, so the page gets no
// event there. The article of a video reads the
// loaded video, as the player does (#1283): it waits for the engine with the player. The list has
// every path of the site (`paths`): the page finds a hosted file there, by its SHA-256. A page
// with host data (`aula-host.json` of a site of `aula build`, src/host-data.ts) loads it from the
// `cdn` of the host data and its key; another page from its URL in the list.
//
// The list comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A list that does not decode, or whose shape is not the shape this build reads
// (an old list from a cache, #1314), rejects with `StaleListError`: the app shows "this page
// changed; reload" for it, and no other error path runs.

import { printErrors } from "@beff/client";
import { Lazy, parseJson, settled } from "aula-engine";
import type { PinnedFile, SiteListJson } from "aula-engine";
import type { ListedBundle } from "aula-project";

import type { FilesLike } from "./capabilities.ts";
import type { PageHost } from "./host-data.ts";
import { Parsers } from "./parsers.ts";

/** The site list is not decodable as the shape this build reads: it comes from another build
 * (an old copy in the browser's cache, #1314). A reload fetches a fresh `index.html`, which names
 * this build's files. */
export class StaleListError extends Error {
  constructor(where: string) {
    super(`the site list does not match this page (${where})`);
    this.name = "StaleListError";
  }
}

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** `bytes` decoded as a `SiteListJson` of this build (`Parsers.KeptSiteListJson` of
 * src/parsers.ts), or a `StaleListError` of its failures for any other shape: the reload
 * behavior is the same, only the place named in the error is the parser's. */
function decode(bytes: Uint8Array): SiteListJson {
  const json = parseJson(new TextDecoder().decode(bytes));
  if (json._tag === "Left") throw new StaleListError("not JSON");
  const decoded = Parsers.KeptSiteListJson.safeParse(json.right);
  if (!decoded.success) throw new StaleListError(printErrors(decoded.errors));
  return decoded.data;
}

/** The files of the site at `siteRoot`. `download` gets the bytes at a URL from the site root (an
 * HTTP error throws); `events` calls `changed` at each server-sent event of a URL from the site
 * root, with a function that gets the URL of the new site list; `list` is the URL of the site list
 * from the site root (`PageData.list`); `aula` is the
 * version of aula of this page; `host` is the host data of the page (null: none). A hosted file's
 * URL in the list is from the site root, or absolute. Each file is downloaded at most one time until the next change. A change closes the
 * downloads of the files before it; `await using` closes the last. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  events: (url: string, changed: (list: () => Promise<string>) => Promise<void>) => void,
  list: string,
  aula: string,
  siteRoot: URL,
  host: Promise<PageHost | null | undefined>,
): FilesLike & AsyncDisposable {
  /** The downloads of the files as they are now: a change makes new ones (a lazy does not
   * forget). */
  const downloads = (listUrl: () => Promise<string>) => {
    const lazies = Lazy.scope();
    return {
      lazies,
      site: lazies.async(async () => {
        const json = decode(await download(await listUrl()));
        if (json._tag === "Left")
          return { json, bundles: new Map<string, ListedBundle>(), hosted: new Map<string, string>() };
        const data = await host;
        const hosted = new Map(
          json.right.paths.hosted.map((file) => [
            file.sha256,
            data == null ? new URL(file.url, siteRoot).href : new URL(file.key, data.cdn).href,
          ]),
        );
        const bundles = new Map(json.right.paths.videos.map((video) => [video.id, video]));
        return { json, bundles, hosted };
      }),
      file: lazies.keyed((url: string) => download(url)),
    };
  };
  let now = downloads(() => Promise.resolve(list));
  const bundleOf = async (video: string): Promise<ListedBundle> => {
    const listed = (await now.site()).bundles.get(video);
    if (listed == null) throw new Error(`the site has no video ${video}`);
    return listed;
  };
  const read = async (video: string, path: string): Promise<Uint8Array> => {
    const { bundle } = await bundleOf(video);
    return now.file(`${bundle}${encode(path)}`);
  };
  const readMedia = async (video: string, path: string): Promise<Uint8Array> => {
    const { manifest } = await bundleOf(video);
    const json = parseJson(new TextDecoder().decode(await read(video, manifest)));
    if (json._tag === "Left") throw json.left;
    const parsed = Parsers.BundleMedia.safeParse(json.right);
    if (!parsed.success) throw new Error(`the manifest of the video ${video}: ${printErrors(parsed.errors)}`);
    const file = parsed.data.media[path];
    if (file == null) throw new Error(`the bundle of the video ${video} has no file ${path}`);
    return read(video, file);
  };
  return {
    root: siteRoot.href,
    videos: async () => {
      const { json, bundles } = await now.site();
      if (json._tag === "Left") return json;
      const videos = [...bundles.values()].map(({ id, bundle, manifest }) => ({ id, bundle, manifest }));
      return { _tag: "Right", right: { aula, videos } };
    },
    // `now` again after the wait: a change may have closed the downloads of before.
    file: (video, path) => settled(read(video, path)),
    media: (video, path) => settled(readMedia(video, path)),
    listing: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") return json;
      const { root, title, description, series } = json.right;
      return { _tag: "Right", right: { root, title, description, series } };
    },
    catalog: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") throw new Error("the site list has diagnostics: it has no catalog");
      return json.right.catalog;
    },
    host: () => host,
    hostedUrl: async (file: Pick<PinnedFile, "name" | "sha256">) => {
      const url = (await now.site()).hosted.get(file.sha256);
      if (url == null) throw new Error(`the site has no hosted file ${file.name} (${file.sha256})`);
      return url;
    },
    watch: (changed) => {
      events("changes", async (newList) => {
        const before = now;
        now = downloads(newList);
        changed();
        await before.lazies[Symbol.asyncDispose]();
      });
    },
    [Symbol.asyncDispose]: () => now.lazies[Symbol.asyncDispose](),
  };
}
