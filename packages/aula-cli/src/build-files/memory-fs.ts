// A file system in memory (`FsCapability`), for the build with no Node: the files that the host gives,
// and the files that the run writes. It has the calls of Node's `fs` that aula makes on a repository,
// with Node's results and error codes. It has no links and no times.

import path from "node:path";
import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { FsCapability } from "aula-voice/node";

type Fs = Capabilities<FsCapability>["fs"];

/** An error of the file system, with the `code` that Node gives it. */
const failure = (code: string, reason: string, call: string, at: string): Error =>
  Object.assign(new Error(`${code}: ${reason}, ${call} '${at}'`), { code });

/** The absolute path of `file`: a path, or a `file:` URL. */
const pathOf = (file: string | URL): string =>
  typeof file === "string" ? path.resolve("/", file) : fileURLToPath(file);

/** What a `stat` gives of a file of `size` bytes, or of a folder (no size). */
const statOf = (size: number | null | undefined) => ({
  size: size ?? 0,
  isFile: () => size != null,
  isDirectory: () => size == null,
  isSymbolicLink: () => false,
});

function symlink(_target: string, at: string): never {
  throw failure("ENOTSUP", "the build has no links", "symlink", at);
}

/** The call as a promise: its error rejects. */
function later<A extends unknown[], R>(call: (...args: A) => R): (...args: A) => Promise<R> {
  return async (...args) => call(...args);
}

/** A file system in memory. */
export interface MemoryFs {
  readonly fs: Fs;
  /** The bytes of each file under `folder`, by its path from it. */
  readonly filesIn: (folder: string) => Map<string, Uint8Array>;
}

/** The file system with `given`: the bytes of each file, by its absolute path. It keeps the bytes and
 * copies none. */
export function memoryFs(given: ReadonlyMap<string, Uint8Array>): MemoryFs {
  const files = new Map<string, Uint8Array>();
  /** The names in each folder. */
  const folders = new Map<string, Set<string>>([["/", new Set()]]);
  let made = 0;

  const makeFolder = (at: string): Set<string> => {
    const known = folders.get(at);
    if (known != null) return known;
    if (files.has(at)) throw failure("EEXIST", "file already exists", "mkdir", at);
    makeFolder(path.dirname(at)).add(path.basename(at));
    const names = new Set<string>();
    folders.set(at, names);
    return names;
  };
  const write = (at: string, bytes: Uint8Array): void => {
    const folder = folders.get(path.dirname(at));
    if (folder == null) throw failure("ENOENT", "no such file or directory", "open", at);
    if (folders.has(at)) throw failure("EISDIR", "illegal operation on a directory", "open", at);
    folder.add(path.basename(at));
    files.set(at, bytes);
  };
  const remove = (at: string): void => {
    for (const name of folders.get(at) ?? []) remove(path.join(at, name));
    folders.delete(at);
    files.delete(at);
    folders.get(path.dirname(at))?.delete(path.basename(at));
  };
  for (const [file, bytes] of given) {
    const at = pathOf(file);
    makeFolder(path.dirname(at));
    write(at, bytes);
  }

  const existsSync = (file: string | URL): boolean => files.has(pathOf(file)) || folders.has(pathOf(file));
  const statSync = (
    file: string | URL,
    options?: { throwIfNoEntry?: boolean | null | undefined } | null | undefined,
  ) => {
    const at = pathOf(file);
    if (existsSync(at)) return statOf(files.get(at)?.byteLength);
    if (options?.throwIfNoEntry === false) return undefined;
    throw failure("ENOENT", "no such file or directory", "stat", at);
  };
  const readFileSync = (file: string | URL, encoding?: "utf8" | null | undefined): Uint8Array | string => {
    const at = pathOf(file);
    const bytes = files.get(at);
    if (bytes == null) {
      if (folders.has(at)) throw failure("EISDIR", "illegal operation on a directory", "read", at);
      throw failure("ENOENT", "no such file or directory", "open", at);
    }
    // Node keeps a byte order mark.
    return encoding == null ? bytes : new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  };
  const writeFileSync = (file: string | URL, data: Uint8Array | string): void =>
    write(pathOf(file), typeof data === "string" ? new TextEncoder().encode(data) : data);
  const mkdirSync = (folder: string | URL): void => void makeFolder(pathOf(folder));
  const mkdtempSync = (prefix: string): string => {
    made += 1;
    const at = `${pathOf(prefix)}${String(made).padStart(6, "0")}`;
    makeFolder(at);
    return at;
  };
  const readdirSync = (
    folder: string | URL,
    options?: { withFileTypes?: boolean | null | undefined } | null | undefined,
  ) => {
    const at = pathOf(folder);
    const names = folders.get(at);
    if (names == null) throw failure("ENOENT", "no such file or directory", "scandir", at);
    const sorted = [...names].toSorted();
    if (options?.withFileTypes !== true) return sorted;
    return sorted.map((name) => ({ name, parentPath: at, ...statOf(files.get(path.join(at, name))?.byteLength) }));
  };
  const rmSync = (
    file: string | URL,
    options?: { force?: boolean | null | undefined; recursive?: boolean | null | undefined } | null | undefined,
  ): void => {
    const at = pathOf(file);
    if (!existsSync(at) && options?.force !== true) throw failure("ENOENT", "no such file or directory", "rm", at);
    if (folders.has(at) && options?.recursive !== true) throw failure("ERR_FS_EISDIR", "is a directory", "rm", at);
    remove(at);
  };
  /** Moves a file. aula renames only files (`writeAtomic`). */
  const renameSync = (from: string | URL, to: string | URL): void => {
    const bytes = files.get(pathOf(from));
    if (bytes == null) throw failure("ENOENT", "no such file or directory", "rename", pathOf(from));
    write(pathOf(to), bytes);
    remove(pathOf(from));
  };
  const realpathSync = (file: string | URL): string => {
    statSync(file);
    return pathOf(file);
  };
  const calls = {
    existsSync,
    lstatSync: statSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
    lstat: later(statSync),
    mkdir: later(mkdirSync),
    mkdtemp: later(mkdtempSync),
    readdir: later(readdirSync),
    readFile: later(readFileSync),
    realpath: later(realpathSync),
    rename: later(renameSync),
    rm: later(rmSync),
    stat: later(statSync),
    symlink: later(symlink),
    writeFile: later(writeFileSync),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the calls that aula makes, not each overload of Node's types
  const fs = calls as unknown as Fs;
  return {
    fs,
    filesIn: (folder) =>
      new Map(
        [...files]
          .filter(([at]) => at.startsWith(`${folder}/`))
          .map(([at, bytes]) => [at.slice(folder.length + 1), bytes]),
      ),
  };
}
