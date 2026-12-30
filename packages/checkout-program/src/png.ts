// PNG files of 8-bit pixels, for the tests that compare pictures: the decoder reads the RGB and
// RGBA files of the renderer, and the encoder writes the golden frames (packages/dev-scripts/test/golden-frames.test.ts).

import { crc32, deflateSync, inflateSync } from "node:zlib";

/** The straight 8-bit RGBA pixels of a picture, row after row. */
export interface Bitmap {
  width: number;
  height: number;
  rgba: Uint8Array;
}

function u32(bytes: Uint8Array, at: number): number {
  return ((bytes[at] ?? 0) << 24) | ((bytes[at + 1] ?? 0) << 16) | ((bytes[at + 2] ?? 0) << 8) | (bytes[at + 3] ?? 0);
}

function paeth(a: number, b: number, c: number): number {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  return pb <= pc ? b : c;
}

/** 8-bit RGB or RGBA PNG to straight pixels. Enough for the 854×480 stills. */
export function decodePng(png: Uint8Array): Bitmap {
  let at = 8;
  let width = 0;
  let height = 0;
  let color = 0;
  const idat: Uint8Array[] = [];
  while (at + 8 <= png.length) {
    const length = u32(png, at);
    const kind = String.fromCharCode(png[at + 4] ?? 0, png[at + 5] ?? 0, png[at + 6] ?? 0, png[at + 7] ?? 0);
    const data = png.subarray(at + 8, at + 8 + length);
    if (kind === "IHDR") {
      width = u32(data, 0);
      height = u32(data, 4);
      color = data[9] ?? 0;
    } else if (kind === "IDAT") idat.push(data);
    else if (kind === "IEND") break;
    at += 12 + length;
  }
  const channels = color === 6 ? 4 : 3;
  const raw = inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const rgba = new Uint8Array(width * height * 4);
  let src = 0;
  const prior = new Uint8Array(stride);
  const row = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const filter = raw[src] ?? 0;
    src += 1;
    for (let i = 0; i < stride; i++) {
      const value = raw[src] ?? 0;
      src += 1;
      const left = i >= channels ? (row[i - channels] ?? 0) : 0;
      const up = prior[i] ?? 0;
      const ul = i >= channels ? (prior[i - channels] ?? 0) : 0;
      if (filter === 1) row[i] = (value + left) & 255;
      else if (filter === 2) row[i] = (value + up) & 255;
      else if (filter === 3) row[i] = (value + Math.floor((left + up) / 2)) & 255;
      else if (filter === 4) row[i] = (value + paeth(left, up, ul)) & 255;
      else row[i] = value;
    }
    for (let x = 0; x < width; x++) {
      const i = x * channels;
      const o = (y * width + x) * 4;
      rgba[o] = row[i] ?? 0;
      rgba[o + 1] = row[i + 1] ?? 0;
      rgba[o + 2] = row[i + 2] ?? 0;
      rgba[o + 3] = channels === 4 ? (row[i + 3] ?? 255) : 255;
    }
    prior.set(row);
  }
  return { width, height, rgba };
}

/** The chunk `kind` with `data`: its length, its kind, its data and its CRC. */
function chunk(kind: string, data: Uint8Array): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(kind, 4, "latin1");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])), 0);
  return Buffer.concat([head, data, crc]);
}

/** `image` as an 8-bit RGB PNG file (its alpha is dropped: a frame is opaque). Each row has the
 * filter that gives the smallest sum of its bytes, as most encoders choose. */
export function encodePng(image: Bitmap): Uint8Array {
  const { width, height, rgba } = image;
  const stride = width * 3;
  const rows: Uint8Array[] = [];
  let prior = new Uint8Array(stride);
  for (let y = 0; y < height; y++) {
    const row = new Uint8Array(stride);
    for (let x = 0; x < width; x++) {
      row[x * 3] = rgba[(y * width + x) * 4] ?? 0;
      row[x * 3 + 1] = rgba[(y * width + x) * 4 + 1] ?? 0;
      row[x * 3 + 2] = rgba[(y * width + x) * 4 + 2] ?? 0;
    }
    let best: Uint8Array | null | undefined = null;
    let bestSum = Number.POSITIVE_INFINITY;
    for (let filter = 0; filter <= 4; filter++) {
      const out = new Uint8Array(stride + 1);
      out[0] = filter;
      let sum = 0;
      for (let i = 0; i < stride; i++) {
        const value = row[i] ?? 0;
        const left = i >= 3 ? (row[i - 3] ?? 0) : 0;
        const up = prior[i] ?? 0;
        const ul = i >= 3 ? (prior[i - 3] ?? 0) : 0;
        const predicted = [0, left, up, Math.floor((left + up) / 2), paeth(left, up, ul)][filter] ?? 0;
        const byte = (value - predicted) & 255;
        out[i + 1] = byte;
        sum += byte < 128 ? byte : 256 - byte;
      }
      if (sum < bestSum) {
        best = out;
        bestSum = sum;
      }
    }
    if (best) rows.push(best);
    prior = row;
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = 2;
  const signature = Uint8Array.of(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
  return Buffer.concat([
    signature,
    chunk("IHDR", header),
    chunk("IDAT", deflateSync(Buffer.concat(rows), { level: 9 })),
    chunk("IEND", new Uint8Array(0)),
  ]);
}

/** The pixels where `actual` and `expected` differ in a channel by more than `threshold`: in red,
 * on the expected picture made dim and grey. */
export function diff(actual: Bitmap, expected: Bitmap, threshold: number): { image: Bitmap; count: number } {
  const rgba = new Uint8Array(actual.width * actual.height * 4);
  let count = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    let changed = false;
    for (let k = 0; k < 3; k++)
      if (Math.abs((actual.rgba[i + k] ?? 0) - (expected.rgba[i + k] ?? 0)) > threshold) changed = true;
    const grey = ((expected.rgba[i] ?? 0) + (expected.rgba[i + 1] ?? 0) + (expected.rgba[i + 2] ?? 0)) / 12;
    if (changed) count++;
    rgba.set(changed ? [255, 0, 0, 255] : [grey, grey, grey, 255], i);
  }
  return { image: { width: actual.width, height: actual.height, rgba }, count };
}
