// The page's copies of the files that it loads from a host (#956): the narrator's weight file and
// the stems of the music. GitHub Pages sends `max-age=600` and an ETag that changes with each
// deploy, so the HTTP cache asks again after 10 minutes and downloads again after a deploy. So
// the page keeps each file in Cache Storage by its URL. The URL holds the SHA-256 of the file
// (`<host><sha256>/<file>`), so a kept copy is never old. The page checks the SHA-256 of each
// download before it keeps it. A page that is not a secure context (for example `aula web` on a
// LAN address over http) has no Cache Storage and no SubtleCrypto: it uses the network only.

/** The name of the page's cache of hosted files. The early script of the weight file
 * (narrator/early.ts) opens it too. */
export const ASSET_CACHE = "aula-assets";

/** What the page uses to keep and check the files: undefined when the page does not have it. */
export interface AssetStore {
  caches: CacheStorage | undefined;
  subtle: SubtleCrypto | undefined;
}

/** The store of the global scope (a page or a worker). */
export const globalStore = (): AssetStore => ({
  caches: typeof caches === "undefined" ? undefined : caches,
  subtle: typeof crypto === "undefined" ? undefined : crypto.subtle,
});

/** The kept copy of `url`, or undefined. */
async function kept(store: AssetStore, url: string): Promise<Response | undefined> {
  if (!store.caches) return undefined;
  try {
    return await (await store.caches.open(ASSET_CACHE)).match(url);
  } catch {
    return undefined;
  }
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
 * A wrong file is an error, and its kept copy goes, so that a new load downloads it again. */
export async function keepAsset(store: AssetStore, url: string, bytes: Uint8Array<ArrayBuffer>, sha256: string): Promise<void> {
  if (store.subtle) {
    const got = hex(await store.subtle.digest("SHA-256", bytes));
    if (got !== sha256) {
      if (store.caches) await (await store.caches.open(ASSET_CACHE)).delete(url);
      throw new Error(`${url}: the file has the SHA-256 ${got}, not ${sha256}`);
    }
  }
  if (!store.caches || !store.subtle) return;
  const cache = await store.caches.open(ASSET_CACHE);
  if (await cache.match(url)) return;
  await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
}
