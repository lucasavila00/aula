// The phonemizer file: only the part of tiny-voca's GGUF file (`gguf/tiny-voca-js.gguf`) that
// dizione reads. That file also holds the weights of the speech model (5.4 MB of its 8 MB), which
// the narrator does not read: it runs the ONNX export. This file keeps:
//
// - the embedded files (the phonemizer tables, the packed CMU dictionary and their licenses),
//   as their three metadata entries, byte for byte;
// - the tensors of the letter-to-sound model (`g2p/*`), float32, byte for byte.
//
// It is a GGUF file too, so dizione reads it with its own reader. The extraction gives the same
// bytes each time: `pnpm phonemizer-tables` writes `phonemizer.gguf`, and a test checks that the
// committed file is the extraction of the pinned source.

import { readGGUF } from "./src/gguf.js";

/** A pinned file: its URL, its size and its SHA-256. */
export interface PinnedFile {
  url: string;
  bytes: number;
  sha256: string;
}

/** The source: the GGUF file of tiny-voca's plain-JS runtime, at the revision of the narrator. */
export const SOURCE = {
  url: "https://huggingface.co/n4ze3m/tiny-voca/resolve/5fe06641d0afecb3c04bc9faca2cf64d9b2b1600/gguf/tiny-voca-js.gguf",
  bytes: 7_988_384,
  sha256: "8436ad1c9b57c3533c925588a1b3563f906079a89c081ac0bec9f31ad6e28653",
} as const satisfies PinnedFile;

/** The SHA-256 of `phonemizer.gguf`, the extraction of `SOURCE`. */
export const PHONEMIZER_SHA256 = "9cb3356661df0ae80f043843c8cdf28c68a56fd8cf9c092ca497bb837f943935";

/** The size of `phonemizer.gguf` in bytes: the web app shows the progress of its download. */
export const PHONEMIZER_BYTES = 2_514_880;

/** The metadata entries that the reader needs for the embedded files. */
const KEYS = ["audiocpp.embedded_files.names", "audiocpp.embedded_files.offsets", "audiocpp.embedded_files.data"];
/** The tensors of the letter-to-sound model. */
const TENSORS = "g2p/";
const ALIGN = 32;
/** GGUF's tensor type of float32. */
const F32 = 0;

/** The phonemizer file of `source` (the bytes of `SOURCE`). */
export function phonemizerTables(source: ArrayBuffer): Uint8Array<ArrayBuffer> {
  const file = readGGUF(source);
  const keys = KEYS.map((key) => {
    const bytes = file.keys[key];
    if (!bytes) throw new Error(`the source has no metadata ${key}`);
    return bytes;
  });
  const tensors = Object.entries(file.tensors)
    .filter(([name]) => name.startsWith(TENSORS))
    .map(([name, tensor]) => {
      if (tensor.type !== F32) throw new Error(`${name}: tensor type ${String(tensor.type)}, expected float32`);
      return {
        name,
        shape: tensor.shape,
        data: new Uint8Array(tensor.data.buffer, tensor.data.byteOffset, tensor.data.byteLength),
      };
    });
  if (tensors.length === 0) throw new Error(`the source has no ${TENSORS} tensors`);

  const encoder = new TextEncoder();
  const head: number[] = [];
  const u32 = (value: number): void => {
    head.push(...new Uint8Array(new Uint32Array([value]).buffer));
  };
  const u64 = (value: number): void => {
    head.push(...new Uint8Array(new BigUint64Array([BigInt(value)]).buffer));
  };
  u32(0x46554747);
  u32(3);
  u64(tensors.length);
  u64(keys.length);
  const tail: Uint8Array[] = [...keys];
  // The tensor index: name, dimensions (GGUF's order: the reader reverses them), type, offset.
  const index: number[] = [];
  let offset = 0;
  const offsets = tensors.map(({ data }) => {
    const at = offset;
    offset = Math.ceil((at + data.byteLength) / ALIGN) * ALIGN;
    return at;
  });
  tensors.forEach(({ name, shape }, i) => {
    const bytes = encoder.encode(name);
    const before = head.length;
    u64(bytes.length);
    head.push(...bytes);
    u32(shape.length);
    for (const size of shape.toReversed()) u64(size);
    u32(F32);
    u64(offsets[i] ?? 0);
    index.push(...head.splice(before));
  });
  const start = head.length + tail.reduce((sum, bytes) => sum + bytes.length, 0) + index.length;
  const dataStart = Math.ceil(start / ALIGN) * ALIGN;
  const out = new Uint8Array(dataStart + offset);
  let at = 0;
  for (const part of [Uint8Array.from(head), ...tail, Uint8Array.from(index)]) {
    out.set(part, at);
    at += part.length;
  }
  tensors.forEach(({ data }, i) => {
    out.set(data, dataStart + (offsets[i] ?? 0));
  });
  return out;
}
