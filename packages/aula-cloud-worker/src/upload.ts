// Stores a site of `aula site` from a build: one multipart upload of its tar into R2 at
// sites/<id>.tar, checks each aula-bundle.json and the site list, and writes the index of its
// files at sites/<id>.json last, with the id of its player (player-files.ts). The id of a site
// comes from its repository and commit (`siteId`): R2 is immutable (ADR 33), so a commit has one
// site, written one time.
// The app runs none of the code of the site.

import type { CloudVoiceJson } from "aula-cloud-core";

import type { Settings } from "./env.ts";
import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { once } from "./r2.ts";
import { CLOUD_VOICE_FILE, CUE_FOLDER, readSite, type SiteRecord, type SiteTarFile } from "./site.ts";
import { readTar, Refusal } from "./tar.ts";

/** The parts of one multipart upload: the subset of R2MultipartUpload that a site tar uses. */
export interface StorePartSession {
  uploadPart(
    partNumber: number,
    value: Uint8Array | ArrayBuffer | ArrayBufferView | string | Blob,
  ): Promise<R2UploadedPart>;
  complete(uploadedParts: R2UploadedPart[]): Promise<unknown>;
  abort(): Promise<unknown>;
}

/** The R2 calls and settings of the site store. */
interface StoreBucket {
  head(key: string): Promise<unknown>;
  put(
    key: string,
    value: ReadableStream<Uint8Array> | ArrayBuffer | ArrayBufferView | string | Blob | null | undefined,
    options: { readonly onlyIf: Headers },
  ): Promise<unknown>;
  delete(keys: string | string[]): Promise<unknown>;
  createMultipartUpload(
    key: string,
    options?:
      | { readonly httpMetadata?: { readonly contentType?: string | null | undefined } | Headers | null | undefined }
      | null
      | undefined,
  ): Promise<StorePartSession>;
}

/** The bindings that the site store needs. */
export interface StoreEnv {
  readonly BUNDLES: StoreBucket;
}
/** The files of the player in a folder of aula site: the app keeps one copy of each in R2
 * (player-files.ts), not in the tar of the site. `lite.html` is the player lite, the page of the card of show
 * (src/main-lite.ts of aula-player). */
export const PLAYER_FILES = /^(assets\/|isolation\.js$|lite\.html$)/;
export const MANIFEST = "aula-bundle.json";
/** The site list of aula site: what the root is, and its series. */
export const SITE_LIST = /^site-[0-9a-f]+\.json$/;
/** The size of one part of the multipart upload of a tar (R2 needs parts of at least 5 MB). */
const PART = 10 * 1024 * 1024;

/** The id of the site of `commit` of `repository`: the SHA-256 of `<repository>\n<commit>` in
 * lowercase base32 (52 letters and digits, the form that the media origin reads in a URL). */
export async function siteId(repository: string, commit: string): Promise<string> {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const hash = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(`${repository}\n${commit}`)),
  );
  let id = "";
  let bits = 0;
  let value = 0;
  for (const byte of hash) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      id += alphabet[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
    value &= (1 << bits) - 1;
  }
  return bits > 0 ? id + alphabet[(value << (5 - bits)) & 31] : id;
}

const tooLargeRefusal = (bytes: number): Refusal => new Refusal(413, `the site is larger than ${megabytes(bytes)} MB`);

/** A site in R2: its id, and the folder of each video in it. */
export interface StoredSite {
  readonly id: string;
  readonly videos: readonly string[];
}

/** The folder of each video of a site whose files have the paths `paths`: the folder of each
 * aula-bundle.json, sorted. */
const videoFolders = (paths: Iterable<string>): string[] =>
  [...paths]
    .filter(isManifest)
    .map((path) => path.slice(0, -MANIFEST.length).replace(/\/$/, ""))
    .toSorted();

const isManifest = (path: string): boolean => path === MANIFEST || path.endsWith(`/${MANIFEST}`);

/** The site `id` when R2 has its index: a build of a commit that R2 has the site of stores no new
 * site (ADR 33). */
export async function keptSite(bucket: R2Bucket, id: string): Promise<StoredSite | null | undefined> {
  const site = await readSite(bucket, id);
  return site == null ? null : { id, videos: videoFolders(Object.keys(site.files)) };
}

/** Stores a tar of the folder of aula site at sites/<id>.tar and checks the site, or gives why it
 * is refused (then nothing of it stays in R2). Each build of the app goes through it: the output
 * of a Container is user input. The index of the files goes to sites/<id>.json last. R2 has no
 * condition for a multipart upload, so the store fails when R2 has the tar already: a tar with no
 * index is of a store that stopped, and R2 never replaces an object. */
export async function storeSite(
  body: ReadableStream<Uint8Array>,
  env: StoreEnv,
  config: Settings,
  id: string,
  cloud: CloudVoiceJson | null | undefined,
  player: string,
): Promise<StoredSite | { readonly refused: Refusal }> {
  const files = new Map<string, SiteTarFile>();
  const manifests = new Map<string, string>();
  const lists: string[] = [];
  const time: StoreTime = { read: 0, upload: 0, bytes: 0 };
  const started = Date.now();
  if ((await env.BUNDLES.head(`sites/${id}.tar`)) != null) {
    throw new Error(
      `R2 has sites/${id}.tar and no index of it: a store of the site stopped, and R2 never replaces an object`,
    );
  }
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
      if (path === CLOUD_VOICE_FILE || path.startsWith(`${CUE_FOLDER}/`)) {
        throw new Refusal(400, `the site has ${path}: the media origin answers that path itself`);
      }
      const manifest = isManifest(path);
      const isList = SITE_LIST.test(path);
      let source: string | null | undefined = null;
      if (manifest || isList) {
        const chunks: Uint8Array[] = [];
        for await (const chunk of raw) chunks.push(chunk);
        source = new TextDecoder().decode(concat(chunks));
      }
      time.bytes += size;
      files.set(path, { offset, size, type: contentType(path) });
      if (manifest && source != null) manifests.set(path, source);
      if (isList && source != null) lists.push(source);
    });
    const tarEnd = Date.now();
    const site = check({ files, manifests, lists }, player);
    const checked = Date.now();
    const completeStart = Date.now();
    await multipart.complete(parts.uploaded);
    completed = true;
    time.upload += Date.now() - completeStart;
    // Where the time of a store goes (`wrangler tail`, the Workers logs, the output of `dev`).
    console.log(
      JSON.stringify({
        message: "aula-cloud store tar",
        site: id,
        parts: parts.uploaded.length,
        ms: time.upload,
      }),
    );
    const recordStart = Date.now();
    // Written one time (ADR 33): a key that R2 has is the site of the same commit.
    await env.BUNDLES.put(`sites/${id}.json`, JSON.stringify({ ...site, cloud }), once());
    console.log(
      JSON.stringify({
        message: "aula-cloud store",
        site: id,
        files: files.size,
        bytes: time.bytes,
        tarMs: tarEnd - started,
        readMs: time.read,
        uploadMs: time.upload,
        checkMs: checked - tarEnd,
        siteJsonMs: Date.now() - recordStart,
      }),
    );
    return { id, videos: videoFolders(manifests.keys()) };
  } catch (error) {
    if (!completed) await multipart.abort();
    if (!(error instanceof Refusal)) throw error;
    return { refused: error };
  }
}

const megabytes = (bytes: number): string => String(Math.round(bytes / 1e6));

/** The time of a store, in milliseconds: waiting for the bytes of the tar (read) and the
 * multipart upload of `sites/<id>.tar` (upload); and the bytes of its files. */
interface StoreTime {
  read: number;
  upload: number;
  bytes: number;
}

/** The parts of the multipart upload of a tar: parts of PART bytes, and the last part smaller. */
class Parts {
  private readonly pending: Uint8Array[] = [];
  private pendingBytes = 0;
  readonly uploaded: R2UploadedPart[] = [];
  private readonly upload: StorePartSession;
  private readonly time: StoreTime;

  constructor(upload: StorePartSession, time: StoreTime) {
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

  /** Drops the pending bytes: the site is too large and will be aborted. */
  drop(): void {
    this.pending.length = 0;
    this.pendingBytes = 0;
  }
}

/** The tar stream for the index: each chunk of `body` goes to `parts` and on to the reader. Over
 * the limit of the site, it stops uploading and drains the body, then refuses with `tooLarge`. */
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

interface SiteInput {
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

/** The checks of a site: the site record of sites/<id>.json, with the id of its player, or a
 * refusal. */
function check({ files, manifests, lists }: SiteInput, player: string): SiteRecord {
  if (manifests.size === 0) {
    throw new Refusal(400, `the site has no ${MANIFEST}: run aula site in the folder of the repository`);
  }
  if (![...files.keys()].some((path) => SITE_LIST.test(path))) {
    throw new Refusal(400, "the site has no site list (site-<build>.json): aula site writes it beside the videos");
  }
  if (lists.length !== 1 || !lists.every(isSiteList)) {
    throw new Refusal(400, "the site list (site-<build>.json) is not the one of aula site");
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
          `${path} lists ${file.path} (${String(file.bytes)} bytes), and the site does not have it`,
        );
      }
    }
    if (aula != null && aula !== manifest.aula) {
      throw new Refusal(
        400,
        `the site has bundles of aula ${aula} and ${manifest.aula}: make the site again with one version`,
      );
    }
    aula = manifest.aula;
  }
  if (aula == null) throw new Refusal(400, `the site has no ${MANIFEST}`);
  const only = manifests.size === 1 ? [...manifests.keys()][0] : undefined;
  return {
    aula,
    player,
    open: only == null ? "" : only.slice(0, -MANIFEST.length),
    files: Object.fromEntries(files),
  };
}
