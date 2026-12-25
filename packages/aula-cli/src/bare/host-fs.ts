// The files of a host (`HostFs`) as the file system of the commands (`FsCapability`): the calls of
// Node's `fs` that aula makes.

import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { FsCapability } from "aula-voice/program";

import type { HostFs } from "./host.ts";

type Fs = Capabilities<FsCapability>["fs"];
type At = string | URL;

/** The path of `file`: a path, or a `file:` URL. */
const pathOf = (file: At): string => (typeof file === "string" ? file : fileURLToPath(file));

/** What Node says of an entry of the kind `kind`. */
const statOf = (kind: string, size: number) => ({
  size,
  isFile: () => kind === "file",
  isDirectory: () => kind === "folder",
  isSymbolicLink: () => kind === "link",
});

/** The call as a promise: its error rejects. */
function later<A extends unknown[], R>(call: (...args: A) => R): (...args: A) => Promise<R> {
  return async (...args) => call(...args);
}

/** The file system of the commands on the files of `host`. `name` gives a new name for a temporary
 * folder. */
export function hostFs(host: HostFs, name: () => string): Fs {
  // As in Node, it never throws: a file that the host does not permit is not there. The search of a package
  // looks in each folder above the repository.
  const existsSync = (file: At): boolean => {
    try {
      return host.stat(pathOf(file)) != null;
    } catch {
      return false;
    }
  };
  const statSync = (file: At, options?: { throwIfNoEntry?: boolean | null | undefined } | null | undefined) => {
    const at = pathOf(file);
    const found = host.stat(at);
    if (found != null) return statOf(found.kind, found.size);
    if (options?.throwIfNoEntry === false) return undefined;
    throw Object.assign(new Error(`ENOENT: no such file or directory, stat '${at}'`), { code: "ENOENT" });
  };
  const readFileSync = (file: At, encoding?: "utf8" | null | undefined): Uint8Array | string => {
    const bytes = host.readFile(pathOf(file));
    // Node keeps a byte order mark.
    return encoding == null ? bytes : new TextDecoder("utf-8", { ignoreBOM: true }).decode(bytes);
  };
  const writeFile = (file: At, data: Uint8Array | string): void =>
    host.writeFile(pathOf(file), typeof data === "string" ? new TextEncoder().encode(data) : data);
  const mkdir = (folder: At): void => host.mkdir(pathOf(folder));
  const mkdtemp = (prefix: string): string => {
    const folder = prefix + name();
    host.mkdtemp(folder);
    return folder;
  };
  const readdir = (folder: At, options?: { withFileTypes?: boolean | null | undefined } | null | undefined) => {
    const at = pathOf(folder);
    const entries = host.readdir(at);
    if (options?.withFileTypes !== true) return entries.map((entry) => entry.name);
    return entries.map((entry) => ({ name: entry.name, parentPath: at, ...statOf(entry.kind, 0) }));
  };
  const rm = (file: At): void => host.rm(pathOf(file));
  const rename = (from: At, to: At): void => host.rename(pathOf(from), pathOf(to));
  const realpath = (file: At): string => host.realpath(pathOf(file));

  const calls = {
    existsSync,
    readFileSync,
    realpathSync: realpath,
    statSync,
    mkdir: later(mkdir),
    mkdtemp: later(mkdtemp),
    readdir: later(readdir),
    readFile: later(readFileSync),
    realpath: later(realpath),
    rename: later(rename),
    rm: later(rm),
    stat: later(statSync),
    writeFile: later(writeFile),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the calls that aula makes, not each overload of Node's types
  return calls as unknown as Fs;
}
