// What a host gives to the imports of the engine: `files`, the small files that the engine reads and writes itself, and
// `g2p`, the neural G2P in native code.
import type { EngineFiles, NativeG2p } from "aula-engine";

import type { Host, HostFs } from "./host.ts";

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

/** The `files` import on `fs`. */
export const engineFiles = (fs: HostFs): EngineFiles => ({
  read: answered((path) => (fs.stat(path) == null ? null : fs.readFile(path))),
  writeAtomic: answered((path, bytes) => fs.keep(path, bytes)),
});

/** The `g2p` import on the native G2P of `voice`. */
export const engineG2p = (voice: Host["voice"]): Pick<NativeG2p, "read"> => ({ read: answered(voice.readG2p) });
