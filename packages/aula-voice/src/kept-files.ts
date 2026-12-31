// The files that the page downloads from a host, and keeps: the weights of a voice are about 30 MB (#956). A host such as
// GitHub Pages sends `max-age=600` and an ETag that changes with each deploy, so the HTTP cache asks again after 10 minutes
// and downloads again after a deploy. So the page keeps each file in Cache Storage by its URL. The name of
// the file has the hash of its content (`<name>-<hash>.<ext>`), so a kept copy is never old. The page
// checks the full SHA-256 of each download before it keeps it, and then the older versions of the file go: those with the same
// URL but another hash. A page that is not a secure
// context (for example a site on a LAN address over http) has no Cache Storage and no
// SubtleCrypto: it uses the network only, and does not check.

import { FileError } from "aula-ui/crash";

import { loadFile } from "./load-file.ts";

/** The name of the page's cache of these files. */
const CACHE = "aula-assets";

/** What the page uses to keep and check the files: null when the page does not have it. */
export interface FileStore {
  readonly caches: Pick<CacheStorage, "open"> | undefined | null;
  readonly subtle: Pick<SubtleCrypto, "digest"> | undefined | null;
}

/** A file on a host. */
interface HostedFile {
  readonly url: string;
  /** The SHA-256 of its bytes. */
  readonly sha256: string;
}

/** The response for `url`: its kept copy, or the network (`fetcher`). */
export async function keptResponse(
  store: Pick<FileStore, "caches">,
  url: string,
  fetcher: (url: string) => Promise<Response>,
): Promise<Response> {
  const kept = store.caches ? await (await store.caches.open(CACHE)).match(url) : undefined;
  return kept ?? fetcher(url);
}

/** The URL of a file without the hash in its name: the same for each version of the file. */
const unversioned = (url: string): string => url.replace(/-[0-9a-f]+(?=\.[^./]+$)/, "");

const hex = (digest: ArrayBuffer): string =>
  [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");

/** The bytes of `file`, from its `response` (`keptResponse`), checked and kept. There is no retry: a file that does not
 * load is a `FileError`. A wrong file is one too, and its kept copy goes, so that a new load downloads it again. With no
 * SubtleCrypto, the page keeps nothing: it cannot check. */
export async function keptFile(
  store: FileStore,
  { url, sha256 }: HostedFile,
  response: Promise<Response>,
): Promise<Uint8Array<ArrayBuffer>> {
  const bytes = await loadFile(url, async () => {
    const answer = await response;
    if (!answer.ok) throw new Error(`HTTP ${String(answer.status)}`);
    return new Uint8Array(await answer.arrayBuffer());
  });
  if (!store.subtle) return bytes;
  const got = hex(await store.subtle.digest("SHA-256", bytes));
  const cache = store.caches ? await store.caches.open(CACHE) : null;
  if (got !== sha256) {
    await cache?.delete(url);
    throw new FileError(url, new Error(`${url}: the file has the SHA-256 ${got}, not ${sha256}`));
  }
  if (cache != null && !(await cache.match(url))) {
    await cache.put(url, new Response(bytes, { headers: { "Content-Type": "application/octet-stream" } }));
    const kept = (await cache.keys()).map((request) => request.url);
    const older = kept.filter((one) => one !== url && unversioned(one) === unversioned(url));
    await Promise.all(older.map((one) => cache.delete(one)));
  }
  return bytes;
}
