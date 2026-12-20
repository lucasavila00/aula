// Stores a site of `aula site` from a build: one multipart upload of its tar into R2 at
// sites/<id>.tar, checks each aula-bundle.json and the site list, and writes the index of its
// files at sites/<id>.json last, with the id of its player (player-files.ts). The id of a site
// comes from the job that made it (`siteId`): R2 is immutable (ADR 33), so a job has one site,
// written one time.
// The app runs none of the code of the site.

import type { Capabilities } from "@beff/diy";
import type { CloudVoiceJson } from "aula-cloud-core";
import { type Either, parseJson } from "aula-engine/errors";

import { type BundleManifest, Parsers } from "../cli/parsers.ts";
import type { WallClockCapability } from "./capabilities.ts";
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

/** The id of the site that `job` made (a job id, `<project>@<commit>/<kind>/<n>`): its SHA-256 in
 * lowercase base32 (52 letters and digits, the form that the media origin reads in a URL). */
export async function siteId(job: string): Promise<string> {
  const alphabet = "abcdefghijklmnopqrstuvwxyz234567";
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(job)));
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

/** The site `id` when R2 has its index: a job whose site R2 has stores no new site (ADR 33). */
export async function keptSite(bucket: R2Bucket, id: string): Promise<StoredSite | null | undefined> {
  const site = await readSite(bucket, id);
  return site == null ? null : { id, videos: videoFolders(Object.keys(site.files)) };
}

/** Stores a tar of the folder of aula site at sites/<id>.tar and checks the site, or gives why it
 * is refused as a `Left` (then nothing of it stays in R2). Each build of the app goes through it:
 * the output of a Container is user input. The index of the files goes to sites/<id>.json last.
 * R2 has no condition for a multipart upload, so the store fails when R2 has the tar already: a
 * tar with no index is of a store that stopped, and R2 never replaces an object. */
export async function storeSite(
  capabilities: Capabilities<WallClockCapability>,
  body: ReadableStream<Uint8Array>,
  env: StoreEnv,
  config: Settings,
  id: string,
  cloud: CloudVoiceJson | null | undefined,
  player: string,
): Promise<Either<Refusal, StoredSite>> {
  const files = new Map<string, SiteTarFile>();
  const manifests = new Map<string, string>();
  const lists: string[] = [];
  const time: StoreTime = { read: 0, upload: 0, bytes: 0 };
  const started = capabilities.clock.wall();
  if ((await env.BUNDLES.head(`sites/${id}.tar`)) != null) {
    throw new Error(
      `R2 has sites/${id}.tar and no index of it: a store of the site stopped, and R2 never replaces an object`,
    );
  }
  const multipart = await env.BUNDLES.createMultipartUpload(`sites/${id}.tar`, {
    httpMetadata: { contentType: "application/x-tar" },
  });
  // A refused site, or an error, aborts the upload: nothing of it stays in R2.
  await using upload = {
    completed: false,
    [Symbol.asyncDispose]: async () => {
      if (!upload.completed) await multipart.abort();
    },
  };
  const parts = new Parts(multipart, time);
  const tooLarge = tooLargeRefusal(config.maxBytes);
  const stream = indexedStream(capabilities, body, parts, config.maxBytes, time);
  const read = await readTar(stream, config.maxBytes, tooLarge, async (path, size, offset, raw) => {
    if (PLAYER_FILES.test(path)) return null;
    // Contract 1 aula build writes its cloud voice files into the site too; the media origin
    // answers these paths from sites/<id>.json and cues/<hash>, never from the tar.
    if (path === CLOUD_VOICE_FILE || path.startsWith(`${CUE_FOLDER}/`)) return null;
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
    return null;
  });
  if (read._tag === "Left") return read;
  const tarEnd = capabilities.clock.wall();
  const site = check({ files, manifests, lists }, player);
  if (site._tag === "Left") return site;
  const checked = capabilities.clock.wall();
  const completeStart = capabilities.clock.wall();
  await multipart.complete(parts.uploaded);
  upload.completed = true;
  time.upload += capabilities.clock.wall() - completeStart;
  // Where the time of a store goes (`wrangler tail`, the Workers logs, the output of `dev`).
  console.log(
    JSON.stringify({
      message: "aula-cloud store tar",
      site: id,
      parts: parts.uploaded.length,
      ms: time.upload,
    }),
  );
  const recordStart = capabilities.clock.wall();
  // Written one time (ADR 33): a key that R2 has is the site of the same job.
  await env.BUNDLES.put(`sites/${id}.json`, JSON.stringify({ ...site.right, cloud }), once());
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
      siteJsonMs: capabilities.clock.wall() - recordStart,
    }),
  );
  return { _tag: "Right", right: { id, videos: videoFolders(manifests.keys()) } };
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
  async write(capabilities: Capabilities<WallClockCapability>, chunk: Uint8Array): Promise<void> {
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
      await this.flush(capabilities);
    }
  }

  /** Uploads the bytes of the pending part, if there are any. */
  async flush(capabilities: Capabilities<WallClockCapability>): Promise<void> {
    if (this.pendingBytes === 0) return;
    const bytes = concat(this.pending);
    this.pending.length = 0;
    this.pendingBytes = 0;
    const partNumber = this.uploaded.length + 1;
    const start = capabilities.clock.wall();
    const part = await this.upload.uploadPart(partNumber, bytes);
    this.time.upload += capabilities.clock.wall() - start;
    this.uploaded.push(part);
  }

  /** Drops the pending bytes: the site is too large and will be aborted. */
  drop(): void {
    this.pending.length = 0;
    this.pendingBytes = 0;
  }
}

/** The tar stream for the index: each chunk of `body` goes to `parts` and on to the reader. Over
 * the limit of the site, it stops uploading and only gives the chunks on: the reader refuses the
 * site. */
function indexedStream(
  capabilities: Capabilities<WallClockCapability>,
  body: ReadableStream<Uint8Array>,
  parts: Parts,
  limit: number,
  time: StoreTime,
): ReadableStream<Uint8Array> {
  const reader = body.getReader();
  let total = 0;
  let over = false;
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      for (;;) {
        const start = capabilities.clock.wall();
        const { value, done } = await reader.read();
        time.read += capabilities.clock.wall() - start;
        if (done) {
          if (over) {
            controller.close();
            return;
          }
          try {
            await parts.flush(capabilities);
          } catch (error) {
            controller.error(error);
            return;
          }
          controller.close();
          return;
        }
        total += value.length;
        if (!over && total > limit) {
          over = true;
          parts.drop();
        }
        if (over) {
          controller.enqueue(value);
          return;
        }
        try {
          await parts.write(capabilities, value);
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

/** The manifest in text, or null when it is not one of a video bundle of aula. */
function parseManifest(source: string): BundleManifest | null | undefined {
  const json = parseJson(source);
  if (json._tag === "Left") return null;
  const parsed = Parsers.BundleManifest.safeParse(json.right);
  if (!parsed.success) return null;
  const manifest = parsed.data;
  if (!/^[0-9A-Za-z.+-]+$/.test(manifest.aula)) return null;
  if (!manifest.files.some((file) => file.path === manifest.entry)) return null;
  return manifest;
}

/** Whether the text is a site list of aula site: what the web app reads of it (web.ts), the
 * kind of the root and the title and the videos of each series. */
function isSiteList(source: string): boolean {
  const json = parseJson(source);
  return json._tag === "Right" && Parsers.SiteList.safeParse(json.right).success;
}

/** A site refused with 400 and `message`. */
const refused = (message: string): Either<Refusal, SiteRecord> => ({ _tag: "Left", left: new Refusal(400, message) });

/** The checks of a site: the site record of sites/<id>.json, with the id of its player, or a
 * refusal. */
function check({ files, manifests, lists }: SiteInput, player: string): Either<Refusal, SiteRecord> {
  if (manifests.size === 0) {
    return refused(`the site has no ${MANIFEST}: run aula site in the folder of the repository`);
  }
  if (![...files.keys()].some((path) => SITE_LIST.test(path))) {
    return refused("the site has no site list (site-<build>.json): aula site writes it beside the videos");
  }
  if (lists.length !== 1 || !lists.every(isSiteList)) {
    return refused("the site list (site-<build>.json) is not the one of aula site");
  }
  let aula: string | null | undefined = null;
  for (const [path, source] of manifests) {
    const folder = path.slice(0, -MANIFEST.length);
    const manifest = parseManifest(source);
    if (manifest == null) return refused(`${path} is not the manifest of a video bundle of aula`);
    for (const file of manifest.files) {
      if (files.get(folder + file.path)?.size !== file.bytes) {
        return refused(`${path} lists ${file.path} (${String(file.bytes)} bytes), and the site does not have it`);
      }
    }
    if (aula != null && aula !== manifest.aula) {
      return refused(`the site has bundles of aula ${aula} and ${manifest.aula}: make the site again with one version`);
    }
    aula = manifest.aula;
  }
  if (aula == null) return refused(`the site has no ${MANIFEST}`);
  const only = manifests.size === 1 ? [...manifests.keys()][0] : undefined;
  return {
    _tag: "Right",
    right: {
      aula,
      player,
      open: only == null ? "" : only.slice(0, -MANIFEST.length),
      files: Object.fromEntries(files),
    },
  };
}
