// The files of the page: the site bundle (`bundle-<build id>.json`) and `media/` at the site root,
// as `aula site` writes them and `aula web` serves them (ADR 04). The bundle URL carries the app
// build's id — the folder of the entry chunk (`assets/<id>/index.js`, vite.ts) — so a new entry
// script never reads a bundle of another build by a fixed name (#1314, as #504 for the scripts):
// `index.html` is the only fixed name that pairs them. The bundle is a `SiteBundleJson` of
// @beff/aula-video: the canonical `WorkspaceBundle`, the site's title, the list of its videos (so
// the list shows before the engine loads) and the paths of its static media files; or the
// diagnostics of the code, which only `aula web` serves. `aula web` sends an event on `changes`
// after each change of the files; a static host has no `changes`, so the page gets no event there.
// The article of a video reads the loaded video, as the player does (#1283): it waits for the
// engine with the player.
//
// The bundle comes from a host, so it is not data this build wrote: it is validated here, at the
// load boundary. A bundle that does not decode, or whose shape is not the shape this build reads
// (an old bundle from a cache, #1314), rejects with `StaleBundleError`: the app shows "this page
// changed; reload" for it, and no other error path runs.

import { VIEWS, type SiteBundleJson, type Video, type ViewName } from "@beff/aula-video";

import type { FilesLike } from "./capabilities.ts";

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

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const stringList = (value: unknown): string[] | null =>
  Array.isArray(value) && value.every((one) => typeof one === "string") ? value : null;

/** The videos of a parsed bundle, each with the fields this build reads (`Video` of
 * @beff/aula-video, with its `views` among `VIEWS`), or a `StaleBundleError`. */
function videosOf(value: unknown): Video[] {
  if (!Array.isArray(value)) throw new StaleBundleError("videos is not a list");
  return value.map((raw, at) => {
    const stale = (): never => {
      throw new StaleBundleError(`videos[${String(at)}]`);
    };
    if (!isRecord(raw)) return stale();
    const { id, title, sections, views: rawViews } = raw;
    if (typeof id !== "string" || typeof title !== "string" || !Array.isArray(sections)) return stale();
    const named = sections.map((section) => {
      if (!isRecord(section) || typeof section.id !== "string" || typeof section.title !== "string") {
        return stale();
      }
      return { id: section.id, title: section.title };
    });
    const listed = stringList(rawViews);
    if (listed === null) return stale();
    const views: ViewName[] = [];
    for (const name of listed) {
      const view = VIEWS.find((one) => one.name === name);
      if (view === undefined) return stale();
      views.push(view.name);
    }
    return { id, title, sections: named, views };
  });
}

/** `bytes` decoded as a `SiteBundleJson` of this build, or a `StaleBundleError` for any other
 * shape. */
function decode(bytes: Uint8Array): SiteBundleJson {
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder().decode(bytes));
    // oxlint-disable-next-line aula/no-catch -- bad JSON is a bundle of another build, not an error of this one (#1314); any other error goes up
  } catch (error) {
    if (error instanceof SyntaxError) throw new StaleBundleError("not JSON");
    throw error;
  }
  if (!isRecord(parsed)) throw new StaleBundleError("not an object");
  if (parsed._tag === "Left") {
    const diagnostics = parsed.left;
    if (
      !Array.isArray(diagnostics) ||
      diagnostics.some(
        (one) =>
          !isRecord(one) ||
          (one.severity !== "error" && one.severity !== "warning") ||
          typeof one.message !== "string" ||
          !Array.isArray(one.stack) ||
          !Array.isArray(one.related),
      )
    ) {
      throw new StaleBundleError("left");
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- each diagnostic checked above
    return parsed as SiteBundleJson;
  }
  if (parsed._tag !== "Right") throw new StaleBundleError("_tag");
  const right = parsed.right;
  if (!isRecord(right)) throw new StaleBundleError("right is not an object");
  const { name, code, map, title, includeDrafts } = right;
  if (typeof name !== "string" || typeof code !== "string" || typeof map !== "string" || typeof title !== "string") {
    throw new StaleBundleError("right");
  }
  if (includeDrafts !== undefined && typeof includeDrafts !== "boolean") {
    throw new StaleBundleError("right.includeDrafts");
  }
  const media = stringList(right.media);
  if (media === null) throw new StaleBundleError("right.media");
  return {
    _tag: "Right",
    right: {
      name,
      code,
      map,
      ...(includeDrafts === undefined ? {} : { includeDrafts }),
      title,
      videos: videosOf(right.videos),
      media,
    },
  };
}

/** The files of the site. `download` gets the bytes at a URL from the site root (an HTTP error
 * throws); `events` calls `message` at each server-sent event of a URL from the site root;
 * `bundle` is the URL of the site bundle from the site root (`bundle-<build id>.json`, named from
 * the entry chunk by the entry file). Each file is downloaded at most one time until the next
 * change. */
export function siteFiles(
  download: (url: string) => Promise<Uint8Array>,
  events: (url: string, message: () => void) => void,
  bundle: string,
): FilesLike {
  let loaded: Promise<{ json: SiteBundleJson; media: Set<string> }> | undefined;
  const load = (): Promise<{ json: SiteBundleJson; media: Set<string> }> => {
    loaded ??= download(bundle).then((bytes) => {
      const json = decode(bytes);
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
      const { title: _title, videos: _videos, media: _media, ...workspace } = json.right;
      return { _tag: "Right", right: workspace };
    },
    bytes: async (path) => ((await load()).media.has(path) ? media(path) : null),
    listing: async () => {
      const { json } = await load();
      return json._tag === "Right" ? { title: json.right.title, videos: json.right.videos } : null;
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
