// The storage of aula's own files (`assets`): the files that an aula package ships, their compiled
// wasm modules, and the pinned files of aula's asset host. Each entry gives it: Node reads the
// packages and keeps the hosted files in its asset cache, the page fetches them and keeps them in
// Cache Storage, and a worker gets them from its parent.

import type { Capability } from "@beff/diy";

import type { Either } from "./errors.ts";
import type { PinnedFile } from "./generated/interfaces/aula-engine-site.js";
import type { CoreModule } from "./load.ts";

/** The URL of a file of an aula package (a `URL` of `import.meta.url`). Only its `href` is named:
 * the published types of @beff/aula name no type of the platform. */
export interface FileUrl {
  readonly href: string;
}

/** aula's own files. `packaged(url)`: the bytes of a file that an aula package ships. `wasm(url)`:
 * its compiled module. `hosted(file)`: the bytes of a pinned file of the asset host, with its
 * SHA-256 checked. */
export interface Assets {
  packaged(url: FileUrl): Promise<Uint8Array>;
  wasm(url: FileUrl): Promise<CoreModule>;
  hosted(file: PinnedFile): Promise<Either<string, Uint8Array>>;
}
export type AssetsCapability = Capability<"assets", Assets>;

/** The synchronous file operations that the engine's `files` import uses (#1755), a subset of
 * Node's `node:fs`. They are optional here so a bag with no files (a browser, a test that reads
 * none) gives the engine no files; a Node entry gives all of them. */
export interface EngineFs {
  readFileSync?: ((path: string) => Uint8Array | string) | null | undefined;
  writeFileSync?: ((path: string, bytes: Uint8Array) => unknown) | null | undefined;
  mkdirSync?: ((path: string, options: { recursive: true }) => unknown) | null | undefined;
  mkdtempSync?: ((prefix: string) => unknown) | null | undefined;
  renameSync?: ((oldPath: string, newPath: string) => unknown) | null | undefined;
  rmSync?: ((path: string, options: { recursive: true; force: true }) => unknown) | null | undefined;
  readdirSync?: ((path: string) => unknown) | null | undefined;
  lstatSync?: ((path: string) => unknown) | null | undefined;
}
export type EngineFsCapability = Capability<"fs", EngineFs>;

/** Throws the error of a WIT `result` of the `files` import: jco catches an `Error` with its
 * `payload` as the error text (the type of an import gives the value, as its `read` does). */
function err(reason: string): never {
  throw Object.assign(new Error(reason), { payload: reason });
}

/** What the engine gets for its `files` import. */
export interface EngineFileHost {
  read(path: string): Uint8Array | null | undefined;
  writeAtomic(path: string, bytes: Uint8Array): void;
  list(folder: string): string[] | null | undefined;
  remove(path: string): void;
  kind(path: string): "file" | "folder" | "link" | "nothing";
}

/** The `files` import of the browser: every call throws an error (#1755). */
export const browserFiles: EngineFileHost = {
  read: (_path: string): Uint8Array | null | undefined => err("no files in the browser"),
  writeAtomic: (_path: string, _bytes: Uint8Array): void => err("no files in the browser"),
  list: (_folder: string): string[] | null | undefined => err("no files in the browser"),
  remove: (_path: string): void => err("no files in the browser"),
  kind: (_path: string): "file" | "folder" | "link" | "nothing" => err("no files in the browser"),
};

const errorCode = (error: unknown): unknown =>
  typeof error === "object" && error != null ? Reflect.get(error, "code") : undefined;

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const missing = (error: unknown): boolean => {
  const code = errorCode(error);
  return code === "ENOENT" || code === "ENOTDIR";
};

const dirnameOf = (path: string): string => {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  if (at < 0) return ".";
  if (at === 0) return path.slice(0, 1);
  return path.slice(0, at);
};

const basenameOf = (path: string): string => {
  const at = Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\"));
  return at < 0 ? path : path.slice(at + 1);
};

const joinPath = (folder: string, name: string): string => {
  if (folder === "" || folder === ".") return name;
  if (folder.endsWith("/") || folder.endsWith("\\")) return `${folder}${name}`;
  return `${folder}${folder.includes("\\") ? "\\" : "/"}${name}`;
};

/** The `files` import of a Node entry, made from the synchronous operations of `capabilities.fs`
 * (#1755). `writeAtomic` is `writeAtomic` of `aula-voice/node.ts`: a temporary sibling folder, then
 * a rename into place. */
export function nodeFiles(fs: EngineFs): EngineFileHost {
  return {
    read: (path) => {
      try {
        const readFile = fs.readFileSync;
        if (readFile == null) throw new Error("the file system has no readFileSync");
        const data = readFile(path);
        if (typeof data === "string") return new TextEncoder().encode(data);
        if (data instanceof Uint8Array) return data;
        throw new Error("readFileSync returned no bytes");
      } catch (error) {
        if (missing(error)) return undefined;
        return err(errorMessage(error));
      }
    },
    writeAtomic: (path, bytes) => {
      try {
        const mkdir = fs.mkdirSync;
        const mkdtemp = fs.mkdtempSync;
        const writeFile = fs.writeFileSync;
        const rename = fs.renameSync;
        const rm = fs.rmSync;
        if (mkdir == null || mkdtemp == null || writeFile == null || rename == null || rm == null)
          throw new Error("the file system has no synchronous write operations");
        const folder = dirnameOf(path);
        const base = basenameOf(path);
        mkdir(folder, { recursive: true });
        const made = mkdtemp(joinPath(folder, `.${base}.`));
        if (typeof made !== "string") throw new Error("mkdtempSync returned no folder");
        try {
          const staged = joinPath(made, base);
          writeFile(staged, bytes);
          rename(staged, path);
        } finally {
          rm(made, { recursive: true, force: true });
        }
      } catch (error) {
        err(errorMessage(error));
      }
    },
    list: (folder) => {
      try {
        const readdir = fs.readdirSync;
        if (readdir == null) throw new Error("the file system has no readdirSync");
        const names = readdir(folder);
        if (!Array.isArray(names)) throw new Error("readdirSync returned no names");
        const out: string[] = [];
        for (const name of names) {
          if (typeof name !== "string") throw new Error("readdirSync returned a name that is not a string");
          out.push(name);
        }
        return out;
      } catch (error) {
        if (missing(error)) return undefined;
        return err(errorMessage(error));
      }
    },
    remove: (path) => {
      try {
        const rm = fs.rmSync;
        if (rm == null) throw new Error("the file system has no rmSync");
        rm(path, { recursive: true, force: true });
      } catch (error) {
        err(errorMessage(error));
      }
    },
    kind: (path) => {
      try {
        const lstat = fs.lstatSync;
        if (lstat == null) throw new Error("the file system has no lstatSync");
        const stat = lstat(path);
        if (typeof stat !== "object" || stat == null) throw new Error("lstatSync returned no stats");
        const link = Reflect.get(stat, "isSymbolicLink");
        const directory = Reflect.get(stat, "isDirectory");
        const file = Reflect.get(stat, "isFile");
        if (typeof link !== "function" || typeof directory !== "function" || typeof file !== "function")
          throw new Error("lstatSync returned no stats");
        if (Reflect.apply(link, stat, [])) return "link";
        if (Reflect.apply(directory, stat, [])) return "folder";
        if (Reflect.apply(file, stat, [])) return "file";
        return "nothing";
      } catch (error) {
        if (missing(error)) return "nothing";
        return err(errorMessage(error));
      }
    },
  };
}
