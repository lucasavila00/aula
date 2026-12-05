// The files that an `embed` plays: what a file is and how long it is, read from its header.
// `probeMedia` is pure: the host gives the bytes of the file (`Host.media`), the same for the
// CLI and the web app. The length is the one in the header, so every command gets the same
// number. Not here: decoding. The export and the browser play the file.

/** The most bytes of one file of an `embed`. */
export const MAX_CLIP_BYTES = 50 * 1024 * 1024;

/** What a file is: a video, a sound or a picture (the picture of a sound), its format and, for a
 * video and a sound, its length in seconds. */
export type MediaInfo =
  | { readonly kind: "video"; readonly format: "mp4" | "webm"; readonly seconds: number }
  | { readonly kind: "sound"; readonly format: "wav" | "mp3"; readonly seconds: number }
  | { readonly kind: "image"; readonly format: "png" | "jpeg" };

/** A file of the project that the host can read: its size, and its bytes. */
export interface MediaSource {
  readonly size: number;
  read(): Uint8Array;
}

/** The formats that an `embed` plays, for the messages. */
export const MEDIA_FORMATS =
  "MP4 (H.264, AAC) or WebM (VP8 or VP9, Opus or Vorbis) video; WAV (PCM) or MP3 sound; PNG or JPEG picture";

const ascii = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));

const view = (bytes: Uint8Array): DataView => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

const SIGNATURE_PNG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** The MB of `bytes`, for a message. */
const megabytes = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

/** What the file `source` is, or why aula cannot play it (a problem that fits after the path of
 * the file). The size is checked before the read. */
export function probeMedia(source: MediaSource): MediaInfo | string {
  if (source.size > MAX_CLIP_BYTES) {
    return `is ${megabytes(source.size)} MB, and the limit is ${megabytes(MAX_CLIP_BYTES)} MB`;
  }
  const bytes = source.read();
  if (bytes.length >= 8 && SIGNATURE_PNG.every((b, i) => bytes[i] === b)) return { kind: "image", format: "png" };
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return { kind: "image", format: "jpeg" };
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") return probeWav(bytes);
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") return probeMp4(bytes);
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return probeWebm(bytes);
  }
  const mp3 = probeMp3(bytes);
  if (mp3 !== undefined) return mp3;
  return `has an unknown format: aula plays ${MEDIA_FORMATS}`;
}

/** A length in seconds that is a number above 0, or the problem of a header with no length. */
function lengthOf(seconds: number): number | string {
  return Number.isFinite(seconds) && seconds > 0 ? seconds : "has no length in its header";
}

// --- WAV ------------------------------------------------------------------------------------

function probeWav(bytes: Uint8Array): MediaInfo | string {
  const data = view(bytes);
  let at = 12;
  let byteRate = 0;
  let format = -1;
  while (at + 8 <= bytes.length) {
    const id = ascii(bytes, at, 4);
    const size = data.getUint32(at + 4, true);
    const body = at + 8;
    if (id === "fmt " && body + 16 <= bytes.length) {
      format = data.getUint16(body, true);
      // WAVE_FORMAT_EXTENSIBLE: the format is the first two bytes of its sub-format.
      if (format === 0xfffe && size >= 26 && body + 26 <= bytes.length) format = data.getUint16(body + 24, true);
      byteRate = data.getUint32(body + 8, true);
    } else if (id === "data") {
      if (format !== 1) return `is a WAV file that is not PCM (format ${String(format)})`;
      // A size that is 0 or past the end of the file (a stream) is the rest of the file.
      const length = size === 0 || size > bytes.length - body ? bytes.length - body : size;
      const seconds = lengthOf(byteRate > 0 ? length / byteRate : 0);
      return typeof seconds === "string" ? seconds : { kind: "sound", format: "wav", seconds };
    }
    at = body + size + (size % 2);
  }
  return format === -1 ? "has a WAV header with no fmt chunk" : "has a WAV header with no data chunk";
}

// --- MP3 ------------------------------------------------------------------------------------

const MP3_BITRATES = {
  // MPEG 1, layer III.
  1: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  // MPEG 2 and 2.5, layer III.
  2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
} as const;
const MP3_RATES = [44100, 48000, 32000] as const;

interface Mp3Frame {
  readonly length: number;
  readonly samples: number;
  readonly rate: number;
}

/** The layer III frame header at `at`, or undefined. */
function mp3Frame(bytes: Uint8Array, at: number): Mp3Frame | undefined {
  const [b0, b1, b2] = [bytes[at], bytes[at + 1], bytes[at + 2]];
  if (b0 !== 0xff || b1 === undefined || b2 === undefined || (b1 & 0xe0) !== 0xe0) return undefined;
  const version = (b1 >> 3) & 3; // 0: 2.5, 2: 2, 3: 1
  const layer = (b1 >> 1) & 3; // 1: III
  if (version === 1 || layer !== 1) return undefined;
  const bitrateIndex = b2 >> 4;
  const rateIndex = (b2 >> 2) & 3;
  if (bitrateIndex === 0 || bitrateIndex === 15 || rateIndex === 3) return undefined;
  const mpeg1 = version === 3;
  const bitrate = MP3_BITRATES[mpeg1 ? 1 : 2][bitrateIndex] ?? 0;
  const rate = (MP3_RATES[rateIndex] ?? 0) / (version === 3 ? 1 : version === 2 ? 2 : 4);
  const padding = (b2 >> 1) & 1;
  const samples = mpeg1 ? 1152 : 576;
  const length = Math.floor(((mpeg1 ? 144000 : 72000) * bitrate) / rate) + padding;
  return length > 4 ? { length, samples, rate } : undefined;
}

/** An MP3 file (undefined when the bytes are not one): the sum of the samples of its frames. */
function probeMp3(bytes: Uint8Array): MediaInfo | string | undefined {
  let at = 0;
  if (bytes.length >= 10 && ascii(bytes, 0, 3) === "ID3") {
    const size = ((bytes[6] ?? 0) << 21) | ((bytes[7] ?? 0) << 14) | ((bytes[8] ?? 0) << 7) | (bytes[9] ?? 0);
    at = 10 + size;
  }
  // The first frame must start at once (after the tag): a file with another format has no frames.
  let first = mp3Frame(bytes, at);
  for (let skip = 0; first === undefined && skip < 4096 && at < bytes.length; skip++) first = mp3Frame(bytes, ++at);
  if (first === undefined) return undefined;
  const firstAt = at;
  const next = mp3Frame(bytes, at + first.length);
  if (next === undefined && at + first.length < bytes.length - 128) return undefined;
  let samples = 0;
  let frames = 0;
  while (at < bytes.length) {
    const frame = mp3Frame(bytes, at);
    if (frame === undefined) break;
    if (at + frame.length > bytes.length + 1) break;
    frames += 1;
    samples += frame.samples;
    at += frame.length;
  }
  // A Xing or Info frame has no sound: it is the first frame, and it is not in the length.
  const tag = /Xing|Info/.test(ascii(bytes, firstAt + 4, 40));
  const seconds = lengthOf((samples - (tag && frames > 1 ? first.samples : 0)) / first.rate);
  return typeof seconds === "string" ? seconds : { kind: "sound", format: "mp3", seconds };
}

// --- MP4 ------------------------------------------------------------------------------------

interface Box {
  readonly type: string;
  /** The first byte of the body, and the byte after it. */
  readonly start: number;
  readonly end: number;
}

/** The boxes of `bytes` from `from` to `to`. A box that does not fit stops the list. */
function boxes(bytes: Uint8Array, from: number, to: number): Box[] {
  const data = view(bytes);
  const out: Box[] = [];
  let at = from;
  while (at + 8 <= to) {
    let size = data.getUint32(at, false);
    const type = ascii(bytes, at + 4, 4);
    let head = 8;
    if (size === 1) {
      if (at + 16 > to) break;
      size = Number(data.getBigUint64(at + 8, false));
      head = 16;
    } else if (size === 0) {
      size = to - at;
    }
    if (size < head || at + size > to) break;
    out.push({ type, start: at + head, end: at + size });
    at += size;
  }
  return out;
}

const childOf = (bytes: Uint8Array, box: Box | undefined, type: string, skip = 0): Box | undefined =>
  box === undefined ? undefined : boxes(bytes, box.start + skip, box.end).find((b) => b.type === type);

/** The codec of the AAC description of an `mp4a` entry (`esds`): its object type, or undefined. */
function aacObjectType(bytes: Uint8Array, entry: Box): number | undefined {
  // An audio sample entry has 28 bytes before its boxes.
  const esds = childOf(bytes, entry, "esds", 28);
  if (esds === undefined) return undefined;
  // version and flags (4), then descriptors: ES (tag 3), then DecoderConfig (tag 4).
  let at = esds.start + 4;
  const length = (): number => {
    let size = 0;
    for (let i = 0; i < 4 && at < esds.end; i++) {
      const b = bytes[at++] ?? 0;
      size = (size << 7) | (b & 0x7f);
      if ((b & 0x80) === 0) break;
    }
    return size;
  };
  if (bytes[at++] !== 3) return undefined;
  length();
  at += 2;
  const flags = bytes[at++] ?? 0;
  if (flags & 0x80) at += 2;
  if (flags & 0x40) at += 1 + (bytes[at] ?? 0);
  if (flags & 0x20) at += 2;
  if (bytes[at++] !== 4) return undefined;
  length();
  return bytes[at];
}

function probeMp4(bytes: Uint8Array): MediaInfo | string {
  const data = view(bytes);
  const moov = boxes(bytes, 0, bytes.length).find((b) => b.type === "moov");
  if (moov === undefined)
    return "has an MP4 header with no movie box (moov): it may be cut, or not ready for streaming";
  const mvhd = childOf(bytes, moov, "mvhd");
  let seconds = 0;
  if (mvhd !== undefined) {
    const version = bytes[mvhd.start] ?? 0;
    const at = mvhd.start + 4 + (version === 1 ? 16 : 8);
    if (at + (version === 1 ? 12 : 8) <= mvhd.end) {
      const scale = data.getUint32(at, false);
      const duration = version === 1 ? Number(data.getBigUint64(at + 4, false)) : data.getUint32(at + 4, false);
      seconds = scale > 0 ? duration / scale : 0;
    }
    if (seconds === 0) {
      // A fragmented file has its length in `mvex/mehd`.
      const mehd = childOf(bytes, childOf(bytes, moov, "mvex"), "mehd");
      if (mehd !== undefined && scaleOf(data, mvhd) > 0) {
        const wide = (bytes[mehd.start] ?? 0) === 1;
        const fragment = wide
          ? Number(data.getBigUint64(mehd.start + 4, false))
          : data.getUint32(mehd.start + 4, false);
        seconds = fragment / scaleOf(data, mvhd);
      }
    }
  }
  let video: string | undefined;
  let audio: string | undefined;
  for (const trak of boxes(bytes, moov.start, moov.end).filter((b) => b.type === "trak")) {
    const mdia = childOf(bytes, trak, "mdia");
    const hdlr = childOf(bytes, mdia, "hdlr");
    const handler = hdlr === undefined ? "" : ascii(bytes, hdlr.start + 8, 4);
    const stsd = childOf(bytes, childOf(bytes, childOf(bytes, mdia, "minf"), "stbl"), "stsd");
    // version and flags (4), the number of entries (4), then the first entry.
    const entry = stsd === undefined ? undefined : boxes(bytes, stsd.start + 8, stsd.end)[0];
    if (entry === undefined) continue;
    if (handler === "vide") video ??= entry.type;
    if (handler === "soun") {
      audio ??= entry.type;
      if (entry.type === "mp4a") {
        const type = aacObjectType(bytes, entry);
        if (type !== undefined && ![0x40, 0x66, 0x67, 0x68].includes(type)) {
          audio = `mp4a with object type 0x${type.toString(16)}`;
        }
      }
    }
  }
  if (video === undefined) return "has no video track: a sound is a WAV or MP3 file";
  if (video !== "avc1" && video !== "avc3") return `has the video codec ${video}, and aula plays H.264 (avc1) in MP4`;
  if (audio !== undefined && audio !== "mp4a") return `has the audio codec ${audio}, and aula plays AAC (mp4a) in MP4`;
  const length = lengthOf(seconds);
  return typeof length === "string" ? length : { kind: "video", format: "mp4", seconds: length };
}

const scaleOf = (data: DataView, mvhd: Box): number =>
  data.getUint32(mvhd.start + 4 + (data.getUint8(mvhd.start) === 1 ? 16 : 8), false);

// --- WebM -----------------------------------------------------------------------------------

/** One EBML element: its id (with its length marker), and where its body is. `end` is the end of
 * the body, or `Infinity` for an element of unknown size. */
interface Element {
  readonly id: number;
  readonly start: number;
  readonly end: number;
}

/** The element at `at`, or undefined at the end of the bytes or at a wrong id or size. */
function element(bytes: Uint8Array, at: number): Element | undefined {
  const first = bytes[at];
  if (first === undefined || first === 0) return undefined;
  const idLength = Math.clz32(first) - 24 + 1;
  if (idLength > 4 || at + idLength >= bytes.length) return undefined;
  let id = 0;
  for (let i = 0; i < idLength; i++) id = id * 256 + (bytes[at + i] ?? 0);
  const sizeAt = at + idLength;
  const sizeFirst = bytes[sizeAt];
  if (sizeFirst === undefined || sizeFirst === 0) return undefined;
  const sizeLength = Math.clz32(sizeFirst) - 24 + 1;
  if (sizeLength > 8 || sizeAt + sizeLength > bytes.length) return undefined;
  let size = sizeFirst & (0xff >> sizeLength);
  let unknown = size === 0xff >> sizeLength;
  for (let i = 1; i < sizeLength; i++) {
    const b = bytes[sizeAt + i] ?? 0;
    size = size * 256 + b;
    if (b !== 0xff) unknown = false;
  }
  const start = sizeAt + sizeLength;
  return { id, start, end: unknown ? Infinity : start + size };
}

/** The children of the element body `[from, to)`, up to the first cluster. */
function children(bytes: Uint8Array, from: number, to: number): Element[] {
  const out: Element[] = [];
  let at = from;
  while (at < to && at < bytes.length) {
    const e = element(bytes, at);
    if (e === undefined) break;
    out.push(e);
    if (e.end === Infinity) break;
    at = e.end;
  }
  return out;
}

const WEBM = {
  segment: 0x18538067,
  info: 0x1549a966,
  tracks: 0x1654ae6b,
  entry: 0xae,
  type: 0x83,
  codec: 0x86,
  scale: 0x2ad7b1,
  duration: 0x4489,
  docType: 0x4282,
  header: 0x1a45dfa3,
} as const;

function probeWebm(bytes: Uint8Array): MediaInfo | string {
  const data = view(bytes);
  const top = children(bytes, 0, bytes.length);
  const head = top.find((e) => e.id === WEBM.header);
  const docType = head && children(bytes, head.start, head.end).find((e) => e.id === WEBM.docType);
  if (docType === undefined || ascii(bytes, docType.start, docType.end - docType.start) !== "webm") {
    return `has the EBML header of a file that is not WebM: aula plays ${MEDIA_FORMATS}`;
  }
  const segment = top.find((e) => e.id === WEBM.segment);
  if (segment === undefined) return "has no segment: a WebM file is cut";
  const parts = children(bytes, segment.start, Math.min(segment.end, bytes.length));
  const info = parts.find((e) => e.id === WEBM.info);
  const tracks = parts.find((e) => e.id === WEBM.tracks);
  if (info === undefined || tracks === undefined) return "has no length in its header";
  const fields = children(bytes, info.start, info.end);
  const scale = fields.find((e) => e.id === WEBM.scale);
  let timecode = 1_000_000;
  if (scale !== undefined) {
    timecode = 0;
    for (let i = scale.start; i < scale.end; i++) timecode = timecode * 256 + (bytes[i] ?? 0);
  }
  const long = fields.find((e) => e.id === WEBM.duration);
  let seconds = 0;
  if (long !== undefined) {
    const size = long.end - long.start;
    if (size === 4) seconds = (data.getFloat32(long.start, false) * timecode) / 1e9;
    if (size === 8) seconds = (data.getFloat64(long.start, false) * timecode) / 1e9;
  }
  let video = false;
  for (const entry of children(bytes, tracks.start, tracks.end).filter((e) => e.id === WEBM.entry)) {
    const fieldsOf = children(bytes, entry.start, entry.end);
    const type = fieldsOf.find((e) => e.id === WEBM.type);
    const codec = fieldsOf.find((e) => e.id === WEBM.codec);
    const name = codec === undefined ? "" : ascii(bytes, codec.start, codec.end - codec.start);
    if (type !== undefined && bytes[type.start] === 1) {
      video = true;
      if (name !== "V_VP8" && name !== "V_VP9") return `has the video codec ${name}, and aula plays VP8 or VP9 in WebM`;
    } else if (type !== undefined && bytes[type.start] === 2) {
      if (name !== "A_OPUS" && name !== "A_VORBIS") {
        return `has the audio codec ${name}, and aula plays Opus or Vorbis in WebM`;
      }
    }
  }
  if (!video) return "has no video track: a sound is a WAV or MP3 file";
  const length = lengthOf(seconds);
  return typeof length === "string" ? length : { kind: "video", format: "webm", seconds: length };
}

// --- paths ----------------------------------------------------------------------------------

/** The path `given` of a file of the project, from the folder `from` of the project (default: the
 * project folder), as a path from the project folder with no `.` and no `..`, or the problem with
 * it: a URL, an absolute path, or a path outside the project folder. */
export function projectPath(given: string, from = ""): { path: string } | { problem: string } {
  if (given.trim() === "") return { problem: "has an empty path" };
  if (/^[a-z][a-z0-9+.-]*:/i.test(given)) {
    return { problem: `is a URL (${JSON.stringify(given)}): aula plays files of the project folder` };
  }
  if (given.startsWith("/") || given.includes("\\")) {
    return { problem: `is not a path from the project folder with "/" (${JSON.stringify(given)})` };
  }
  const parts: string[] = from.split("/").filter((part) => part !== "");
  for (const part of given.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (parts.pop() === undefined) return { problem: `is outside the project folder (${JSON.stringify(given)})` };
    } else {
      parts.push(part);
    }
  }
  return parts.length === 0 ? { problem: "has an empty path" } : { path: parts.join("/") };
}
