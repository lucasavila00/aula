// The files of a host (`HostFs`) as the file system of the commands (`FsCapability`): the calls of
// Node's `fs` that aula makes.

import { fileURLToPath } from "node:url";

import type { Capabilities } from "@beff/diy";
import type { FsCapability } from "aula-voice/node";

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

/** The file system of the commands on the files of `host`. `random` fills an array with random bytes:
 * the names of the temporary folders. */
export function hostFs(host: HostFs, random: (bytes: Uint8Array<ArrayBuffer>) => void): Fs {
  const existsSync = (file: At): boolean => host.stat(pathOf(file)) != null;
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
  const writeFileSync = (file: At, data: Uint8Array | string): void =>
    host.writeFile(pathOf(file), typeof data === "string" ? new TextEncoder().encode(data) : data);
  const mkdirSync = (folder: At): void => host.mkdir(pathOf(folder));
  const mkdtempSync = (prefix: string): string => {
    const bytes = new Uint8Array(8);
    random(bytes);
    const folder = prefix + Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
    host.mkdir(folder);
    return folder;
  };
  const readdirSync = (folder: At, options?: { withFileTypes?: boolean | null | undefined } | null | undefined) => {
    const at = pathOf(folder);
    const entries = host.readdir(at);
    if (options?.withFileTypes !== true) return entries.map(({ name }) => name);
    return entries.map(({ name, kind }) => ({ name, parentPath: at, ...statOf(kind, 0) }));
  };
  const rmSync = (file: At): void => host.rm(pathOf(file));
  const renameSync = (from: At, to: At): void => host.rename(pathOf(from), pathOf(to));
  const realpathSync = (file: At): string => host.realpath(pathOf(file));

  const calls = {
    existsSync,
    mkdirSync,
    mkdtempSync,
    readdirSync,
    readFileSync,
    renameSync,
    rmSync,
    statSync,
    writeFileSync,
    mkdir: later(mkdirSync),
    mkdtemp: later(mkdtempSync),
    readdir: later(readdirSync),
    readFile: later(readFileSync),
    realpath: later(realpathSync),
    rename: later(renameSync),
    rm: later(rmSync),
    stat: later(statSync),
    writeFile: later(writeFileSync),
  };
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the calls that aula makes, not each overload of Node's types
  return calls as unknown as Fs;
}
