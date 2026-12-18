// A file system in memory, for isomorphic-git in the Worker: publish fetches into it and pushes
// from it. It has the calls of isomorphic-git's "promises" file system, with the error codes
// (ENOENT, EEXIST…) that isomorphic-git reads.

import type { PromiseFsClient } from "isomorphic-git";

/** A folder (its names) or a file (its bytes). */
type Entry = { readonly names: Set<string> } | { readonly bytes: Uint8Array };

const failure = (code: string, path: string): Error => Object.assign(new Error(`${code}: ${path}`), { code });

function normalize(path: string): string {
  const parts: string[] = [];
  for (const part of path.split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") parts.pop();
    else parts.push(part);
  }
  return `/${parts.join("/")}`;
}

const parentOf = (path: string): string => path.slice(0, path.lastIndexOf("/")) || "/";
const nameOf = (path: string): string => path.slice(path.lastIndexOf("/") + 1);

/** What stat gives: isomorphic-git reads these fields. */
function stats(entry: Entry) {
  const file = "bytes" in entry;
  return {
    size: file ? entry.bytes.length : 0,
    mode: file ? 0o100644 : 0o40000,
    mtimeMs: 0,
    ctimeMs: 0,
    uid: 0,
    gid: 0,
    ino: 0,
    dev: 0,
    isFile: () => file,
    isDirectory: () => !file,
    isSymbolicLink: () => false,
  };
}

/** A new, empty file system. */
export function memoryFs(): PromiseFsClient {
  const entries = new Map<string, Entry>([["/", { names: new Set() }]]);
  const entry = (path: string): Entry => {
    const found = entries.get(normalize(path));
    if (found == null) throw failure("ENOENT", path);
    return found;
  };
  const folder = (path: string): Set<string> => {
    const found = entry(path);
    if (!("names" in found)) throw failure("ENOTDIR", path);
    return found.names;
  };
  const file = (path: string): Uint8Array => {
    const found = entry(path);
    if (!("bytes" in found)) throw failure("EISDIR", path);
    return found.bytes;
  };
  return {
    promises: {
      async mkdir(path: string) {
        const target = normalize(path);
        if (entries.has(target)) throw failure("EEXIST", path);
        folder(parentOf(target)).add(nameOf(target));
        entries.set(target, { names: new Set() });
      },
      async rmdir(path: string) {
        const target = normalize(path);
        if (folder(target).size > 0) throw failure("ENOTEMPTY", path);
        entries.delete(target);
        folder(parentOf(target)).delete(nameOf(target));
      },
      async readdir(path: string) {
        return [...folder(path)].toSorted();
      },
      async writeFile(path: string, data: string | Uint8Array) {
        const target = normalize(path);
        const names = folder(parentOf(target));
        const old = entries.get(target);
        if (old != null && "names" in old) throw failure("EISDIR", path);
        entries.set(target, { bytes: typeof data === "string" ? new TextEncoder().encode(data) : data });
        names.add(nameOf(target));
      },
      async readFile(path: string, options?: string | { encoding?: string | null | undefined } | null | undefined) {
        const bytes = file(path);
        const encoding = typeof options === "string" ? options : options?.encoding;
        return encoding == null ? bytes : new TextDecoder().decode(bytes);
      },
      async unlink(path: string) {
        const target = normalize(path);
        file(target);
        entries.delete(target);
        folder(parentOf(target)).delete(nameOf(target));
      },
      async stat(path: string) {
        return stats(entry(path));
      },
      async lstat(path: string) {
        return stats(entry(path));
      },
      async readlink(path: string) {
        throw failure("ENOENT", path);
      },
      async symlink(_target: string, path: string) {
        throw failure("EPERM", path);
      },
      async chmod() {
        // The files have no mode to change.
      },
    },
  };
}
