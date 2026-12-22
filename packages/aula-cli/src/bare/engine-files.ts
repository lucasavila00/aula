// The files of a host as the `files` import of the engine: the small files that the engine reads and
// writes itself.
import type { EngineFiles } from "aula-engine";

import type { HostFs } from "./host.ts";

/** Throws the error of a WIT `result`: jco catches an `Error` with its `payload` as the error text. */
function err(error: unknown): never {
  const reason = error instanceof Error ? error.message : String(error);
  throw Object.assign(new Error(reason, { cause: error }), { payload: reason });
}

/** `call`, whose error is the error of the WIT `result`. */
const answered =
  <A extends unknown[], R>(call: (...args: A) => R): ((...args: A) => R) =>
  (...args) => {
    try {
      return call(...args);
    } catch (error) {
      return err(error);
    }
  };

/** The `files` import on `fs`. `name` gives a new name for a temporary file. */
export const engineFiles = (fs: HostFs, name: () => string): EngineFiles => ({
  read: answered((path) => (fs.stat(path) == null ? null : fs.readFile(path))),
  list: answered((folder) => (fs.stat(folder) == null ? null : fs.readdir(folder).map((entry) => entry.name))),
  // The file is whole at its place, or not there: another process can read it at any time.
  writeAtomic: answered((path, bytes) => {
    const at = path.lastIndexOf("/");
    const folder = path.slice(0, Math.max(at, 1));
    const made = `${folder}/.${path.slice(at + 1)}.${name()}`;
    fs.mkdir(folder);
    fs.writeFile(made, bytes);
    fs.rename(made, path);
  }),
});
