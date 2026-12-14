// The downloads of the narrator's files, with their progress: the bytes that arrived and the
// length of the file. The weight file of aula-voice reports both to the page's splash; the files of
// a Phonon voice (#934) report them to the indicator of the load of the voice.

import type { PinnedFile } from "@beff/aula-narration";
import { attempt } from "@beff/aula-video/pool";

import { type AssetStore, assetResponse, keepAsset } from "../asset-cache.ts";

/** The bytes of `response`'s body. `progress` gets the bytes that arrived, and `total`, at most once
 * in `every` milliseconds by `now`, and once at the end. `total` is the length of the pinned file
 * (`AULA_VOICE_WEIGHTS.bytes`), not the server's `content-length`: a server can send no length, or
 * the length of a compressed body. */
export async function readWithProgress(
  response: Response,
  total: number,
  progress: (received: number, total: number) => void,
  now: () => number,
  every: number,
): Promise<Uint8Array<ArrayBuffer>> {
  progress(0, total);
  if (!response.body) {
    const bytes = new Uint8Array(await response.arrayBuffer());
    progress(bytes.length, total);
    return bytes;
  }
  const chunks: Uint8Array[] = [];
  let received = 0;
  let last = now();
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    const at = now();
    if (at - last >= every) {
      last = at;
      progress(received, total);
    }
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  progress(received, total);
  return bytes;
}

/** `running`, the download of the file at `url` or the read of its body: a failure (a network
 * error, a body cut short) rejects with an error that names the URL (`<url>: <cause>`), as the
 * error screen shows it. There is no retry (#1530). */
export async function namedByUrl<R>(url: string, running: Promise<R>): Promise<R> {
  const got = await attempt(running);
  if (got._tag === "Left") throw new Error(`${url}: ${got.left.message}`, { cause: got.left });
  return got.right;
}

/** What the downloads of the files of the Phonon voices use: the page gives its own. */
export interface PhononDownload {
  /** The host of the Phonon files (src/hosts.ts). */
  host: string;
  /** The page's Cache Storage and SubtleCrypto. */
  store: AssetStore;
  /** The network. */
  fetch(url: string): Promise<Response>;
  /** The time, in milliseconds. */
  now(): number;
  /** Gets the bytes of `file` that arrived. */
  progress(file: PinnedFile, received: number): void;
  /** The bytes for the workers: shared on an isolated page, else a buffer to copy. */
  share(bytes: Uint8Array<ArrayBuffer>): ArrayBuffer | SharedArrayBuffer;
}

/** The files of the Phonon voices: a file is the copy in the Cache Storage, or a download that is
 * checked and then kept (src/asset-cache.ts). A file downloads one time: each later ask gets the
 * same bytes. There is no retry: a failed download goes, so a later pick of the viewer asks again.
 * It rejects with what failed: the file's URL and the cause (`<url>: HTTP 404`). */
export function phononFiles(download: PhononDownload): (file: PinnedFile) => Promise<ArrayBuffer | SharedArrayBuffer> {
  const { host, store } = download;
  const get = async (file: PinnedFile): Promise<ArrayBuffer | SharedArrayBuffer> => {
    const url = `${host}${file.path}`;
    const response = await namedByUrl(
      url,
      assetResponse(store, url, (at) => download.fetch(at)),
    );
    if (!response.ok) throw new Error(`${url}: HTTP ${String(response.status)}`);
    const bytes = await namedByUrl(
      url,
      readWithProgress(
        response,
        file.bytes,
        (received) => {
          download.progress(file, received);
        },
        () => download.now(),
        100,
      ),
    );
    const checked = await keepAsset(store, url, bytes, file.sha256);
    if (checked._tag === "Left") throw new Error(`${file.path}: ${checked.left}`);
    return download.share(bytes);
  };
  /** The downloads of the files, by path: one each. */
  const downloads = new Map<string, Promise<ArrayBuffer | SharedArrayBuffer>>();
  return (file) => {
    let found = downloads.get(file.path);
    if (!found) {
      found = get(file);
      downloads.set(file.path, found);
      void attempt(found).then((result) => {
        if (result._tag === "Left") downloads.delete(file.path);
      });
    }
    return found;
  };
}
