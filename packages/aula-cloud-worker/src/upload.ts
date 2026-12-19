// The upload of a site of `aula site`: the upload URL that the tool `upload` gives, and the
// upload itself, a tar of the folder. The app runs none of its code: it stores the files in R2 at
// sites/<id>/, checks each aula-bundle.json, and writes sites/<id>.json last.
//
// The upload URL is <payload>.<HMAC of the payload>, the payload { id, exp } in base64url. The
// id is the id of the link. The URL works one time: R2 keeps used/<id>.

import { type Env, type Settings, text } from "./env.ts";
import { concat } from "./pkt.ts";
import { readTar, Refusal } from "./tar.ts";

/** How long an upload URL works. */
const UPLOAD_SECONDS = 3600;
/** The files of the player in a folder of aula site: the app serves its own copy of them. */
export const PLAYER_FILES = /^(assets\/|isolation\.js$)/;
export const MANIFEST = "aula-bundle.json";
/** The site list of aula site: what the root is, and its series. */
export const SITE_LIST = /^site-[0-9a-f]+\.json$/;
const encoder = new TextEncoder();

/** What sites/<id>.json keeps: the aula version, and the path that the link opens. */
export interface Site {
  readonly aula: string;
  readonly open: string;
}

function base64url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64url(value: string): Uint8Array | null | undefined {
  if (!/^[A-Za-z0-9_-]*$/.test(value)) return null;
  const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

const hmacKey = (secret: string): Promise<CryptoKey> =>
  crypto.subtle.importKey("raw", encoder.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);

/** 12 random letters and digits of base32: the id of a link. */
export function randomId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => alphabet[byte & 31]).join("");
}

/** A new upload URL of the app. */
export async function uploadUrl(config: Settings): Promise<string> {
  const claims = { id: randomId(), exp: Math.floor(Date.now() / 1000) + UPLOAD_SECONDS };
  const payload = base64url(encoder.encode(JSON.stringify(claims)));
  const signature = await crypto.subtle.sign("HMAC", await hmacKey(config.secret), encoder.encode(payload));
  return `${config.app.origin}/upload/${payload}.${base64url(new Uint8Array(signature))}`;
}

/** The claims of an upload token, or null when this app did not sign it. */
async function readToken(token: string, secret: string): Promise<{ id: string; exp: number } | null | undefined> {
  const [payload, signature, ...rest] = token.split(".");
  const bytes = fromBase64url(signature ?? "");
  const json = fromBase64url(payload ?? "");
  if (payload == null || payload === "" || bytes == null || json == null || rest.length > 0) return null;
  const valid = await crypto.subtle.verify("HMAC", await hmacKey(secret), bytes, encoder.encode(payload));
  if (!valid) return null;
  // The app signed it, so it is the JSON that uploadUrl wrote.
  const claims: unknown = JSON.parse(new TextDecoder().decode(json));
  return { id: String(Reflect.get(Object(claims), "id")), exp: Number(Reflect.get(Object(claims), "exp")) };
}

/** The upload at /upload/<token>. */
export async function receive(request: Request, env: Env, config: Settings, token: string): Promise<Response> {
  const claims = await readToken(token, config.secret);
  if (claims == null) return text(401, "this is not an upload URL of this app: call the tool upload for one");
  if (claims.exp * 1000 < Date.now()) return text(401, "this upload URL expired: call the tool upload for a new one");
  const used = `used/${claims.id}`;
  if ((await env.BUNDLES.head(used)) != null) {
    return text(401, "this upload URL was used: call the tool upload for a new one");
  }
  await env.BUNDLES.put(used, "");
  if (Number(request.headers.get("Content-Length") ?? 0) > config.maxBytes) {
    return text(413, tooLargeRefusal(config.maxBytes).message);
  }
  if (request.body == null) return text(400, "the upload is empty: send the folder that aula site wrote, as a tar");
  const stored = await storeSite(request.body, env, config, claims.id);
  if ("refused" in stored) return text(stored.refused.status, stored.refused.message);
  return text(201, `${config.app.origin}/v/${claims.id}/`);
}

const tooLargeRefusal = (bytes: number): Refusal =>
  new Refusal(413, `the upload is larger than ${megabytes(bytes)} MB`);

/** A site in R2: its id, and the folder of each video in it ("" for a site of one video at its root). */
export interface StoredSite {
  readonly id: string;
  readonly videos: readonly string[];
}

/** Stores a tar of the folder of aula site at sites/<id>/ and checks it, as an upload: the site,
 * or why it is refused (then nothing of it stays in R2). Each build of the app goes through it too:
 * the output of a Container is user input. */
export async function storeSite(
  body: ReadableStream<Uint8Array>,
  env: Env,
  config: Settings,
  id: string,
): Promise<StoredSite | { readonly refused: Refusal }> {
  const stored: string[] = [];
  try {
    const upload = await store(
      body,
      env.BUNDLES,
      `sites/${id}/`,
      config.maxBytes,
      tooLargeRefusal(config.maxBytes),
      stored,
    );
    const site = await check(upload, env, config);
    await env.BUNDLES.put(`sites/${id}.json`, JSON.stringify(site));
    const videos = [...upload.manifests.keys()].map((path) => path.slice(0, -MANIFEST.length).replace(/\/$/, ""));
    return { id, videos: videos.toSorted() };
  } catch (error) {
    if (!(error instanceof Refusal)) throw error;
    for (let at = 0; at < stored.length; at += 1000) await env.BUNDLES.delete(stored.slice(at, at + 1000));
    return { refused: error };
  }
}

const megabytes = (bytes: number): string => String(Math.round(bytes / 1e6));

interface Upload {
  /** The size of each file. */
  readonly files: Map<string, number>;
  /** The text of each aula-bundle.json. */
  readonly manifests: Map<string, string>;
  /** The text of each site list. */
  readonly lists: string[];
}

/** Stores each file of the tar in R2 under prefix (keys in stored), but the player's files. */
async function store(
  body: ReadableStream<Uint8Array>,
  bucket: R2Bucket,
  prefix: string,
  limit: number,
  tooLarge: Refusal,
  stored: string[],
): Promise<Upload> {
  const files = new Map<string, number>();
  const manifests = new Map<string, string>();
  const lists: string[] = [];
  await readTar(body, limit, tooLarge, async (path, size, data) => {
    if (PLAYER_FILES.test(path)) return;
    const key = prefix + path;
    stored.push(key);
    files.set(path, size);
    const options = { httpMetadata: { contentType: contentType(path) } };
    if (path === MANIFEST || path.endsWith(`/${MANIFEST}`) || SITE_LIST.test(path) || size === 0) {
      const parts: Uint8Array[] = [];
      for await (const chunk of data) parts.push(chunk);
      const bytes = concat(parts);
      if (path.endsWith(MANIFEST)) manifests.set(path, new TextDecoder().decode(bytes));
      if (SITE_LIST.test(path)) lists.push(new TextDecoder().decode(bytes));
      await bucket.put(key, bytes, options);
      return;
    }
    const stream = new FixedLengthStream(size);
    const writer = stream.writable.getWriter();
    const put = bucket.put(key, stream.readable, options).then(
      () => null,
      (error: unknown) => error,
    );
    try {
      for await (const chunk of data) await writer.write(chunk);
      await writer.close();
    } catch (error) {
      await writer.abort(error);
      await put;
      throw error;
    }
    const failed = await put;
    if (failed != null) throw failed;
  });
  return { files, manifests, lists };
}

interface Manifest {
  readonly aula: string;
  readonly files: readonly { readonly path: string; readonly bytes: number }[];
}

/** The manifest in text, or null when it is not one of a video bundle of aula. */
function parseManifest(source: string): Manifest | null | undefined {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    return null;
  }
  const get = (key: string): unknown => Reflect.get(Object(json), key);
  const aula = get("aula");
  const entry = get("entry");
  const files = get("files");
  if (typeof json !== "object" || json == null || get("format") !== 1) return null;
  if (typeof aula !== "string" || !/^[0-9A-Za-z.+-]+$/.test(aula)) return null;
  if (typeof entry !== "string" || !Array.isArray(files)) return null;
  // The web app shows them (web.ts).
  const description = get("description");
  if (typeof get("title") !== "string" || (description != null && typeof description !== "string")) return null;
  if (typeof get("chapters") !== "number") return null;
  const listed: { path: string; bytes: number }[] = [];
  for (const file of files) {
    const path: unknown = Reflect.get(Object(file), "path");
    const bytes: unknown = Reflect.get(Object(file), "bytes");
    if (typeof path !== "string" || typeof bytes !== "number") return null;
    listed.push({ path, bytes });
  }
  if (!listed.some((file) => file.path === entry)) return null;
  return { aula, files: listed };
}

/** The checks of an upload: what sites/<id>.json keeps, or a refusal. */
/** Whether the text is a site list of aula site: what the web app reads of it (web.ts), the
 * kind of the root and the title and the videos of each series. */
function isSiteList(source: string): boolean {
  let json: unknown;
  try {
    json = JSON.parse(source);
  } catch {
    return false;
  }
  const right: unknown = Reflect.get(Object(json), "right");
  const series: unknown = Reflect.get(Object(right), "series");
  const root: unknown = Reflect.get(Object(right), "root");
  if (root !== "video" && root !== "series" && root !== "library") return false;
  if (!Array.isArray(series)) return false;
  return series.every((one: unknown) => {
    const videos: unknown = Reflect.get(Object(one), "videos");
    return (
      typeof Reflect.get(Object(one), "title") === "string" &&
      Array.isArray(videos) &&
      videos.every((video: unknown) => typeof Reflect.get(Object(video), "id") === "string")
    );
  });
}

async function check({ files, manifests, lists }: Upload, env: Env, config: Settings): Promise<Site> {
  if (manifests.size === 0) {
    throw new Refusal(400, `the upload has no ${MANIFEST}: send the folder that aula site wrote (tar -C out -c .)`);
  }
  if (![...files.keys()].some((path) => SITE_LIST.test(path))) {
    throw new Refusal(
      400,
      "the upload has no site list (site-<build>.json): send the whole folder that aula site wrote, not one video of it",
    );
  }
  if (lists.length !== 1 || !lists.every(isSiteList)) {
    throw new Refusal(
      400,
      "the site list (site-<build>.json) is not the one of aula site: send the folder that it wrote",
    );
  }
  let aula: string | null | undefined = null;
  for (const [path, source] of manifests) {
    const folder = path.slice(0, -MANIFEST.length);
    const manifest = parseManifest(source);
    if (manifest == null) throw new Refusal(400, `${path} is not the manifest of a video bundle of aula`);
    for (const file of manifest.files) {
      if (files.get(folder + file.path) !== file.bytes) {
        throw new Refusal(
          400,
          `${path} lists ${file.path} (${String(file.bytes)} bytes), and the upload does not have it`,
        );
      }
    }
    if (aula != null && aula !== manifest.aula) {
      throw new Refusal(
        400,
        `the upload has bundles of aula ${aula} and ${manifest.aula}: make the site again with one version`,
      );
    }
    aula = manifest.aula;
  }
  if (aula == null) throw new Refusal(400, `the upload has no ${MANIFEST}`);
  const player = await env.ASSETS.fetch(new Request(`${config.app.origin}/players/${aula}/aula-player.json`));
  if (!player.ok) throw new Refusal(400, `no player for aula ${aula}`);
  const only = manifests.size === 1 ? [...manifests.keys()][0] : undefined;
  return { aula, open: only == null ? "" : only.slice(0, -MANIFEST.length) };
}

const TYPES: Readonly<Record<string, string>> = {
  html: "text/html; charset=utf-8",
  js: "text/javascript",
  css: "text/css",
  json: "application/json",
  map: "application/json",
  md: "text/markdown; charset=utf-8",
  txt: "text/plain; charset=utf-8",
  wasm: "application/wasm",
  svg: "image/svg+xml",
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  webp: "image/webp",
  gif: "image/gif",
  mp4: "video/mp4",
  webm: "video/webm",
  wav: "audio/wav",
  mp3: "audio/mpeg",
  ttf: "font/ttf",
  otf: "font/otf",
  woff: "font/woff",
  woff2: "font/woff2",
};

function contentType(path: string): string {
  const name = path.slice(path.lastIndexOf("/") + 1);
  const dot = name.lastIndexOf(".");
  return (dot > 0 ? TYPES[name.slice(dot + 1).toLowerCase()] : undefined) ?? "application/octet-stream";
}
