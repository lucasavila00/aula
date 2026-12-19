// A site in R2: its tar at sites/<id>.tar and its index at sites/<id>.json. The index lists each
// file of the site (but the player's files) with its offset and size in the tar and its content
// type. The files of a site never change, so readSite keeps the index in memory once it has read
// it. A file of a site is a ranged get of the tar, and a browser's Range request is a sub-range of
// that file.

/** One file of a site in its tar. */
export interface SiteTarFile {
  readonly offset: number;
  readonly size: number;
  readonly type: string;
}

/** The finished cues of `cloud/voice` of a site (narration.ts): the voice of their keys and the
 * build of aula that made them. The player reads it at `/s/<id>/aula-cloud-voice.json`. */
export interface SiteVoice {
  readonly voice: string;
  readonly build: string;
}

/** What sites/<id>.json keeps: the aula version, the path that the link opens, its files, and its
 * finished cues of `cloud/voice` (null: the build made none). */
export interface SiteRecord {
  readonly aula: string;
  readonly open: string;
  readonly files: Readonly<Record<string, SiteTarFile>>;
  readonly cloud?: SiteVoice | null | undefined;
}

/** A site record with its id: where its tar is. */
export interface Site extends SiteRecord {
  readonly id: string;
}

/** The file of a site where the media origin answers its `SiteVoice`, and the folder of its
 * finished cues (`aula-cue/<hash>`). No file of a site has these paths. */
export const CLOUD_VOICE_FILE = "aula-cloud-voice.json";
export const CUE_FOLDER = "aula-cue";

/** The indexes read so far: the files of a site never change. */
const sites = new Map<string, Site>();

/** The site with the id `id`, or null when R2 has no record of it: sites/<id>.json is written
 * last, so a site with no record is never served. */
export async function readSite(bucket: R2Bucket, id: string): Promise<Site | null | undefined> {
  const cached = sites.get(id);
  if (cached != null) return cached;
  const object = await bucket.get(`sites/${id}.json`);
  if (object == null) return null;
  const record = await object.json<SiteRecord>();
  const site = { ...record, id };
  sites.set(id, site);
  return site;
}

/** The file at `path` of the site, or null when the index does not have it. */
export function siteFile(site: Site, path: string): SiteTarFile | null | undefined {
  if (!Object.hasOwn(site.files, path)) return null;
  return site.files[path];
}

/** A Range request of a file of `size` bytes: the whole file (200), a sub-range (206), or a
 * range that no byte of the file satisfies (416). */
export type ByteRange =
  | { readonly kind: "full"; readonly offset: 0; readonly length: number }
  | {
      readonly kind: "partial";
      readonly offset: number;
      readonly length: number;
      readonly start: number;
      readonly end: number;
    }
  | { readonly kind: "unsatisfiable" };

/** The range of a file of `size` bytes that the Range header `header` asks for. A header that is
 * absent, of another unit or with several ranges gives the whole file. */
export function byteRange(header: string | null | undefined, size: number): ByteRange {
  if (header == null || header === "") return { kind: "full", offset: 0, length: size };
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (match == null) return { kind: "full", offset: 0, length: size };
  const startText = match[1] ?? "";
  const endText = match[2] ?? "";
  if (startText === "" && endText === "") return { kind: "full", offset: 0, length: size };
  if (size === 0) return { kind: "unsatisfiable" };
  if (startText === "") {
    const suffix = Number(endText);
    if (!Number.isSafeInteger(suffix) || suffix <= 0) return { kind: "unsatisfiable" };
    const length = Math.min(suffix, size);
    const offset = size - length;
    return { kind: "partial", offset, length, start: offset, end: size - 1 };
  }
  const start = Number(startText);
  if (!Number.isSafeInteger(start) || start >= size) return { kind: "unsatisfiable" };
  const endTextNumber = endText === "" ? size - 1 : Number(endText);
  if (!Number.isSafeInteger(endTextNumber)) return { kind: "unsatisfiable" };
  const end = Math.min(endTextNumber, size - 1);
  if (end < start) return { kind: "unsatisfiable" };
  return { kind: "partial", offset: start, length: end - start + 1, start, end };
}

/** The response of the file at `path` of `site`, from the ranged get of its tar. Null when the
 * index or the tar does not have it. The caller adds the ETag, the Cache-Control and the isolation
 * headers of the media origin. */
export async function fileBody(
  bucket: R2Bucket,
  site: Site,
  path: string,
  rangeHeader: string | null | undefined,
): Promise<Response | null | undefined> {
  const file = siteFile(site, path);
  if (file == null) return null;
  const range = byteRange(rangeHeader, file.size);
  if (range.kind === "unsatisfiable") {
    return new Response(null, {
      status: 416,
      headers: {
        "Content-Type": file.type,
        "Content-Range": `bytes */${String(file.size)}`,
        "Accept-Ranges": "bytes",
      },
    });
  }
  if (file.size === 0) {
    return new Response(new Uint8Array(0), {
      status: 200,
      headers: {
        "Content-Type": file.type,
        "Content-Length": "0",
        "Accept-Ranges": "bytes",
      },
    });
  }
  const object = await bucket.get(`sites/${site.id}.tar`, {
    range: { offset: file.offset + range.offset, length: range.length },
  });
  if (object == null) return null;
  const headers = new Headers({
    "Content-Type": file.type,
    "Content-Length": String(range.length),
    "Accept-Ranges": "bytes",
  });
  if (range.kind === "partial") {
    headers.set("Content-Range", `bytes ${String(range.start)}-${String(range.end)}/${String(file.size)}`);
  }
  return new Response(object.body, { status: range.kind === "partial" ? 206 : 200, headers });
}

/** The JSON file at `path` of `site` (a manifest or the site list), or null when the index or the
 * tar does not have it. */
export async function fileJson<T>(bucket: R2Bucket, site: Site, path: string): Promise<T | null | undefined> {
  const file = siteFile(site, path);
  if (file == null) return null;
  const object = await bucket.get(`sites/${site.id}.tar`, {
    range: { offset: file.offset, length: file.size },
  });
  if (object == null) return null;
  const value = await object.json<T>();
  return value;
}
