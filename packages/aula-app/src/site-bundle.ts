// The files of the page: `bundle.json` and `media/` at the site root, as `aula site` writes them
// and `aula web` serves them (ADR 04). `bundle.json` is a `SiteBundleJson` of @beff/aula-video:
// the canonical `WorkspaceBundle`, the site's title, the list of its videos (so the list shows
// before the engine loads) and the paths of its static media files; or the diagnostics of the
// code, which only `aula web` serves. `aula web` sends an event on `changes` after each change of
// the files; a static host has no `changes`, so the page gets no event there. The article of a video
// is its own file, `<video>/article.json`: the article shows before the engine loads (#1281).

import { type ArticleData, type SiteBundleJson, viewOf } from "@beff/aula-video";

import type { FilesLike } from "./capabilities.ts";

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The files of the site. `download` gets the bytes at a URL from the site root (an HTTP error
 * throws); `events` calls `message` at each server-sent event of a URL from the site root. Each
 * file is downloaded at most one time until the next change. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  events: (url: string, message: () => void) => void,
): FilesLike {
  const text = new TextDecoder();
  let loaded: Promise<{ json: SiteBundleJson; media: Set<string> }> | undefined;
  const load = (): Promise<{ json: SiteBundleJson; media: Set<string> }> => {
    loaded ??= download("bundle.json").then((bytes) => {
      const json: SiteBundleJson = JSON.parse(text.decode(bytes));
      return { json, media: new Set(json._tag === "Right" ? json.right.media : []) };
    });
    return loaded;
  };
  const cache = new Map<string, Promise<Uint8Array>>();
  const media = (path: string): Promise<Uint8Array> => {
    let found = cache.get(path);
    if (!found) {
      found = download(`media/${encode(path)}`);
      cache.set(path, found);
    }
    return found;
  };
  return {
    bundle: async () => {
      const { json } = await load();
      if (json._tag === "Left") return json;
      const { title: _title, videos: _videos, media: _media, ...bundle } = json.right;
      return { _tag: "Right", right: bundle };
    },
    bytes: async (path) => ((await load()).media.has(path) ? media(path) : null),
    listing: async () => {
      const { json } = await load();
      return json._tag === "Right" ? { title: json.right.title, videos: json.right.videos } : null;
    },
    article: async (video) => {
      const data: ArticleData = JSON.parse(text.decode(await download(`${encode(video)}/${viewOf("article").data}`)));
      return data;
    },
    watch: (changed) => {
      events("changes", () => {
        loaded = undefined;
        cache.clear();
        changed();
      });
    },
  };
}
