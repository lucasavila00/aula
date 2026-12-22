// aula's CDN files (the voice weights, the text models, the music stems) in R2, at cdn/<key>, where the
// key is the key of the file on aula's CDN (`crates/aula-cdn/hosted.tsv`, ADR 38). The Worker is
// a mirror of aula's CDN: the first request of a key that R2 does not have gets the key from
// `<origin>/aula-cdn/<key>` on aula's CDN, stores it, and answers it. R2 stores each file with its
// SHA-256, and keeps nothing when the bytes have another: the SHA-256 of a row of `cdn` of a metadata
// file (contract 1), or of the manifest (`hosted-sha256` of the cloud component) for a request. A
// repository can have an aula that is newer than the app, with a key that the manifest of the app
// does not have: a request of it gets the answer of aula's CDN, and R2 stores the file when the
// metadata file of the build gives its SHA-256. The CDN is append-only, so a key that
// R2 has with its SHA-256 holds for all time. The Container (`Hosted` of build.ts) and the
// app and the media origin (`/aula-cdn/<key>`, index.ts) read the same files. Two first readers at
// the same time write the same bytes to the same key: there is no lock.

import type { Capabilities } from "@beff/diy";
import { CDN_FOLDER } from "aula-cloud-core";
import { cloud } from "aula-engine/cloud";

import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { ifAbsent } from "./r2.ts";
import { Refusal } from "./tar.ts";

/** The host name of aula's CDN (`hosted-origin` of the cloud component). */
export const hostedHost = async (): Promise<string> => new URL((await cloud()).hostedOrigin()).hostname;

/** The origin that the Worker gets a CDN file from: aula's CDN (`hosted-origin` of the cloud
 * component), or `HOSTED_ORIGIN` of the bindings (the fake CDN of the cloud tests). */
const hostedOrigin = async (capabilities: Capabilities<BindingsCapability>): Promise<string> =>
  capabilities.bindings.HOSTED_ORIGIN == null || capabilities.bindings.HOSTED_ORIGIN === ""
    ? (await cloud()).hostedOrigin()
    : capabilities.bindings.HOSTED_ORIGIN;

/** Whether `key` can be a key of aula's CDN: a relative path with no empty, `.` or `..` part. */
const isKey = (key: string): boolean =>
  key !== "" && !key.includes("\\") && key.split("/").every((part) => part !== "" && part !== "." && part !== "..");

/** The key in R2 of the CDN file `key`. */
const cdnKey = (key: string): string => `cdn/${key}`;

/** The body of a CDN file and its ETag. */
export interface CdnFile {
  readonly body: ReadableStream<Uint8Array>;
  readonly etag: string | null | undefined;
}

/** The CDN file `key`, from R2. When R2 does not have it, it gets the key from aula's CDN first
 * (`mirrorCdn`); a key that the manifest of the app does not have comes from aula's CDN, and R2 does
 * not keep it. Null when `key` is not a key. */
export async function readCdn(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  key: string,
): Promise<{ readonly file: CdnFile } | { readonly refused: Refusal } | null | undefined> {
  if (!isKey(key)) return null;
  const stored = await capabilities.bindings.BUNDLES.get(cdnKey(key));
  if (stored != null) return { file: { body: stored.body, etag: stored.httpEtag } };
  const sha256 = (await cloud()).hostedSha256(key);
  if (sha256 == null) {
    const answer = await fromCdn(capabilities, key);
    return "refused" in answer ? answer : { file: { body: answer.body, etag: answer.headers.get("etag") } };
  }
  const mirrored = await mirrorCdn(capabilities, key, sha256);
  if ("refused" in mirrored) return mirrored;
  const object = await capabilities.bindings.BUNDLES.get(cdnKey(key));
  if (object == null) throw new Error(`R2 has no ${cdnKey(key)} after its put`);
  return { file: { body: object.body, etag: object.httpEtag } };
}

/** The answer of aula's CDN for `key`, or a refusal when it does not have the key. */
async function fromCdn(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  key: string,
): Promise<
  | { readonly url: string; readonly headers: Headers; readonly body: ReadableStream<Uint8Array> }
  | { readonly refused: Refusal }
> {
  const url = `${(await hostedOrigin(capabilities)).replace(/\/+$/, "")}/${CDN_FOLDER}${key}`;
  const answer = await capabilities.http(url);
  if (!answer.ok || answer.body == null) {
    await answer.body?.cancel();
    return { refused: new Refusal(502, `${url} gave ${String(answer.status)}`) };
  }
  return { url, headers: answer.headers, body: answer.body };
}

/** Makes sure that R2 has the CDN file `key` with the SHA-256 `sha256`: when it does not, gets
 * the key from aula's CDN and stores it with its SHA-256. A refusal when `key` is not a key,
 * aula's CDN does not have it or gives other bytes (then R2 keeps nothing of it), or R2 has the key
 * with another SHA-256. */
export async function mirrorCdn(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  key: string,
  sha256: string,
): Promise<{ readonly key: string } | { readonly refused: Refusal }> {
  if (!isKey(key)) return { refused: new Refusal(400, `${key} is not a key of aula's CDN`) };
  const head = await capabilities.bindings.BUNDLES.head(cdnKey(key));
  if (head != null) {
    const stored = head.checksums.sha256;
    if (stored != null && hex(stored) === sha256) return { key };
    return { refused: new Refusal(502, `R2 has ${key} with another SHA-256 than ${sha256}`) };
  }
  const answer = await fromCdn(capabilities, key);
  if ("refused" in answer) return answer;
  const lengthText = answer.headers.get("content-length");
  const length = lengthText == null ? Number.NaN : Number(lengthText);
  const stored = await putChecked(
    capabilities,
    cdnKey(key),
    answer.body,
    Number.isSafeInteger(length) && length >= 0 ? length : null,
    sha256,
  );
  return stored ? { key } : { refused: new Refusal(502, `${answer.url} does not have its SHA-256`) };
}

/** Puts `body` in R2 at `key` when R2 does not have the key, with its SHA-256: R2 checks it, and
 * keeps nothing when the bytes have another SHA-256 (then false). A FixedLengthStream gives R2 the
 * length that the response announced. */
async function putChecked(
  capabilities: Capabilities<BindingsCapability>,
  key: string,
  body: ReadableStream<Uint8Array>,
  length: number | null | undefined,
  sha256: string,
): Promise<boolean> {
  try {
    if (length == null) {
      await capabilities.bindings.BUNDLES.put(key, body, { sha256, ...ifAbsent() });
      return true;
    }
    const fixed = new FixedLengthStream(length);
    // The error of the pipe, if any, after the put: a refused put cancels the stream.
    const pumping = body.pipeTo(fixed.writable).then(
      () => null,
      (error: unknown) => error,
    );
    await capabilities.bindings.BUNDLES.put(key, fixed.readable, { sha256, ...ifAbsent() });
    const pumped = await pumping;
    if (pumped != null) throw pumped;
    return true;
  } catch (error) {
    // R2 refuses a put whose bytes do not have the SHA-256 that it names.
    if (error instanceof Error && /checksum|digest/i.test(error.message)) return false;
    throw error;
  }
}

/** The bytes of `buffer` in hex. */
export const hex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
