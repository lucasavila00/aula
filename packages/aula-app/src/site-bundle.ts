// The prebuilt bundle that `aula site` wrote beside the page: `bundle.json` carries the canonical
// `WorkspaceBundle`, the precomputed `videos` list (for immediate sidebar rendering), and the list
// of static `media` asset paths served from `media/<path>`. The page reads it as its type:
// `aula site` wrote it.

import type { WorkspaceBundle } from "@beff/aula-bundle";
import type { Video } from "@beff/aula-project";

import type { FilesLike } from "./capabilities.ts";

/** `bundle.json` written by `aula site`. */
interface SiteBundleJson extends WorkspaceBundle {
  videos?: Video[];
  media?: string[];
}

const encode = (path: string): string => path.split("/").map(encodeURIComponent).join("/");

/** The prebuilt site workspace. `download` fetches bytes at a URL relative to the page; an HTTP
 * error throws. The site never changes, so `bundle.json` and each media file are fetched at most
 * once and there are no changes to watch. */
export function siteBundle(download: (url: string) => Promise<Uint8Array>): FilesLike {
  const text = new TextDecoder();
  interface Loaded {
    bundle: WorkspaceBundle;
    videos: Video[] | null;
    media: Set<string>;
  }
  let loaded: Promise<Loaded> | undefined;
  const load = (): Promise<Loaded> => {
    loaded ??= download("bundle.json").then((bytes) => {
      const parsed: SiteBundleJson = JSON.parse(text.decode(bytes));
      return {
        bundle: {
          name: parsed.name,
          projects: parsed.projects,
          code: parsed.code,
          map: parsed.map,
        },
        videos: parsed.videos ?? null,
        media: new Set(parsed.media ?? []),
      };
    });
    return loaded;
  };
  const cache = new Map<string, Promise<Uint8Array>>();
  const fetchMedia = (path: string): Promise<Uint8Array> => {
    let found = cache.get(path);
    if (!found) {
      found = download(`media/${encode(path)}`);
      cache.set(path, found);
    }
    return found;
  };
  return {
    bundle: async () => ({ _tag: "Right", right: (await load()).bundle }),
    bytes: async (path) => ((await load()).media.has(path) ? fetchMedia(path) : null),
    videos: async () => (await load()).videos,
    watch: () => undefined,
  };
}
