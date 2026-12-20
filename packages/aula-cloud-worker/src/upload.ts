// Stores the site of a build: one multipart upload of the tar of its `dist/` (but the files of its
// player) into R2 at sites/<id>.tar, and its record at sites/<id>.json last: what the metadata file
// of the build said (contract 1), the id of its player (player-files.ts) and the index of its
// files. The Worker reads no file of the site: it checks that each video has its page. The id of a
// site comes from the job that made it (`siteId`): R2 is immutable (ADR 33), so a job has one
// site, written one time. The app runs none of the code of the site.

import type { Capabilities } from "@beff/diy";
import type { BuildBuilt } from "aula-cloud-core";
import type { Either } from "aula-engine/errors";

import type { WallClockCapability } from "./capabilities.ts";
import type { Settings } from "./env.ts";
import { contentType } from "./mime.ts";
import { concat } from "./pkt.ts";
import { once } from "./r2.ts";
import { readSite, type SiteRecord, type SiteTarFile } from "./site.ts";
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

/** A site in R2: its id, and the id of each video in it. */
export interface StoredSite {
  readonly id: string;
  readonly videos: readonly string[];
}

/** The site `id` when R2 has its record: a job whose site R2 has stores no new site (ADR 33). */
export async function keptSite(bucket: R2Bucket, id: string): Promise<StoredSite | null | undefined> {
  const site = await readSite(bucket, id);
  return site == null ? null : { id, videos: site.videos.map((video) => video.id) };
}

/** Stores the tar of `dist/` of the build `metadata` at sites/<id>.tar and checks the site, or
 * gives why it is refused as a `Left` (then nothing of it stays in R2). Each build of the app goes
 * through it: the output of a Container is user input. A file of the player (`player.files` of the
 * metadata file, which the player `player` stores) is not kept in the tar. The record goes to
 * sites/<id>.json last. R2 has no condition for a multipart upload, so the store fails when R2 has
 * the tar already: a tar with no record is of a store that stopped, and R2 never replaces an
 * object. */
export async function storeSite(
  capabilities: Capabilities<WallClockCapability>,
  body: ReadableStream<Uint8Array>,
  env: StoreEnv,
  config: Settings,
  id: string,
  metadata: BuildBuilt,
  player: string,
): Promise<Either<Refusal, StoredSite>> {
  const files = new Map<string, SiteTarFile>();
  const playerFiles = new Set(metadata.player.files.map((file) => file.path));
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
  const read = await readTar(stream, config.maxBytes, tooLarge, async (path, size, offset) => {
    if (playerFiles.has(path)) return null;
    time.bytes += size;
    files.set(path, { offset, size, type: contentType(path) });
    return null;
  });
  if (read._tag === "Left") return read;
  const tarEnd = capabilities.clock.wall();
  const site = check(files, metadata, player);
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
  await env.BUNDLES.put(`sites/${id}.json`, JSON.stringify(site.right), once());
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
  return { _tag: "Right", right: { id, videos: metadata.videos.map((video) => video.id) } };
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

/** A site refused with 400 and `message`. */
const refused = (message: string): Either<Refusal, SiteRecord> => ({ _tag: "Left", left: new Refusal(400, message) });

/** The checks of a site with the files `files` of the build `metadata`: the record of
 * sites/<id>.json, with the id of its player, or a refusal. */
function check(
  files: ReadonlyMap<string, SiteTarFile>,
  metadata: BuildBuilt,
  player: string,
): Either<Refusal, SiteRecord> {
  for (const video of metadata.videos) {
    if (!files.has(`${video.page}index.html`)) {
      return refused(`the site has no page ${video.page}index.html of the video ${video.id}`);
    }
  }
  const narration = metadata.narration;
  if (narration == null) return refused("the site has no narration");
  return {
    _tag: "Right",
    right: {
      contract: metadata.contract,
      aula: metadata.aula,
      site: metadata.site,
      videos: metadata.videos,
      player,
      lite: metadata.player.lite,
      narration,
      files: Object.fromEntries(files),
    },
  };
}
