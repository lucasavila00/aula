// The bytes of the messages between the worker pool (`@beff/aula-project/pool`) and a worker
// process (pool-node.ts and pool-worker.ts): the Node transport of the pool. Each
// message is one JSON line. A typed array in a message (the samples of a cue) is not written as
// JSON numbers: it goes as a binary frame right after the line. The line then has `frames`, the
// byte length of each frame, and the typed array is a placeholder `{ "$frame": i, "type": … }`.
// The pool and its workers write these messages in the same run, so each side reads them as their
// type (AGENTS.md); the reader only checks the fields that it routes on.

import type { ParentMessage, WorkerMessage } from "@beff/aula-project/pool";

/** The key of the placeholder of a typed array. */
const FRAME = "$frame";

/** The typed arrays that a message can carry as frames, by name. */
const VIEWS = {
  Float32Array,
  Float64Array,
  Int8Array,
  Int16Array,
  Int32Array,
  Uint8Array,
  Uint16Array,
  Uint32Array,
} as const;
type ViewName = keyof typeof VIEWS;

const isViewName = (name: string): name is ViewName => Object.hasOwn(VIEWS, name);

/** The bytes of one message: its JSON line, then the bytes of each typed array in it. */
export function encodeMessage(message: ParentMessage | WorkerMessage): Uint8Array {
  const frames: Uint8Array[] = [];
  const json = JSON.stringify(message, (_key, value: unknown) => {
    if (!ArrayBuffer.isView(value) || value instanceof DataView) return value;
    const type = value.constructor.name;
    if (!isViewName(type)) return value;
    frames.push(new Uint8Array(value.buffer, value.byteOffset, value.byteLength));
    return { [FRAME]: frames.length - 1, type };
  });
  const line =
    frames.length === 0 ? json : `${json.slice(0, -1)},"frames":[${frames.map((f) => f.byteLength).join(",")}]}`;
  const head = new TextEncoder().encode(`${line}\n`);
  const out = new Uint8Array(head.byteLength + frames.reduce((sum, f) => sum + f.byteLength, 0));
  out.set(head, 0);
  let at = head.byteLength;
  for (const frame of frames) {
    out.set(frame, at);
    at += frame.byteLength;
  }
  return out;
}

/** `value` with each placeholder replaced by its typed array, made from a copy of its frame. */
function revive(value: unknown, frames: readonly Uint8Array[]): unknown {
  if (Array.isArray(value)) return value.map((item) => revive(item, frames));
  if (typeof value !== "object" || value === null) return value;
  const index = Reflect.get(value, FRAME);
  const type = Reflect.get(value, "type");
  if (typeof index === "number" && typeof type === "string" && isViewName(type)) {
    const bytes = frames[index] ?? new Uint8Array();
    const copy = bytes.slice().buffer;
    const View = VIEWS[type];
    return new View(copy, 0, copy.byteLength / View.BYTES_PER_ELEMENT);
  }
  return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, revive(item, frames)]));
}

/** A message that waits for the bytes of its frames. */
interface Partial {
  readonly message: Record<string, unknown>;
  readonly lengths: readonly number[];
}

/** Reads messages from the chunks of a stream. `push` gives the messages that the chunk ends, in
 * order; a line that is not a JSON object gives `{ bad: line }`. */
export class MessageReader {
  #buffer = new Uint8Array(0);
  #waiting: Partial | null = null;

  push(chunk: Uint8Array): unknown[] {
    const joined = new Uint8Array(this.#buffer.byteLength + chunk.byteLength);
    joined.set(this.#buffer, 0);
    joined.set(chunk, this.#buffer.byteLength);
    this.#buffer = joined;
    const out: unknown[] = [];
    for (;;) {
      if (this.#waiting !== null) {
        const { message, lengths } = this.#waiting;
        const need = lengths.reduce((sum, n) => sum + n, 0);
        if (this.#buffer.byteLength < need) return out;
        const frames: Uint8Array[] = [];
        let at = 0;
        for (const length of lengths) {
          frames.push(this.#buffer.subarray(at, at + length));
          at += length;
        }
        const { frames: _lengths, ...rest } = message;
        out.push(revive(rest, frames));
        this.#buffer = this.#buffer.slice(need);
        this.#waiting = null;
        continue;
      }
      const end = this.#buffer.indexOf(10);
      if (end < 0) return out;
      const line = new TextDecoder().decode(this.#buffer.subarray(0, end));
      this.#buffer = this.#buffer.slice(end + 1);
      if (line === "") continue;
      const parsed = jsonLine(line);
      if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
        out.push({ bad: line });
        continue;
      }
      const record = Object.fromEntries(Object.entries(parsed));
      const lengths = record["frames"];
      if (Array.isArray(lengths) && lengths.every((n) => typeof n === "number")) {
        this.#waiting = { message: record, lengths };
        continue;
      }
      out.push(record);
    }
  }
}

/** The value of one JSON line, or undefined when the text is not JSON. */
function jsonLine(line: string): unknown {
  try {
    return JSON.parse(line);
  } catch {
    return undefined;
  }
}
