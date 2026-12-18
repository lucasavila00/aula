// The files of the page: the site bundle and `media/` at the site root, as `aula site` writes them
// and `aula web` serves them (ADR 04). The page's data names the bundle (`PageData.bundle`,
// src/page-data.ts): its name carries the app build's id, so a new entry script never reads a
// bundle of another build by a fixed name (#1314). The bundle is a `SiteBundleJson` of
// aula-video: the name of the canonical `WorkspaceBundle` and the path of its entry file, what the
// site lists (its title, its series and their videos, so the list shows before the engine loads)
// and the paths of its static media files; or the diagnostics of the code, which only `aula web`
// serves. The code is in `code/` (ADR 16): the build worker imports the entry file to draw a
// thumbnail or to load a video, and the files of the chapters of that video only. `aula web` sends an event on `changes`
// after each change of the files; a static host has no `changes`, so the page gets no event there.
// The article of a video reads the loaded video, as the player does (#1283): it waits for the
// engine with the player. The bundle has every path of the site (`paths`): the page finds the URL
// of a hosted file there, by its SHA-256.
//
// The bundle comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A bundle that does not decode, or whose shape is not the shape this build reads
// (an old bundle from a cache, #1314), rejects with `StaleBundleError`: the app shows "this page
// changed; reload" for it, and no other error path runs.

import { printErrors } from "@beff/client";
import { Lazy, settled } from "aula-engine";
import type { PinnedFile } from "aula-engine";
import type { SiteBundleJson } from "aula-site";

import type { FilesLike } from "./capabilities.ts";
import { Parsers } from "./parsers.ts";

/** The site bundle is not decodable as the shape this build reads: it comes from another build
 * (an old copy in the browser's cache, #1314). A reload fetches a fresh `index.html`, which names
 * this build's files. */
export class StaleBundleError extends Error {
  constructor(where: string) {
    super(`the site bundle does not match this page (${where})`);
    this.name = "StaleBundleError";
  }
}

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** `bytes` decoded as a `SiteBundleJson` of this build (`Parsers.KeptSiteBundleJson` of
 * src/parsers.ts), or a `StaleBundleError` of its failures for any other shape: the reload
 * behavior is the same, only the place named in the error is the parser's. */
function decode(bytes: Uint8Array): SiteBundleJson {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
    // oxlint-disable-next-line aula/no-catch -- bad JSON is a bundle of another build, not an error of this one (#1314); any other error goes up
  } catch (error) {
    if (error instanceof SyntaxError) throw new StaleBundleError("not JSON");
    throw error;
  }
  const decoded = Parsers.KeptSiteBundleJson.safeParse(parsed);
  if (!decoded.success) throw new StaleBundleError(printErrors(decoded.errors));
  return decoded.data;
}

/** The files of the site at `siteRoot`. `download` gets the bytes at a URL from the site root (an
 * HTTP error throws); `events` calls `message` at each server-sent event of a URL from the site
 * root; `bundle` is the URL of the site bundle from the site root (`PageData.bundle`). A hosted
 * file's URL in the bundle is from the site root, or absolute. Each file is downloaded at most one time until the next
 * change. A change closes the downloads of the files before it; `await using` closes the last. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  events: (url: string, message: () => Promise<void>) => void,
  bundle: string,
  siteRoot: URL,
): FilesLike & AsyncDisposable {
  /** The downloads of the files as they are now: a change makes new ones (a lazy does not
   * forget). */
  const downloads = () => {
    const lazies = Lazy.scope();
    return {
      lazies,
      site: lazies.async(async () => {
        const json = decode(await download(bundle));
        if (json._tag === "Left") return { json, media: new Set<string>(), hosted: new Map<string, string>() };
        const hosted = new Map(json.right.paths.hosted.map((file) => [file.sha256, new URL(file.url, siteRoot).href]));
        return { json, media: new Set(json.right.media), hosted };
      }),
      media: lazies.keyed((path: string) => download(`media/${encode(path)}`)),
    };
  };
  let now = downloads();
  const read = async (path: string): Promise<Uint8Array | null | undefined> =>
    (await now.site()).media.has(path) ? now.media(path) : null;
  return {
    bundle: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") return json;
      const {
        root: _root,
        title: _title,
        description: _description,
        series: _series,
        media: _media,
        paths: _paths,
        files: _files,
        catalog: _catalog,
        code,
        ...workspace
      } = json.right;
      return { _tag: "Right", right: { ...workspace, entry: code } };
    },
    // `now` again after the wait: a change may have closed the downloads of before.
    bytes: (path) => settled(read(path)),
    listing: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") return json;
      const { root, title, description, series } = json.right;
      return { _tag: "Right", right: { root, title, description, series } };
    },
    paths: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") throw new Error("the site bundle has diagnostics: it has no paths");
      return json.right.paths;
    },
    catalog: async () => {
      const { json } = await now.site();
      if (json._tag === "Left") throw new Error("the site bundle has diagnostics: it has no catalog");
      return json.right.catalog;
    },
    hostedUrl: async (file: Pick<PinnedFile, "name" | "sha256">) => {
      const url = (await now.site()).hosted.get(file.sha256);
      if (url == null) throw new Error(`the site has no hosted file ${file.name} (${file.sha256})`);
      return url;
    },
    watch: (changed) => {
      events("changes", async () => {
        const before = now;
        now = downloads();
        changed();
        await before.lazies[Symbol.asyncDispose]();
      });
    },
    [Symbol.asyncDispose]: () => now.lazies[Symbol.asyncDispose](),
  };
}
