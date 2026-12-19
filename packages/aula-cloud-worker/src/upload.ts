// The upload of a site of `aula site`: the upload URL that the tool `upload` gives, and the
// upload itself, a tar of the folder. The app runs none of its code: it streams the tar into one
// multipart upload at sites/<id>.tar, checks each aula-bundle.json and the site list, and writes
// the index of its files at sites/<id>.json last.
//
// The upload URL is <payload>.<HMAC of the payload>, the payload { id, exp } in base64url. The
// id is the id of the link. The URL works one time: R2 keeps used/<id>.

import { type Settings, text } from "./env.ts";
import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { player } from "./players.ts";
import { type SiteRecord, type SiteTarFile } from "./site.ts";
import { readTar, Refusal } from "./tar.ts";
import { HOST_BAR_FILE } from "./host-bar.ts";
import { readToken, signToken } from "./token.ts";

/** How long an upload URL works. */
const UPLOAD_SECONDS = 3600;

/** The parts of one multipart upload: the subset of R2MultipartUpload that a site tar uses. */
export interface UploadPartSession {
  uploadPart(
    partNumber: number,
    value: Uint8Array | ArrayBuffer | ArrayBufferView | string | Blob,
  ): Promise<R2UploadedPart>;
  complete(uploadedParts: R2UploadedPart[]): Promise<unknown>;
  abort(): Promise<unknown>;
}

/** The R2 calls and settings of the upload path. */
interface UploadBucket {
  head(key: string): Promise<unknown>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob | null | undefined,
    options?:
      | { httpMetadata?: { readonly contentType?: string | null | undefined } | Headers | null | undefined }
      | null
      | undefined,
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
  createMultipartUpload(
    key: string,
    options?:
      | { readonly httpMetadata?: { readonly contentType?: string | null | undefined } | Headers | null | undefined }
      | null
      | undefined,
  ): Promise<UploadPartSession>;
}

/** The bindings and settings that the upload path needs. */
export interface UploadEnv {
  readonly BUNDLES: UploadBucket;
  readonly AULA_LANGUAGE?: string | null | undefined;
  readonly PLAYER_REGISTRY?: string | null | undefined;
}
/** The files of the player in a folder of aula site: the app serves its own copy of them from
 * R2 (`players/<aula>/`), not from the upload. */
export const PLAYER_FILES = /^(assets\/|isolation\.js$)/;
export const MANIFEST = "aula-bundle.json";
/** The site list of aula site: what the root is, and its series. */
export const SITE_LIST = /^site-[0-9a-f]+\.json$/;
/** The size of one part of the multipart upload of a tar (R2 needs parts of at least 5 MB). */
const PART = 10 * 1024 * 1024;

/** 12 random letters and digits of base32: the id of a link. */
export function randomId(): string {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  return Array.from(crypto.getRandomValues(new Uint8Array(12)), (byte) => alphabet[byte & 31]).join("");
}

/** A new upload URL of the app. */
export async function uploadUrl(config: Settings): Promise<string> {
  const claims = { id: randomId(), exp: Math.floor(Date.now() / 1000) + UPLOAD_SECONDS };
  const token = await signToken(config.secret, claims);
  return `${config.app.origin}/upload/${token}`;
}

/** The claims of an upload token, or null when this app did not sign it or it is a token of
 * another use (a media grant or cookie). */
export async function uploadClaims(
  token: string,
  secret: string,
): Promise<{ id: string; exp: number } | null | undefined> {
  const claims = await readToken(secret, token);
  if (claims == null) return null;
  const id = Reflect.get(claims, "id");
  const exp = Reflect.get(claims, "exp");
  if (Reflect.get(claims, "kind") != null) return null;
  if (typeof id !== "string" || id === "" || typeof exp !== "number" || !Number.isFinite(exp)) return null;
  return { id, exp };
}

/** The upload at /upload/<token>. */
export async function receive(request: Request, env: UploadEnv, config: Settings, token: string): Promise<Response> {
  const claims = await uploadClaims(token, config.secret);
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

/** A site in R2: its id, and the folder of each video in it. */
export interface StoredSite {
  readonly id: string;
  readonly videos: readonly string[];
}

/** Stores a tar of the folder of aula site at sites/<id>.tar and checks it, as an upload: the site,
 * or why it is refused (then nothing of it stays in R2). Each build of the app goes through it too:
 * the output of a Container is user input. The index of the files goes to sites/<id>.json last. */
export async function storeSite(
  body: ReadableStream<Uint8Array>,
  env: UploadEnv,
  config: Settings,
  id: string,
): Promise<StoredSite | { readonly refused: Refusal }> {
  const files = new Map<string, SiteTarFile>();
  const manifests = new Map<string, string>();
  const lists: string[] = [];
  const time: StoreTime = { read: 0, upload: 0, player: 0, bytes: 0 };
  const started = Date.now();
  const multipart = await env.BUNDLES.createMultipartUpload(`sites/${id}.tar`, {
    httpMetadata: { contentType: "application/x-tar" },
  });
  const parts = new Parts(multipart, time);
  let completed = false;
  try {
    const tooLarge = tooLargeRefusal(config.maxBytes);
    const stream = indexedStream(body, parts, config.maxBytes, tooLarge, time);
    await readTar(stream, config.maxBytes, tooLarge, async (path, size, offset, raw) => {
      if (PLAYER_FILES.test(path)) return;
      if (path === HOST_BAR_FILE || path.endsWith(`/${HOST_BAR_FILE}`)) {
        throw new Refusal(
          400,
          `the upload has a file named ${HOST_BAR_FILE}: the media origin answers that path itself`,
        );
      }
      const isManifest = path === MANIFEST || path.endsWith(`/${MANIFEST}`);
      const isList = SITE_LIST.test(path);
      let source: string | null | undefined = null;
      if (isManifest || isList) {
        const chunks: Uint8Array[] = [];
        for await (const chunk of raw) chunks.push(chunk);
        source = new TextDecoder().decode(concat(chunks));
      }
      time.bytes += size;
      files.set(path, { offset, size, type: contentType(path) });
      if (isManifest && source != null) manifests.set(path, source);
      if (isList && source != null) lists.push(source);
    });
    const tarEnd = Date.now();
    const site = await check({ files, manifests, lists }, env, time);
    const checked = Date.now();
    const completeStart = Date.now();
    await multipart.complete(parts.uploaded);
    completed = true;
    time.upload += Date.now() - completeStart;
    // Where the time of a store goes (`wrangler tail`, the Workers logs, the output of `dev`).
    console.log(
      JSON.stringify({
        message: "aula-cloud store upload",
        site: id,
        parts: parts.uploaded.length,
        ms: time.upload,
      }),
    );
    const recordStart = Date.now();
    await env.BUNDLES.put(`sites/${id}.json`, JSON.stringify(site));
    console.log(
      JSON.stringify({
        message: "aula-cloud store",
        site: id,
        files: files.size,
        bytes: time.bytes,
        tarMs: tarEnd - started,
        readMs: time.read,
        uploadMs: time.upload,
        checkMs: checked - tarEnd - time.player,
        playerMs: time.player,
        siteJsonMs: Date.now() - recordStart,
      }),
    );
    const videos = [...manifests.keys()].map((path) => path.slice(0, -MANIFEST.length).replace(/\/$/, ""));
    return { id, videos: videos.toSorted() };
  } catch (error) {
    if (!completed) await multipart.abort();
    if (!(error instanceof Refusal)) throw error;
    return { refused: error };
  }
}

const megabytes = (bytes: number): string => String(Math.round(bytes / 1e6));

/** The time of a store, in milliseconds: waiting for the bytes of the tar (read), the multipart
 * upload of `sites/<id>.tar` (upload), and the player of its aula version; and the bytes of its
 * files. */
interface StoreTime {
  read: number;
  upload: number;
  player: number;
  bytes: number;
}

/** The parts of the multipart upload of a tar: parts of PART bytes, and the last part smaller. */
class Parts {
  private readonly pending: Uint8Array[] = [];
  private pendingBytes = 0;
  readonly uploaded: R2UploadedPart[] = [];
  private readonly upload: UploadPartSession;
  private readonly time: StoreTime;

  constructor(upload: UploadPartSession, time: StoreTime) {
    this.upload = upload;
    this.time = time;
  }

  /** Adds `chunk` to the parts, uploading a part each time PART bytes are ready. */
  async write(chunk: Uint8Array): Promise<void> {
    let rest = chunk;
    while (rest.length > 0) {
      const room = PART - this.pendingBytes;
      if (rest.length < room) {
        this.pending.push(rest);
        this.pendingBytes += rest.length;
        return;
      }
      this.pending.push(rest.subarray(0, room));
      this.pendingBytes += room;
      rest = rest.subarray(room);
      await this.flush();
    }
  }

  /** Uploads the bytes of the pending part, if there are any. */
  async flush(): Promise<void> {
    if (this.pendingBytes === 0) return;
    const bytes = concat(this.pending);
    this.pending.length = 0;
    this.pendingBytes = 0;
    const partNumber = this.uploaded.length + 1;
    const start = Date.now();
    const part = await this.upload.uploadPart(partNumber, bytes);
    this.time.upload += Date.now() - start;
    this.uploaded.push(part);
  }

  /** Drops the pending bytes: the upload is too large and will be aborted. */
  drop(): void {
    this.pending.length = 0;
    this.pendingBytes = 0;
  }
}

/** The tar stream for the index: each chunk of `body` goes to `parts` and on to the reader. Over
 * the limit of the upload, it stops uploading and drains the body, then refuses with `tooLarge`. */
function indexedStream(
  body: ReadableStream<Uint8Array>,
  parts: Parts,
  limit: number,
  tooLarge: Refusal,
  time: StoreTime,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let total = 0;
  let over = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const start = Date.now();
        const { value, done } = await reader.read();
        time.read += Date.now() - start;
        if (done) {
          if (over) {
            controller.error(tooLarge);
            return;
          }
          try {
            await parts.flush();
          } catch (error) {
            controller.error(error);
            return;
          }
          controller.close();
          return;
        }
        if (over) continue;
        total += value.length;
        if (total > limit) {
          over = true;
          parts.drop();
          continue;
        }
        try {
          await parts.write(value);
        } catch (error) {
          controller.error(error);
          return;
        }
        controller.enqueue(value);
        return;
      }
    },
    async cancel(reason) {
      await reader.cancel(reason);
    },
  });
}

interface Upload {
  /** The index of each file but the player's: its offset and size in the tar, and its type. */
  readonly files: Map<string, SiteTarFile>;
  /** The text of each aula-bundle.json. */
  readonly manifests: Map<string, string>;
  /** The text of each site list. */
  readonly lists: string[];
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

/** The checks of an upload: the site record of sites/<id>.json, or a refusal. */
async function check({ files, manifests, lists }: Upload, env: UploadEnv, time: StoreTime): Promise<SiteRecord> {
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
      if (files.get(folder + file.path)?.size !== file.bytes) {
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
  const start = Date.now();
  await player(env, aula);
  time.player += Date.now() - start;
  const only = manifests.size === 1 ? [...manifests.keys()][0] : undefined;
  return {
    aula,
    open: only == null ? "" : only.slice(0, -MANIFEST.length),
    files: Object.fromEntries(files),
  };
}
