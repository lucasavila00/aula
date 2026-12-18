// The downloads of the narrator's files, with their progress: the bytes that arrived and the
// length of the file. The weight file of aula-voice reports both to the page's splash; the files of
// a Phonon voice (#934) report them to the indicator of the load of the voice.

import type { Capabilities } from "@beff/diy";
import type { Either, PinnedFile } from "aula-engine";
import type { ClockCapability, HttpCapability } from "aula-engine/capability";

import { assetResponse, keepAsset } from "../asset-cache.ts";
import type { PageAssetsCapability, PageCapability } from "../capabilities.ts";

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
  try {
    return await running;
  } catch (error: unknown) {
    if (!(error instanceof Error)) throw error;
    throw new Error(`${url}: ${error.message}`, { cause: error });
  }
}

/** Bytes for the workers: shared on an isolated page, else a buffer to copy for each worker that
 * asks. */
export function share(
  capabilities: Capabilities<PageCapability>,
  bytes: Uint8Array<ArrayBuffer>,
): ArrayBuffer | SharedArrayBuffer {
  if (!capabilities.page.isolated) return bytes.buffer;
  const shared = new Uint8Array(new SharedArrayBuffer(bytes.byteLength));
  shared.set(bytes);
  return shared.buffer;
}

/** The hosted file `file` (a file of a Phonon voice or of a tagger) for the workers: the copy in the
 * page's Cache Storage, or a download from `url` (its hosted file in the site bundle) that is
 * checked and then kept (src/asset-cache.ts). `progress` gets the bytes that arrived. The page's
 * pool asks for each file one time (its `shared` values are lazies of its scope), and keeps a
 * failure. There is no retry. Its Left is what failed: the file's URL and the cause
 * (`<url>: HTTP 404`). */
export async function hostedFile(
  capabilities: Capabilities<ClockCapability | HttpCapability | PageAssetsCapability | PageCapability>,
  file: PinnedFile,
  url: string,
  progress: (received: number) => void,
): Promise<Either<string, ArrayBuffer | SharedArrayBuffer>> {
  const store = capabilities.assets.cache;
  const response = await namedByUrl(
    url,
    assetResponse(store, url, (at) => capabilities.http(at)),
  );
  if (!response.ok) return { _tag: "Left", left: `${url}: HTTP ${String(response.status)}` };
  const bytes = await namedByUrl(
    url,
    readWithProgress(response, file.bytes, progress, () => capabilities.clock.now(), 100),
  );
  const checked = await keepAsset(store, url, bytes, file.sha256);
  if (checked._tag === "Left") return { _tag: "Left", left: `${file.name}: ${checked.left}` };
  return { _tag: "Right", right: share(capabilities, bytes) };
}
