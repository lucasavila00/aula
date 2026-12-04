// The pictures of a scene (`m.Image`): what a file is and how big, read from its header. Pure:
// the host gives the bytes (`Host.media`), the same for the CLI and the web app. A picture is
// one still, so the file that goes to the engine has what every viewer shows the same way: a GIF
// is cut after its first frame and a PNG loses its animation chunks; an animated WebP, a JPEG
// with an EXIF rotation, and an SVG whose picture depends on the viewer (scripts, animation,
// text, other files) are refused, with the fix.

import type { MediaSource } from "./media.ts";

/** The most bytes of one picture file. */
export const MAX_PICTURE_BYTES = 10 * 1024 * 1024;

/** The most pixels of one picture (its width times its height). */
export const MAX_PICTURE_PIXELS = 36_000_000;

/** The formats of a picture, for the messages. */
const PICTURE_FORMATS = "PNG, JPEG, WebP, GIF (its first frame) or SVG";

/** A picture that the engine draws: the media type, the size in pixels (for an SVG, the size
 * that it says), and the bytes of the still. */
export interface Picture {
  readonly mime: string;
  readonly width: number;
  readonly height: number;
  readonly bytes: Uint8Array;
}

/** A picture of the project: its path from the project folder, as the engine tells two files
 * apart, and the picture. */
export interface PlacedPicture extends Picture {
  readonly path: string;
}

const megabytes = (bytes: number): string => (bytes / (1024 * 1024)).toFixed(1);

const byteAt = (bytes: Uint8Array, at: number): number => bytes[at] ?? 0;
const ascii = (bytes: Uint8Array, at: number, length: number): string =>
  String.fromCharCode(...bytes.subarray(at, at + length));
const be16 = (bytes: Uint8Array, at: number): number => (byteAt(bytes, at) << 8) | byteAt(bytes, at + 1);
const be32 = (bytes: Uint8Array, at: number): number => be16(bytes, at) * 65536 + be16(bytes, at + 2);
const le16 = (bytes: Uint8Array, at: number): number => byteAt(bytes, at) | (byteAt(bytes, at + 1) << 8);
const le24 = (bytes: Uint8Array, at: number): number => le16(bytes, at) | (byteAt(bytes, at + 2) << 16);
const startsWith = (bytes: Uint8Array, head: readonly number[]): boolean =>
  bytes.length >= head.length && head.every((b, i) => bytes[i] === b);

const join = (...parts: Uint8Array[]): Uint8Array => {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
};

type Found = Picture | string;

/** The picture that the file `source` is, or why aula cannot draw it (a problem that fits after
 * the path of the file). The size is checked before the read. */
export function probePicture(source: MediaSource): Found {
  if (source.size > MAX_PICTURE_BYTES) {
    return `is ${megabytes(source.size)} MB, and the limit is ${megabytes(MAX_PICTURE_BYTES)} MB`;
  }
  const bytes = source.read();
  const found = probeFormat(bytes);
  if (typeof found === "string") return found;
  if (found.width < 1 || found.height < 1) return "has no size";
  if (found.width * found.height > MAX_PICTURE_PIXELS) {
    return `is ${String(found.width)}×${String(found.height)} pixels, and the limit is ${String(MAX_PICTURE_PIXELS / 1_000_000)} million`;
  }
  return found;
}

function probeFormat(bytes: Uint8Array): Found {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return probePng(bytes);
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return probeJpeg(bytes);
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") return probeWebp(bytes);
  if (bytes.length >= 10 && (ascii(bytes, 0, 6) === "GIF87a" || ascii(bytes, 0, 6) === "GIF89a")) {
    return probeGif(bytes);
  }
  const svg = probeSvg(bytes);
  if (svg !== undefined) return svg;
  return `has an unknown format: aula draws ${PICTURE_FORMATS}`;
}

// --- PNG ------------------------------------------------------------------------------------

const APNG_CHUNKS = new Set(["acTL", "fcTL", "fdAT"]);

function probePng(bytes: Uint8Array): Found {
  if (bytes.length < 33 || ascii(bytes, 12, 4) !== "IHDR") return "is not a complete PNG file";
  const kept: Uint8Array[] = [];
  let at = 8;
  let ended = false;
  let animated = false;
  while (at + 12 <= bytes.length) {
    const end = at + 12 + be32(bytes, at);
    if (end > bytes.length) break;
    const type = ascii(bytes, at + 4, 4);
    if (APNG_CHUNKS.has(type)) {
      animated = true;
    } else {
      kept.push(bytes.subarray(at, end));
    }
    at = end;
    if (type === "IEND") {
      ended = true;
      break;
    }
  }
  if (!ended) return "is cut short: it is not a complete PNG file";
  return {
    mime: "image/png",
    width: be32(bytes, 16),
    height: be32(bytes, 20),
    bytes: animated ? join(bytes.subarray(0, 8), ...kept) : bytes,
  };
}

// --- JPEG -----------------------------------------------------------------------------------

const JPEG_SOF = new Set([0xc0, 0xc1, 0xc2]);
const JPEG_OTHER_SOF = new Set([0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf]);

/** The EXIF orientation of the APP1 segment at `data` (1 when it says none). */
function exifOrientation(bytes: Uint8Array, data: number, end: number): number {
  if (ascii(bytes, data, 6) !== "Exif\0\0") return 1;
  const tiff = data + 6;
  const little = ascii(bytes, tiff, 2) === "II";
  const u16 = (at: number): number => (little ? le16(bytes, at) : be16(bytes, at));
  const u32 = (at: number): number => (little ? u16(at) + u16(at + 2) * 65536 : u16(at) * 65536 + u16(at + 2));
  const ifd = tiff + u32(tiff + 4);
  if (ifd + 2 > end) return 1;
  const count = u16(ifd);
  for (let i = 0; i < count; i += 1) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) return 1;
    if (u16(entry) === 0x0112) return u16(entry + 8);
  }
  return 1;
}

function probeJpeg(bytes: Uint8Array): Found {
  let at = 2;
  let orientation = 1;
  while (at + 4 <= bytes.length) {
    if (byteAt(bytes, at) !== 0xff) return "is not a complete JPEG file";
    const marker = byteAt(bytes, at + 1);
    if (marker === 0xff) {
      at += 1;
      continue;
    }
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      at += 2;
      continue;
    }
    const length = be16(bytes, at + 2);
    const end = at + 2 + length;
    if (end > bytes.length) return "is cut short: it is not a complete JPEG file";
    if (marker === 0xe1 && orientation === 1) orientation = exifOrientation(bytes, at + 4, end);
    if (JPEG_OTHER_SOF.has(marker))
      return "is a kind of JPEG that aula does not draw (lossless or arithmetic): save it as a normal JPEG";
    if (JPEG_SOF.has(marker)) {
      if (byteAt(bytes, at + 4) !== 8) return "has more than 8 bits for each color: save it as a normal JPEG";
      const components = byteAt(bytes, at + 9);
      if (components !== 1 && components !== 3) {
        return "is not RGB or gray (a CMYK file): save it as RGB, so every viewer shows the same colors";
      }
      if (orientation !== 1) {
        return `has an EXIF orientation (${String(orientation)}): turn the picture upright and save it again, so every viewer shows it the same way`;
      }
      return { mime: "image/jpeg", width: be16(bytes, at + 7), height: be16(bytes, at + 5), bytes };
    }
    if (marker === 0xda) break;
    at = end;
  }
  return "is cut short: it is not a complete JPEG file";
}

// --- WebP -----------------------------------------------------------------------------------

function probeWebp(bytes: Uint8Array): Found {
  const kind = ascii(bytes, 12, 4);
  const mime = "image/webp";
  if (kind === "VP8X" && bytes.length >= 30) {
    if ((byteAt(bytes, 20) & 0x02) !== 0) {
      return "is an animated WebP: aula draws one still, so save a still WebP (or a PNG)";
    }
    return { mime, width: le24(bytes, 24) + 1, height: le24(bytes, 27) + 1, bytes };
  }
  if (kind === "VP8L" && bytes.length >= 25 && byteAt(bytes, 20) === 0x2f) {
    const bits = le16(bytes, 21) | (le16(bytes, 23) << 16);
    return { mime, width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, bytes };
  }
  if (kind === "VP8 " && bytes.length >= 30 && byteAt(bytes, 23) === 0x9d && byteAt(bytes, 24) === 0x01) {
    return { mime, width: le16(bytes, 26) & 0x3fff, height: le16(bytes, 28) & 0x3fff, bytes };
  }
  return "is not a complete WebP file";
}

// --- GIF ------------------------------------------------------------------------------------

/** The offset after the sub-blocks that start at `at`. */
function afterBlocks(bytes: Uint8Array, start: number): number {
  let at = start;
  while (at < bytes.length) {
    const size = byteAt(bytes, at);
    at += 1 + size;
    if (size === 0) return at;
  }
  return bytes.length + 1;
}

function probeGif(bytes: Uint8Array): Found {
  const flags = byteAt(bytes, 10);
  let at = 13 + (flags & 0x80 ? 3 * 2 ** ((flags & 7) + 1) : 0);
  while (at < bytes.length) {
    const block = byteAt(bytes, at);
    if (block === 0x21) {
      at = afterBlocks(bytes, at + 2);
    } else if (block === 0x2c) {
      const local = byteAt(bytes, at + 9);
      at += 10 + (local & 0x80 ? 3 * 2 ** ((local & 7) + 1) : 0) + 1;
      at = afterBlocks(bytes, at);
      if (at > bytes.length) break;
      return {
        mime: "image/gif",
        width: le16(bytes, 6),
        height: le16(bytes, 8),
        bytes: join(bytes.subarray(0, at), Uint8Array.of(0x3b)),
      };
    } else {
      break;
    }
  }
  return "is cut short: it has no complete first frame";
}

// --- SVG ------------------------------------------------------------------------------------

/** What makes the picture of an SVG file depend on the viewer: a pattern, and the fix. */
const SVG_REFUSED: readonly (readonly [RegExp, string])[] = [
  [/<script\b/i, "has a <script>: aula draws a picture, not a program"],
  [/<foreignObject\b/i, "has a <foreignObject>: its content is not drawn the same way everywhere"],
  [/<(?:animate\w*|set)\b/i, "has an animation (<animate>, <set>): aula draws one still"],
  [/@keyframes\b/i, "has a CSS animation (@keyframes): aula draws one still"],
  [/<image\b/i, "has an <image>: put the picture in the scene as its own m.Image"],
  [
    /<(?:text|tspan|textPath)\b/i,
    "has text: turn the text into paths in the editor, so every viewer draws the same letters",
  ],
  [
    /(?:xlink:)?href\s*=\s*["'](?!#)/i,
    "refers to another file or URL (href): the SVG file must hold all of its picture",
  ],
  [/@import\b|url\(\s*(?!["']?#)/i, "refers to another file or URL: the SVG file must hold all of its picture"],
];

const LENGTH = /^\s*([0-9]*\.?[0-9]+(?:e[+-]?[0-9]+)?)\s*(?:px)?\s*$/i;

/** The value of the attribute `name` of the tag `tag`, if it has it. */
function attribute(tag: string, name: string): string | undefined {
  return new RegExp(`(?:^|\\s)${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`)
    .exec(tag)
    ?.slice(1)
    .find((v) => v !== undefined);
}

function svgSize(root: string): { width: number; height: number } | string {
  const box = attribute(root, "viewBox");
  const given = [attribute(root, "width"), attribute(root, "height")] as const;
  if (given[0] === undefined && given[1] === undefined) {
    const numbers = (box ?? "")
      .trim()
      .split(/[\s,]+/)
      .map(Number);
    const [, , width, height] = numbers;
    if (numbers.length !== 4 || !(width !== undefined && width > 0) || !(height !== undefined && height > 0)) {
      return "has no size: give the <svg> a width and a height, or a viewBox";
    }
    return { width, height };
  }
  const [width, height] = given.map((value) => {
    const found = value === undefined ? null : LENGTH.exec(value);
    return found?.[1] === undefined ? Number.NaN : Number(found[1]);
  });
  if (width === undefined || height === undefined || !(width > 0) || !(height > 0)) {
    return 'has a width and a height that are not both a number of pixels (50% and 2cm change with the viewer): write width="200" height="100"';
  }
  return { width, height };
}

/** The picture of an SVG file, or undefined when the bytes are not one. */
function probeSvg(bytes: Uint8Array): Found | undefined {
  const text = new TextDecoder().decode(bytes);
  if (text.includes("\uFFFD")) return undefined;
  const plain = text.replace(/^\uFEFF/, "").replace(/<!--[\s\S]*?-->/g, "");
  const root = /<svg(\s[^>]*)?>/i.exec(plain);
  if (root === null) return undefined;
  for (const [pattern, problem] of SVG_REFUSED) {
    if (pattern.test(plain)) return problem;
  }
  const size = svgSize(root[1] ?? "");
  if (typeof size === "string") return size;
  return {
    mime: "image/svg+xml",
    width: Math.max(1, Math.round(size.width)),
    height: Math.max(1, Math.round(size.height)),
    bytes,
  };
}
