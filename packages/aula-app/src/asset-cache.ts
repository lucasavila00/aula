// The page's copies of the narrator's weight file and the stems of the music (#961). The site
// serves them, and GitHub Pages sends `max-age=600` and an ETag that changes with each deploy:
// so the HTTP cache asks again after 10 minutes, and downloads every file again after a deploy.
// So the page keeps each file in Cache Storage by its URL. Each URL changes with its content: the
// weight file's name holds its SHA-256 (`AULA_VOICE_WEIGHTS.path`), and a stem's path holds the
// release of the library (`musicPath`), so a kept copy is never old. The page checks the SHA-256
// of each download before it keeps it. A page that is not a secure context (for example `aula
// web` on a LAN address over http) has no Cache Storage and no SubtleCrypto: it uses the network
// only.

import type { Either } from "@beff/aula-core/errors";

/** The name of the page's cache of the weight file and the stems. The early script of the weight file
 * (narrator/early.ts) opens it too. */
export const ASSET_CACHE = "aula-assets";

/** What the page uses to keep and check the files: undefined when the page does not have it. */
export interface AssetStore {
  caches: CacheStorage | undefined;
  subtle: SubtleCrypto | undefined;
}

/** The kept copy of `url`, or undefined. */
async function kept(store: AssetStore, url: string): Promise<Response | undefined> {
  if (!store.caches) return undefined;
  return (await store.caches.open(ASSET_CACHE)).match(url);
}

/** The response for `url`: its kept copy, or the network (`fetcher`). */
export async function assetResponse(
  store: AssetStore,
  url: string,
  fetcher: (url: string) => Promise<Response>,
): Promise<Response> {
  return (await kept(store, url)) ?? fetcher(url);
}

const hex = (digest: ArrayBuffer): string =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** Checks that `bytes`, the file at `url`, has the SHA-256 `sha256`, and keeps it under `url`.
 * A wrong file is a Left that says why, and its kept copy goes, so that a new load downloads it
 * again. */
export async function keepAsset(
  store: AssetStore,
  url: string,
  bytes: Uint8Array<ArrayBuffer>,
  sha256: string,
): Promise<Either<string, null>> {
  if (store.subtle) {
    const got = hex(await store.subtle.digest("SHA-256", bytes));
    if (got !== sha256) {
      if (store.caches) await (await store.caches.open(ASSET_CACHE)).delete(url);
      return { _tag: "Left", left: `${url}: the file has the SHA-256 ${got}, not ${sha256}` };
    }
  }
  if (!store.caches || !store.subtle) return { _tag: "Right", right: null };
  const cache = await store.caches.open(ASSET_CACHE);
  if (!(await cache.match(url))) {
    await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
  }
  return { _tag: "Right", right: null };
}
