// The commits of a git pack (gitformat-pack): the guard reads them from a push, to see that the
// push only adds to each draft (ADR 31), that each new commit has the committer email of the
// person who pushed it and, for the first push of a draft, the subject of its first commit (the
// name of the draft). Each entry is a type and a size, then zlib data; a delta names its base by
// its offset in the pack or by its id. Only the parents, the committer email and the subject of
// the commits are kept: the other objects are inflated only to find where the next entry starts.
// A commit that is a delta of an object that is not in the pack (a thin pack) is not read.

import pako from "pako";

import { concat } from "./pkt.ts";

const OFS_DELTA = 6;
const REF_DELTA = 7;
const TYPES: Record<number, string> = { 1: "commit", 2: "tree", 3: "blob", 4: "tag" };

const hex = (bytes: Uint8Array): string => Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");

/** One entry of a pack: its type, its inflated bytes, and the base of a delta (an offset in the
 * pack or an object id). */
interface Entry {
  readonly type: number;
  readonly data: Uint8Array;
  readonly base: number | string | null | undefined;
}

/** A whole object: its type and its bytes. */
interface Whole {
  readonly type: number;
  readonly data: Uint8Array;
}

/** The inflated bytes of the zlib data at `at`, and the offset after it. */
function inflateAt(pack: Uint8Array, at: number): { data: Uint8Array; end: number } {
  const inflator = new pako.Inflate();
  inflator.push(pack.subarray(at), true);
  const failed: number = inflator.err;
  if (failed !== 0) throw new Error(`the pack of the push has bad zlib data at ${String(at)}`);
  const rest: unknown = Reflect.get(Object(Reflect.get(inflator, "strm")), "avail_in");
  if (typeof rest !== "number") throw new Error("pako gave no position after the zlib data");
  const { result } = inflator;
  const data = typeof result === "string" ? new TextEncoder().encode(result) : Uint8Array.from(result);
  return { data, end: pack.length - rest };
}

/** The bytes of `delta` applied to `base`: two sizes, then copy and insert codes. */
function applyDelta(base: Uint8Array, delta: Uint8Array): Uint8Array {
  let at = 0;
  const size = (): number => {
    let value = 0;
    let shift = 0;
    for (;;) {
      const byte = delta[at++] ?? 0;
      value += (byte & 0x7f) * 2 ** shift;
      shift += 7;
      if ((byte & 0x80) === 0) return value;
    }
  };
  size();
  const out = new Uint8Array(size());
  let written = 0;
  while (at < delta.length) {
    const op = delta[at++] ?? 0;
    if ((op & 0x80) !== 0) {
      let offset = 0;
      let length = 0;
      for (let bit = 0; bit < 4; bit += 1) {
        if ((op & (1 << bit)) !== 0) offset += (delta[at++] ?? 0) * 2 ** (8 * bit);
      }
      for (let bit = 0; bit < 3; bit += 1) {
        if ((op & (16 << bit)) !== 0) length += (delta[at++] ?? 0) * 2 ** (8 * bit);
      }
      if (length === 0) length = 0x10000;
      out.set(base.subarray(offset, offset + length), written);
      written += length;
    } else if (op !== 0) {
      out.set(delta.subarray(at, at + op), written);
      at += op;
      written += op;
    } else {
      throw new Error("the pack of the push has a bad delta");
    }
  }
  return out;
}

/** The entries of a pack by offset, or null when the bytes are not a pack. */
function entriesOf(pack: Uint8Array): Map<number, Entry> | null | undefined {
  if (pack.length < 12 || new TextDecoder().decode(pack.subarray(0, 4)) !== "PACK") return null;
  const count = new DataView(pack.buffer, pack.byteOffset, pack.byteLength).getUint32(8);
  const entries = new Map<number, Entry>();
  let at = 12;
  for (let index = 0; index < count; index += 1) {
    const start = at;
    let byte = pack[at++] ?? 0;
    const type = (byte >> 4) & 7;
    while ((byte & 0x80) !== 0) byte = pack[at++] ?? 0;
    let base: number | string | null | undefined = null;
    if (type === OFS_DELTA) {
      byte = pack[at++] ?? 0;
      let offset = byte & 0x7f;
      while ((byte & 0x80) !== 0) {
        byte = pack[at++] ?? 0;
        offset = (offset + 1) * 128 + (byte & 0x7f);
      }
      base = start - offset;
    } else if (type === REF_DELTA) {
      base = hex(pack.subarray(at, at + 20));
      at += 20;
    }
    const { data, end } = inflateAt(pack, at);
    at = end;
    entries.set(start, { type, data, base });
  }
  return entries;
}

/** A commit of a pack: its parents, its committer email and the subject of its message. */
export interface PackCommit {
  readonly parents: readonly string[];
  readonly committer: string;
  readonly subject: string;
}

/** The email of the committer in its header line `committer Name <email> time zone`. */
function committerEmail(line: string | null | undefined): string {
  if (line == null) return "";
  const close = line.lastIndexOf(">");
  const open = line.lastIndexOf("<", close);
  return open >= 0 && close > open ? line.slice(open + 1, close) : "";
}

/** The commits of a pack, by commit id: their parents and their committer email. Empty when the
 * bytes are not a pack. */
export async function packCommits(pack: Uint8Array): Promise<Map<string, PackCommit>> {
  const commits = new Map<string, PackCommit>();
  const entries = entriesOf(pack);
  if (entries == null) return commits;
  const wholes = new Map<number, Whole>();
  const ids = new Map<string, number>();
  const encoder = new TextEncoder();
  const decoder = new TextDecoder();
  // Each round resolves the entries whose base is known; a REF_DELTA may name a later entry.
  for (let progress = true; progress;) {
    progress = false;
    for (const [offset, entry] of entries) {
      if (wholes.has(offset)) continue;
      let whole: Whole | null | undefined = null;
      if (entry.type !== OFS_DELTA && entry.type !== REF_DELTA) whole = entry;
      else {
        const baseOffset = typeof entry.base === "string" ? ids.get(entry.base) : entry.base;
        const base = baseOffset == null ? null : wholes.get(baseOffset);
        if (base != null) whole = { type: base.type, data: applyDelta(base.data, entry.data) };
      }
      const name = whole == null ? null : TYPES[whole.type];
      if (whole == null || name == null) continue;
      wholes.set(offset, whole);
      progress = true;
      const header = encoder.encode(`${name} ${String(whole.data.length)}\0`);
      const id = hex(new Uint8Array(await crypto.subtle.digest("SHA-1", concat([header, whole.data]))));
      ids.set(id, offset);
      if (name !== "commit") continue;
      const text = decoder.decode(whole.data);
      const end = text.indexOf("\n\n");
      const headers = (end < 0 ? text : text.slice(0, end)).split("\n");
      const parents = headers.filter((line) => line.startsWith("parent ")).map((line) => line.slice("parent ".length));
      const committer = headers.find((line) => line.startsWith("committer "));
      const message = end < 0 ? "" : text.slice(end + 2);
      const subject = message.split("\n")[0]?.trim() ?? "";
      commits.set(id, { parents, committer: committerEmail(committer), subject });
    }
  }
  return commits;
}
