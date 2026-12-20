// aula's hosted files (the voice weights, the taggers, the music stems) in R2, at
// hosted/<sha256>/<name>. The Worker is a mirror of aula's host: the path of a hosted file ends in
// /<sha256>/<name>, and the first request of a file that R2 does not have gets the same path from
// aula's host, stores it with its SHA-256 (R2 keeps nothing when the bytes have another), and
// answers it. A build mirrors each file of `hosted` of its metadata file (contract 1), by its key.
// The Container (`Hosted` of
// build.ts) and the app (`/…/<sha256>/<name>`, index.ts) read the same files. Two first readers at
// the same time write the same bytes to the same key: there is no lock.

import type { Capabilities } from "@beff/diy";
import { cloud } from "aula-engine/cloud";

import type { BindingsCapability, FetchCapability } from "./capabilities.ts";
import { once } from "./r2.ts";
import { Refusal } from "./tar.ts";

/** The host name of aula's host (`hosted-origin` of the cloud component). */
export const hostedHost = async (): Promise<string> => new URL((await cloud()).hostedOrigin()).hostname;

/** The origin that the Worker gets a hosted file from: aula's host (`hosted-origin` of the cloud
 * component), or `HOSTED_ORIGIN` of the bindings (the fake host of the cloud tests). */
const hostedOrigin = async (capabilities: Capabilities<BindingsCapability>): Promise<string> =>
  capabilities.bindings.HOSTED_ORIGIN == null || capabilities.bindings.HOSTED_ORIGIN === ""
    ? (await cloud()).hostedOrigin()
    : capabilities.bindings.HOSTED_ORIGIN;

/** The path of a hosted file: it ends in /<sha256>/<name>. */
export const HOSTED_PATH = /\/([0-9a-f]{64})\/([^/]+)$/;

/** The hosted file at `path` (`…/<sha256>/<name>`), from R2. When R2 does not have it, it gets
 * the same path from aula's host first (`mirrorHosted`). Null when the path names no hosted file. */
export async function readHosted(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  path: string,
): Promise<{ readonly object: R2ObjectBody } | { readonly refused: Refusal } | null | undefined> {
  const key = hostedKey(path);
  if (key == null) return null;
  const stored = await capabilities.bindings.BUNDLES.get(key);
  if (stored != null) return { object: stored };
  const mirrored = await mirrorHosted(capabilities, path);
  if (mirrored != null && "refused" in mirrored) return mirrored;
  const object = await capabilities.bindings.BUNDLES.get(key);
  if (object == null) throw new Error(`R2 has no ${key} after its put`);
  return { object };
}

/** The key in R2 of the hosted file at `path`, or null when the path names no hosted file. */
function hostedKey(path: string): string | null | undefined {
  const match = HOSTED_PATH.exec(path);
  return match?.[1] == null || match[2] == null ? null : `hosted/${match[1]}/${match[2]}`;
}

/** Makes sure that R2 has the hosted file at `path`: when it does not, gets the same path from
 * aula's host and stores it with its SHA-256. Null when the path names no hosted file;
 * a refusal when aula's host does not have the file or gives other bytes (then R2 keeps nothing
 * of it). */
export async function mirrorHosted(
  capabilities: Capabilities<FetchCapability | BindingsCapability>,
  path: string,
): Promise<{ readonly key: string } | { readonly refused: Refusal } | null | undefined> {
  const key = hostedKey(path);
  const sha256 = HOSTED_PATH.exec(path)?.[1];
  if (key == null || sha256 == null) return null;
  if ((await capabilities.bindings.BUNDLES.head(key)) != null) return { key };
  const url = `${(await hostedOrigin(capabilities)).replace(/\/+$/, "")}${path}`;
  const answer = await capabilities.http(url);
  if (!answer.ok || answer.body == null) {
    await answer.body?.cancel();
    return { refused: new Refusal(502, `${url} gave ${String(answer.status)}`) };
  }
  const lengthText = answer.headers.get("content-length");
  const length = lengthText == null ? Number.NaN : Number(lengthText);
  const stored = await putChecked(
    capabilities,
    key,
    answer.body,
    Number.isSafeInteger(length) && length >= 0 ? length : null,
    sha256,
  );
  return stored ? { key } : { refused: new Refusal(502, `${url} does not have its SHA-256`) };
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
      await capabilities.bindings.BUNDLES.put(key, body, { sha256, ...once() });
      return true;
    }
    const fixed = new FixedLengthStream(length);
    // The error of the pipe, if any, after the put: a refused put cancels the stream.
    const pumping = body.pipeTo(fixed.writable).then(
      () => null,
      (error: unknown) => error,
    );
    await capabilities.bindings.BUNDLES.put(key, fixed.readable, { sha256, ...once() });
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
