// The page's copies of the files that it loads from a host (#956): the narrator's weight file and
// the stems of the music (#961). A host such as GitHub Pages sends `max-age=600` and an ETag that
// changes with each deploy, so the HTTP cache asks again after 10 minutes and downloads again
// after a deploy. So the page keeps each file in Cache Storage by its URL. The name of
// the file has the hash of its content (`<name>-<hash>.<ext>`), so a kept copy is never old. The page
// checks the full SHA-256 of each download (asset-check.ts) before it keeps it. A page that is not a secure
// context (for example a site on a LAN address over http) has no Cache Storage and no
// SubtleCrypto: it uses the network only.

import { type Either, settled } from "aula-contract/either";
import { FileError } from "aula-ui/crash";

import { checkAsset } from "./asset-check.ts";

/** The name of the page's cache of hosted files. The early script of the weight file
 * (early.ts, the build's head script) opens it too. */
export const ASSET_CACHE = "aula-assets";

/** What the page uses to keep and check the files: undefined when the page does not have it. */
export interface AssetStore {
  caches: CacheStorage | undefined | null;
  subtle: Pick<SubtleCrypto, "digest"> | undefined | null;
}

/** The response for `url`: its kept copy, or the network (`fetcher`). */
export async function assetResponse(
  store: AssetStore,
  url: string,
  fetcher: (url: string) => Promise<Response>,
): Promise<Response> {
  const kept = store.caches ? await (await store.caches.open(ASSET_CACHE)).match(url) : undefined;
  return kept ?? fetcher(url);
}

/** The bytes of the file at `url` with the SHA-256 `sha256`, from its `response` (`assetResponse`), checked and kept
 * (`keepAsset`). There is no retry: a file that does not load is a `FileError`. */
export async function checkedFile(
  store: AssetStore,
  url: string,
  response: Promise<Response>,
  sha256: string,
): Promise<Uint8Array<ArrayBuffer>> {
  const read = async (): Promise<Uint8Array<ArrayBuffer>> => {
    const answer = await response;
    if (!answer.ok) throw new Error(`HTTP ${String(answer.status)}`);
    return new Uint8Array(await answer.arrayBuffer());
  };
  const bytes = await settled(read());
  if (bytes._tag === "Left") throw new FileError(url, bytes.left);
  const checked = await keepAsset(store, url, bytes.right, sha256);
  if (checked._tag === "Left") throw new FileError(url, new Error(checked.left));
  return bytes.right;
}

/** Checks that `bytes`, the file at `url`, has the SHA-256 `sha256`, and keeps it under `url`.
 * A wrong file is a Left that says why, and its kept copy goes, so that a new load downloads it
 * again. With no SubtleCrypto, the page keeps nothing: it cannot check. */
async function keepAsset(
  store: AssetStore,
  url: string,
  bytes: Uint8Array<ArrayBuffer>,
  sha256: string,
): Promise<Either<string, null>> {
  const checked = await checkAsset(store.subtle, url, bytes, sha256);
  if (!store.caches) return checked;
  const cache = await store.caches.open(ASSET_CACHE);
  if (checked._tag === "Left") {
    await cache.delete(url);
    return checked;
  }
  if (store.subtle && !(await cache.match(url))) {
    await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
  }
  return checked;
}
