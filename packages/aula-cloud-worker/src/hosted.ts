// aula's hosted files (the voice weights, the taggers, the music stems) in R2, at
// hosted/<sha256>/<name>. The Worker is a mirror of aula's host: the path of a hosted file ends in
// /<sha256>/<name>, and the first request of a file that R2 does not have gets the same path from
// aula's host, stores it with its SHA-256 (R2 keeps nothing when the bytes have another), and
// answers it. A build mirrors the files that its site list names for the bundled voices
// (`hostedUrls`). The Container (`Hosted` of
// build.ts) and the app (`/…/<sha256>/<name>`, index.ts) read the same files. Two first readers at
// the same time write the same bytes to the same key: there is no lock.

import type { Capabilities } from "@beff/diy";
import { cloud } from "aula-engine/cloud";
import { parseJson } from "aula-engine/errors";

import type { FetchCapability } from "./capabilities.ts";
import { type Env } from "./env.ts";
import { Parsers } from "./parsers.ts";
import { once } from "./r2.ts";
import { Refusal } from "./tar.ts";

/** The host name of aula's host (`hosted-origin` of the cloud component). */
export const hostedHost = async (): Promise<string> => new URL((await cloud()).hostedOrigin()).hostname;

/** The origin that the Worker gets a hosted file from: aula's host (`hosted-origin` of the cloud
 * component), or `HOSTED_ORIGIN` of `env` (the fake host of the cloud tests). */
const hostedOrigin = async (env: Env): Promise<string> =>
  env.HOSTED_ORIGIN == null || env.HOSTED_ORIGIN === "" ? (await cloud()).hostedOrigin() : env.HOSTED_ORIGIN;

/** The path of a hosted file: it ends in /<sha256>/<name>. */
export const HOSTED_PATH = /\/([0-9a-f]{64})\/([^/]+)$/;

/** The hosted file at `path` (`…/<sha256>/<name>`), from R2. When R2 does not have it, it gets
 * the same path from aula's host first (`mirrorHosted`). Null when the path names no hosted file. */
export async function readHosted(
  capabilities: Capabilities<FetchCapability>,
  env: Env,
  path: string,
): Promise<{ readonly object: R2ObjectBody } | { readonly refused: Refusal } | null | undefined> {
  const key = hostedKey(path);
  if (key == null) return null;
  const stored = await env.BUNDLES.get(key);
  if (stored != null) return { object: stored };
  const mirrored = await mirrorHosted(capabilities, env, path);
  if (mirrored != null && "refused" in mirrored) return mirrored;
  const object = await env.BUNDLES.get(key);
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
  capabilities: Capabilities<FetchCapability>,
  env: Env,
  path: string,
): Promise<{ readonly key: string } | { readonly refused: Refusal } | null | undefined> {
  const key = hostedKey(path);
  const sha256 = HOSTED_PATH.exec(path)?.[1];
  if (key == null || sha256 == null) return null;
  if ((await env.BUNDLES.head(key)) != null) return { key };
  const url = `${(await hostedOrigin(env)).replace(/\/+$/, "")}${path}`;
  const answer = await capabilities.http(url);
  if (!answer.ok || answer.body == null) {
    await answer.body?.cancel();
    return { refused: new Refusal(502, `${url} gave ${String(answer.status)}`) };
  }
  const lengthText = answer.headers.get("content-length");
  const length = lengthText == null ? Number.NaN : Number(lengthText);
  const stored = await putChecked(
    env.BUNDLES,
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
  bucket: R2Bucket,
  key: string,
  body: ReadableStream<Uint8Array>,
  length: number | null | undefined,
  sha256: string,
): Promise<boolean> {
  try {
    if (length == null) {
      await bucket.put(key, body, { sha256, ...once() });
      return true;
    }
    const fixed = new FixedLengthStream(length);
    // The error of the pipe, if any, after the put: a refused put cancels the stream.
    const pumping = body.pipeTo(fixed.writable).then(
      () => null,
      (error: unknown) => error,
    );
    await bucket.put(key, fixed.readable, { sha256, ...once() });
    const pumped = await pumping;
    if (pumped != null) throw pumped;
    return true;
  } catch (error) {
    // R2 refuses a put whose bytes do not have the SHA-256 that it names.
    if (error instanceof Error && /checksum|digest/i.test(error.message)) return false;
    throw error;
  }
}

/** The URLs of the hosted files that the voices `bundled` need: the default voice `defaultVoice`
 * of the repository's language and each voice in the list, with the shared files of those voices.
 * `bundled` null means every voice. A hosted file that is a catalogue voice file of another voice
 * than those is left out, then R2 gets no file of a voice that the site does not use. */
export function hostedUrls(
  hosted: readonly unknown[],
  catalogVoices: readonly unknown[],
  bundled: readonly string[] | null | undefined,
  defaultVoice: string | null | undefined,
): string[] {
  let otherFiles: ReadonlySet<string> | null | undefined = null;
  if (bundled != null) {
    const allowed = new Set([...(defaultVoice == null ? [] : [defaultVoice]), ...bundled]);
    const allowedFiles = new Set<string>();
    const everyOther = new Set<string>();
    for (const voice of catalogVoices) {
      const id: unknown = Reflect.get(Object(voice), "id");
      const files: unknown = Reflect.get(Object(voice), "files");
      if (typeof id !== "string" || !Array.isArray(files)) continue;
      const target = allowed.has(id) ? allowedFiles : everyOther;
      for (const file of files) {
        const sha256: unknown = Reflect.get(Object(file), "sha256");
        if (typeof sha256 === "string") target.add(sha256);
      }
    }
    otherFiles = new Set([...everyOther].filter((sha256) => !allowedFiles.has(sha256)));
  }
  return hosted.flatMap((file) => {
    const url: unknown = Reflect.get(Object(file), "url");
    if (typeof url !== "string" || !/^https?:\/\//.test(url)) return [];
    if (otherFiles != null) {
      const sha256: unknown = Reflect.get(Object(file), "sha256");
      if (typeof sha256 === "string" && otherFiles.has(sha256)) return [];
    }
    return [url];
  });
}

/** The URL of each hosted file that the site list `text` (`site-<build>.json` of `aula build`)
 * names for the default voice of `language` and the bundled `voices`, or why it is not a site
 * list. An earlier aula names its default voice once for the whole catalog
 * (`catalog.defaultVoice`); a current site list names it for each language. */
export function siteHostedUrls(
  text: string,
  bundled: readonly string[] | null | undefined,
  language: string | null | undefined,
): readonly string[] | string {
  const json = parseJson(text);
  if (json._tag === "Left") return "the site has no site list (site-<build>.json) that the app reads";
  const list = Parsers.SiteListHosted.safeParse(json.right);
  if (!list.success) return "the site list (site-<build>.json) has no hosted files";
  const { paths, catalog } = list.data.right;
  if (bundled == null) return hostedUrls(paths.hosted, [], bundled, null);
  if (catalog == null) return "the site list (site-<build>.json) has no voices";
  const defaultVoice = catalog.languages?.find((row) => row.tag === language)?.defaultVoice ?? catalog.defaultVoice;
  if (typeof defaultVoice !== "string") return "the site list (site-<build>.json) has no default voice";
  return hostedUrls(paths.hosted, catalog.voices, bundled, defaultVoice);
}

/** The bytes of `buffer` in hex. */
export const hex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
