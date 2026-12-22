// Reads a tar stream (ustar, with the long names of GNU tar and of pax), one file at a time, with
// no file in memory. Each file goes to onFile(path, size, data): data gives its bytes in chunks.
// A path out of the folder, or a stream that is not a tar, is a refusal (400): the reader returns
// it as a `Left`.

import type { Either } from "aula-engine/errors";

/** A site that the app refuses: the status and the message of its answer. */
export class Refusal extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** The messages of a tar that is not one: why it is refused. */
export interface TarMessages {
  readonly notTar: (why: string) => Refusal;
  readonly outOfFolder: (name: string) => Refusal;
}

const SITE_TAR: TarMessages = {
  notTar: (why) => new Refusal(400, `the site is not a tar of the folder of aula build (${why})`),
  outOfFolder: (name) => new Refusal(400, `the site has the path ${name}, which is out of its folder`),
};

/** The bytes of a stream, with no more than limit in all. */
class Input {
  private readonly reader: ReadableStreamDefaultReader<Uint8Array>;
  private buffer = new Uint8Array(0);
  private offset = 0;
  private total = 0;
  private readonly limit: number;
  private readonly tooLarge: Refusal;
  private position = 0;
  /** Why the tar is refused, when the stream is too large or a file is cut: then the stream gives
   * no more bytes. */
  refusal: Refusal | null | undefined = null;

  constructor(body: ReadableStream<Uint8Array>, limit: number, tooLarge: Refusal) {
    this.reader = body.getReader();
    this.limit = limit;
    this.tooLarge = tooLarge;
  }

  get ready(): number {
    return this.buffer.length - this.offset;
  }

  /** The number of bytes of the archive that the reader has given out. */
  get at(): number {
    return this.position;
  }

  /** Reads until n bytes are ready; false at the end of the stream or at a refusal. */
  async fill(n: number): Promise<boolean> {
    while (this.ready < n) {
      if (this.refusal != null) return false;
      const { value, done } = await this.reader.read();
      if (done) return false;
      this.total += value.length;
      if (this.total > this.limit) {
        // The rest is read too, so that the client gets the answer (Cloudflare caps a body).
        while (!(await this.reader.read()).done);
        this.refusal = this.tooLarge;
        return false;
      }
      const rest = this.buffer.subarray(this.offset);
      this.buffer = new Uint8Array(rest.length + value.length);
      this.buffer.set(rest);
      this.buffer.set(value, rest.length);
      this.offset = 0;
    }
    return true;
  }

  /** Reads the stream to its end, and drops what it reads. */
  async drain(): Promise<void> {
    while (await this.fill(this.ready + 1)) {
      this.position += this.buffer.length - this.offset;
      this.offset = this.buffer.length;
    }
  }

  /** The next n bytes, or null at the end of the stream. */
  async take(n: number): Promise<Uint8Array | null | undefined> {
    if (!(await this.fill(n))) return null;
    const out = this.buffer.subarray(this.offset, this.offset + n);
    this.offset += n;
    this.position += n;
    return out;
  }

  /** The next 1 to n bytes, or null at the end of the stream. */
  async some(n: number): Promise<Uint8Array | null | undefined> {
    if (this.ready === 0 && !(await this.fill(1))) return null;
    const out = this.buffer.subarray(this.offset, this.offset + Math.min(n, this.ready));
    this.offset += out.length;
    this.position += out.length;
    return out;
  }
}

const decoder = new TextDecoder();

function field(bytes: Uint8Array): string {
  const end = bytes.indexOf(0);
  return decoder.decode(end < 0 ? bytes : bytes.subarray(0, end));
}

/** The octal number of a header field, or null when it is not one. */
function octal(bytes: Uint8Array): number | null | undefined {
  const digits = field(bytes).trim();
  return /^[0-7]+$/.test(digits) ? parseInt(digits, 8) : null;
}

/** The path of a pax header (records "<length> <key>=<value>\n"), or null. */
function paxPath(bytes: Uint8Array): string | null | undefined {
  for (const record of decoder.decode(bytes).split("\n")) {
    const match = /^\d+ path=(.*)$/.exec(record);
    if (match?.[1] != null) return match[1];
  }
  return null;
}

/** The path of an entry from the folder (null for the folder itself), or `Left` when it is out of
 * the folder. */
export function cleanPath(name: string, messages: TarMessages): Either<Refusal, string | null | undefined> {
  let path = name;
  while (path.startsWith("./")) path = path.slice(2);
  if (path === "" || path === ".") return { _tag: "Right", right: null };
  if (
    path.startsWith("/") ||
    path.includes("\\") ||
    path.split("/").some((part) => part === "" || part === "." || part === "..")
  ) {
    return { _tag: "Left", left: messages.outOfFolder(name) };
  }
  return { _tag: "Right", right: path };
}

/** What the reader does with one file of the tar: its path, size, offset of its bytes in the
 * archive, and its bytes in chunks. It gives a refusal, or null to read on. When the stream is
 * too large or the file is cut, data ends early: then readTar gives the refusal. */
export type OnFile = (
  path: string,
  size: number,
  offset: number,
  data: AsyncGenerator<Uint8Array>,
) => Promise<Refusal | null | undefined>;

/** Reads the tar `body` to its end, each file to `onFile`: `Left` with why it refuses the tar. */
export async function readTar(
  body: ReadableStream<Uint8Array>,
  limit: number,
  tooLarge: Refusal,
  onFile: OnFile,
  messages?: TarMessages | null | undefined,
): Promise<Either<Refusal, null>> {
  const refuse = messages ?? SITE_TAR;
  const input = new Input(body, limit, tooLarge);
  const refused = (why: Refusal): Either<Refusal, null> => ({ _tag: "Left", left: input.refusal ?? why });
  let longName: string | null | undefined = null;
  for (;;) {
    const header = await input.take(512);
    if (header == null) return refused(refuse.notTar("it has no end block"));
    if (header.every((byte) => byte === 0)) {
      // tar pads its end to a whole record. The rest is read too: a process in the Container
      // ends only when all its output is read, and the pipeline waits for its exit code.
      await input.drain();
      return input.refusal == null ? { _tag: "Right", right: null } : refused(input.refusal);
    }
    if (field(header.subarray(257, 262)) !== "ustar") return refused(refuse.notTar("a header is not ustar"));
    const size = octal(header.subarray(124, 136));
    if (size == null) return refused(refuse.notTar("a header has no size"));
    const type = String.fromCharCode(header[156] ?? 0);
    const prefix = field(header.subarray(345, 500));
    const name = longName ?? (prefix === "" ? "" : `${prefix}/`) + field(header.subarray(0, 100));
    longName = null;
    let remaining = size;
    async function* data(): AsyncGenerator<Uint8Array> {
      while (remaining > 0) {
        const chunk = await input.some(remaining);
        if (chunk == null) {
          input.refusal ??= refuse.notTar("a file is cut");
          return;
        }
        remaining -= chunk.length;
        yield chunk;
      }
    }
    if (type === "L" || type === "x") {
      if (size > 65536) return refused(refuse.notTar("a long name is too long"));
      const bytes = await input.take(size);
      if (bytes == null) return refused(refuse.notTar("a file is cut"));
      remaining = 0;
      longName = type === "L" ? field(bytes) : paxPath(bytes);
    } else if (type === "0" || type === "\0" || type === "7") {
      const path = cleanPath(name, refuse);
      if (path._tag === "Left") return path;
      if (path.right != null) {
        const refusal = await onFile(path.right, size, input.at, data());
        if (refusal != null) return refused(refusal);
      }
    }
    // The rest of the file, if onFile did not read it.
    const rest = data();
    while (!(await rest.next()).done);
    if (input.refusal != null) return refused(input.refusal);
    const padding = (512 - (size % 512)) % 512;
    if (padding > 0 && (await input.take(padding)) == null) return refused(refuse.notTar("a file is cut"));
  }
}
