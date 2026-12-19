// The players of each aula version, in R2 at players/<version>/.
//
// The Worker's static assets hold no player, and no step before the deploy fills R2. The first
// time a build meets an aula version that R2 does not have
// (`players/<version>/aula-player.json` is absent), `player()` gets `@beff/aula-player@<version>`
// from npm, unpacks its `package/` into `players/<version>/`, and copies the hosted files of
// `AULA_LANGUAGE` that R2 does not have into `hosted/<sha256>/<name>`. A request of a hosted file
// that R2 does not have gets the player of the Worker's own version first (`ownPlayer`).
// It writes `aula-player.json` last, so a run that stops halfway leaves no complete-looking
// player. Two first writers at the same time write the same bytes to the same keys, which is
// harmless: there is no queue and no lock.

import { type Env } from "./env.ts";
import { concat } from "./pkt.ts";
import { readTar, Refusal, type TarMessages } from "./tar.ts";

/** The file that says that a player of a version is complete in R2. */
export const PLAYER_MANIFEST = "aula-player.json";

/** The address of npm's registry; `PLAYER_REGISTRY` names another one (the tests' fake registry). */
const REGISTRY = "https://registry.npmjs.org";
/** The largest player package that the Worker unpacks: the tar of the page is about 41 MB. */
const PLAYER_LIMIT = 200 * 1024 * 1024;
const PLAYER_PREFIX = "package/";
const VERSION = /^[0-9A-Za-z.+-]+$/;

/** The `fetch` of a player package and of aula's hosted files. */
export type Fetch = (url: string) => Promise<Response>;

/** The R2 calls that a player uses (an R2Bucket). */
interface PlayerBucket {
  head(key: string): Promise<unknown>;
  put(key: string, value: ArrayBuffer | ArrayBufferView | string | ReadableStream<Uint8Array>): Promise<unknown>;
  delete(key: string): Promise<unknown>;
}

/** The bindings and settings that a player needs. */
export interface PlayerEnv {
  readonly BUNDLES: PlayerBucket;
  readonly AULA_LANGUAGE?: string | null | undefined;
  readonly PLAYER_REGISTRY?: string | null | undefined;
}

interface Hosted {
  readonly url: string;
  readonly name: string;
  readonly sha256: string;
}

/** The version of @beff/aula-cloud, which the build of the Worker writes in (scripts/build.ts). */
declare const AULA_CLOUD_VERSION: string;

/** The `fetch` of the Worker: a player gets its package and its hosted files from their hosts. */
export const player = (env: PlayerEnv, version: string): Promise<string> => ensurePlayer(env, version, fetch);

/** The player of the Worker's own aula version: its hosted files are those that a new install
 * serves first. */
export const ownPlayer = (env: Env): Promise<string> => player(env, AULA_CLOUD_VERSION);

/** `player()`, or its refusal (an aula version that npm does not have): the step `player` of a
 * build reports it as the build's error. */
export async function playerOrRefusal(
  env: Env,
  version: string,
): Promise<{ readonly prefix: string } | { readonly refused: Refusal }> {
  try {
    return { prefix: await player(env, version) };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    return { refused: error };
  }
}

/** Makes sure that R2 has the player of `version`, then gives its key prefix
 * (`players/<version>/`). Gives that prefix directly when R2 has its `aula-player.json`.
 * Throws `Refusal` "no player for aula <version>" when npm has no such version. */
export async function ensurePlayer(env: PlayerEnv, version: string, get: Fetch): Promise<string> {
  const prefix = `players/${version}/`;
  if ((await env.BUNDLES.head(`${prefix}${PLAYER_MANIFEST}`)) != null) return prefix;
  if (!VERSION.test(version)) throw new Refusal(400, `no player for aula ${version}`);
  const language = env.AULA_LANGUAGE;
  if (language == null || language === "") {
    throw new Error(
      "AULA_LANGUAGE is not set: set language in aula-cloud.jsonc, then run npx aula-cloud wrangler and npx wrangler deploy",
    );
  }
  const registry =
    env.PLAYER_REGISTRY == null || env.PLAYER_REGISTRY === "" ? REGISTRY : env.PLAYER_REGISTRY.replace(/\/+$/, "");
  const url = `${registry}/@beff/aula-player/-/aula-player-${version}.tgz`;
  const answer = await get(url);
  if (answer.status === 404) throw new Refusal(400, `no player for aula ${version}`);
  if (!answer.ok || answer.body == null) {
    throw new Refusal(502, `${url} gave ${String(answer.status)}`);
  }
  const body = answer.body.pipeThrough(new DecompressionStream("gzip"));
  const messages: TarMessages = {
    notTar: (why) => new Refusal(400, `the player package of aula ${version} is not a tar (${why})`),
    outOfFolder: (name) =>
      new Refusal(400, `the player package of aula ${version} has the path ${name}, which is out of its folder`),
  };
  const manifests: Uint8Array[] = [];
  await readTar(
    body,
    PLAYER_LIMIT,
    new Refusal(400, `the player package of aula ${version} is larger than ${String(PLAYER_LIMIT / 1_000_000)} MB`),
    async (path, _size, _offset, data) => {
      if (!path.startsWith(PLAYER_PREFIX)) return;
      const name = path.slice(PLAYER_PREFIX.length);
      const bytes = concat(await collect(data));
      if (name === PLAYER_MANIFEST) {
        manifests.push(bytes);
        return;
      }
      await env.BUNDLES.put(`${prefix}${name}`, bytes);
    },
    messages,
  );
  const manifest = manifests[0];
  if (manifest == null) throw new Refusal(400, `the player of aula ${version} has no ${PLAYER_MANIFEST}`);
  const parsed: unknown = JSON.parse(new TextDecoder().decode(manifest));
  const hosted = hostedOf(parsed, version, language);
  await copyHosted(env, hosted, get);
  // Last: a run that stops before this point leaves no complete-looking player (`head` of the
  // manifest stays null).
  await env.BUNDLES.put(`${prefix}${PLAYER_MANIFEST}`, manifest);
  return prefix;
}

async function collect(data: AsyncGenerator<Uint8Array>): Promise<Uint8Array[]> {
  const parts: Uint8Array[] = [];
  for await (const part of data) parts.push(part);
  return parts;
}

/** The hosted files of `language` that `manifest` (the aula-player.json of `version`) lists. */
function hostedOf(manifest: unknown, version: string, language: string): readonly Hosted[] {
  if (typeof manifest !== "object" || manifest == null) {
    throw new Refusal(400, `the player of aula ${version} has no ${PLAYER_MANIFEST} object`);
  }
  const format: unknown = Reflect.get(Object(manifest), "format");
  if (format !== 1) {
    throw new Refusal(
      400,
      `the player of aula ${version} has the format ${String(format)}: this app reads players of the format 1`,
    );
  }
  const hosted: unknown = Reflect.get(Object(manifest), "hosted");
  if (hosted == null) return [];
  if (typeof hosted !== "object") {
    throw new Refusal(400, `the hosted files of the player of aula ${version} are not an object`);
  }
  const files: unknown = Reflect.get(Object(hosted), language);
  if (files == null) {
    const languages = Object.keys(Object(hosted)).join(", ");
    throw new Refusal(400, `AULA_LANGUAGE is ${language}: aula ${version} narrates in ${languages}`);
  }
  if (!Array.isArray(files)) {
    throw new Refusal(400, `the hosted files of ${language} of aula ${version} are not a list`);
  }
  return files.map((file: unknown): Hosted => {
    const url: unknown = Reflect.get(Object(file), "url");
    const name: unknown = Reflect.get(Object(file), "name");
    const sha256: unknown = Reflect.get(Object(file), "sha256");
    if (typeof url !== "string" || typeof name !== "string" || typeof sha256 !== "string") {
      throw new Refusal(400, `a hosted file of ${language} of aula ${version} has no url, name or sha256`);
    }
    return { url, name, sha256 };
  });
}

/** Copies each hosted file of `hosted` that R2 does not have into hosted/<sha256>/<name>, and
 * checks its SHA-256. */
async function copyHosted(env: PlayerEnv, hosted: readonly Hosted[], get: Fetch): Promise<void> {
  for (const file of hosted) {
    const key = `hosted/${file.sha256}/${file.name}`;
    if ((await env.BUNDLES.head(key)) != null) continue;
    const answer = await get(file.url);
    if (!answer.ok || answer.body == null) {
      throw new Refusal(502, `${file.url} gave ${String(answer.status)}`);
    }
    const lengthText: string | null | undefined = answer.headers.get("content-length");
    const length: number | null | undefined = lengthText == null ? null : Number(lengthText);
    const known: number | null | undefined =
      length != null && Number.isSafeInteger(length) && length >= 0 ? length : null;
    const [store, hashed] = answer.body.tee();
    const [, digest] = await Promise.all([putStream(env.BUNDLES, key, store, known), sha256Hex(hashed)]);
    if (digest !== file.sha256) {
      await env.BUNDLES.delete(key);
      throw new Refusal(502, `${file.url} does not have its SHA-256`);
    }
  }
}

/** Puts `body` in R2. In the Worker, a FixedLengthStream gives R2 the length that the response
 * announced; the unit tests in Node put the stream directly. */
async function putStream(
  bucket: PlayerBucket,
  key: string,
  body: ReadableStream<Uint8Array>,
  length: number | null | undefined,
): Promise<unknown> {
  if (typeof FixedLengthStream === "undefined" || length == null) return await bucket.put(key, body);
  const fixed = new FixedLengthStream(length);
  const pumping = body.pipeTo(fixed.writable);
  const [, put] = await Promise.all([pumping, bucket.put(key, fixed.readable)]);
  return put;
}

/** The SHA-256 of a stream in hex, without keeping its bytes in memory. */
async function sha256Hex(body: ReadableStream<Uint8Array>): Promise<string> {
  if (typeof DigestStream === "undefined") {
    // Node has no DigestStream: the unit tests of the Worker run there.
    const bytes = await new Response(body).arrayBuffer();
    return hex(await crypto.subtle.digest("SHA-256", bytes));
  }
  const stream = new DigestStream("SHA-256");
  await body.pipeTo(stream);
  return hex(await stream.digest);
}

const hex = (buffer: ArrayBuffer): string =>
  Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, "0")).join("");
