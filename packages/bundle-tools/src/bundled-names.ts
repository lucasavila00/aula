// The names of the files that the Vite builds of the web apps write (ADR 44): each has a hash of its content. The code of a
// file names other files, so a file gets its name after each file that it names has one. The builds call it (`nameFiles` of
// web.ts), and the tests check a finished site with it.
import { createHash } from "node:crypto";

/** The length of the hash in the name of a file: the bundler writes a hash of the same length, so a new name moves no
 * column of a source map. */
const HASH = 8;

/** The hash in the names of the files of a circle, while their text is hashed. */
const CIRCLE = "0".repeat(HASH);

/** A file that a bundler wrote. */
export interface BundledFile {
  /** Its path from the folder of the bundle: `<name>-<hash>.<ext>`, with a hash of the bundler. */
  readonly path: string;
  /** Its text, which can name other files, or the bytes of a file that names no file. */
  readonly content: string | Buffer;
}

/** A file of a bundler with its last name. */
interface NamedFile {
  /** Its path from the folder of the bundle. */
  readonly path: string;
  /** Its text with the last names of the files that it names. None: a file with no text. */
  readonly text: string | null | undefined;
}

/** A place in a text that has the hash of a file: where the hash starts, and the index of the file. */
interface Place {
  readonly start: number;
  readonly file: number;
}

/** The content of the file `path` with the bytes `bytes`: only code, a stylesheet and JSON name other files. */
export const contentOf = (path: string, bytes: Buffer): string | Buffer =>
  /\.(js|css|json)$/.test(path) ? bytes.toString("utf8") : bytes;

const sha256 = (content: string | Buffer): string => createHash("sha256").update(content).digest("hex");

/** Where the hash of the path `path` starts. */
function hashAt(path: string): number {
  const at = path.lastIndexOf(".") - HASH;
  if (at < 1 || path[at - 1] !== "-") throw new Error(`the file ${path} of the bundle has no hash in its name`);
  return at;
}

/** Each place in `text` that names a file of `paths`, in order. `byHash` has the files of each hash of the bundler: files
 * with the same content can have the same hash and other names. */
function placesIn(text: string, paths: readonly string[], byHash: ReadonlyMap<string, readonly number[]>): Place[] {
  const places: Place[] = [];
  for (let end = text.indexOf("."); end >= 0; end = text.indexOf(".", end + 1)) {
    const start = end - HASH;
    const named = start < 1 || text[start - 1] !== "-" ? null : byHash.get(text.slice(start, end));
    const file = named?.find((one) => {
      const path = paths[one] ?? "";
      const at = hashAt(path);
      const name = path.slice(path.lastIndexOf("/", at) + 1, at);
      // The bundler can write a letter of the name as an escape.
      return (named.length === 1 || text.endsWith(name, start)) && text.startsWith(path.slice(at + HASH), end);
    });
    if (file != null) places.push({ start, file });
  }
  return places;
}

/** `text` with the hash of each file that has one in `hashes` in place of the hash of the bundler. */
function renamed(text: string, places: readonly Place[], hashes: readonly (string | null | undefined)[]): string {
  let out = "";
  let from = 0;
  for (const { start, file } of places) {
    const hash = hashes[file];
    if (hash == null) continue;
    out += text.slice(from, start) + hash.slice(0, HASH);
    from = start + HASH;
  }
  return out + text.slice(from);
}

/** `file` and each file with no hash that it names, directly or through another one, in order. */
function waitingFor(
  file: number,
  places: readonly (readonly Place[])[],
  hashes: readonly (string | null | undefined)[],
): number[] {
  const found = new Set([file]);
  // The loop also visits each file that it adds.
  for (const one of found) for (const next of places[one] ?? []) if (hashes[next.file] == null) found.add(next.file);
  return [...found].toSorted((a, b) => a - b);
}

/** `files` with the hash of their content in place of the hash of the bundler, in the same order: the first 8 hex digits of
 * the SHA-256 of the file with the last names in its text.
 *
 * Files that name each other in a circle (a chapter imports the module of its video, which loads the chapter), and a file
 * that names itself, cannot have the hash of a text that has that hash. The hash of such a file is of its text and of the
 * texts of the circle, with `CIRCLE` as each hash of the circle: new content in one of them still gives each of them a new
 * name. The names come from the content only, so files with their last names keep them. */
export function namedFiles(files: readonly BundledFile[]): NamedFile[] {
  const paths = files.map(({ path }) => path);
  const byHash = new Map<string, number[]>();
  for (const [index, path] of paths.entries()) {
    const at = hashAt(path);
    const hash = path.slice(at, at + HASH);
    byHash.set(hash, [...(byHash.get(hash) ?? []), index]);
  }
  const hashes = files.map(({ content }) => (typeof content === "string" ? null : sha256(content)));
  const texts = files.map(({ content }) => (typeof content === "string" ? content : ""));
  const places = texts.map((text) => placesIn(text, paths, byHash));
  const last = (file: number): string => renamed(texts[file] ?? "", places[file] ?? [], hashes);
  for (;;) {
    // The files that wait for the fewest files are next: one file that names none without a hash, or a circle, whose files
    // all wait for the same files.
    let next: number[] | null | undefined;
    for (const file of files.keys()) {
      if (hashes[file] != null) continue;
      const waiting = waitingFor(file, places, hashes);
      if (next == null || waiting.length < next.length) next = waiting;
    }
    const first = next?.[0];
    if (next == null || first == null) break;
    const circle = new Set(next);
    if (!(places[first] ?? []).some(({ file }) => circle.has(file))) {
      hashes[first] = sha256(last(first));
      continue;
    }
    for (const file of next) hashes[file] = CIRCLE;
    const own = next.map(last);
    const all = own.toSorted().join("");
    for (const [index, file] of next.entries()) hashes[file] = sha256(`${own[index] ?? ""}${all}`);
  }
  return files.map(({ path, content }, file) => {
    const at = hashAt(path);
    return {
      path: `${path.slice(0, at)}${(hashes[file] ?? "").slice(0, HASH)}${path.slice(at + HASH)}`,
      text: typeof content === "string" ? last(file) : null,
    };
  });
}
