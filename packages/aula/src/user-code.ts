// The two places where aula runs code that is not aula's: chapter, kit, project and theme
// modules. That code can throw anything (a TypeError, the AulaError of a wrong engine argument,
// the error of a WIT `result`); here the throw becomes a `Left`, and `diagnosticOf` (run.ts)
// turns the `Left` into a diagnostic at its line.
import type { Either } from "./errors.ts";

/** Runs `f`, chapter or kit code: its value, or what it threw. A `TexNotLoadedError` is not
 * caught: async callers await `loadTex` and run again (as for missing clip bytes in the web app). */
export function runUserCode<T>(f: () => T): Either<unknown, T> {
  try {
    const value = f();
    return { _tag: "Right", right: value };
  } catch (e) {
    if (e instanceof Error && e.name === "TexNotLoadedError") throw e;
    return { _tag: "Left", left: e };
  }
}

/** Imports a user module with `load` (an `import()`): the module, or what the import threw. */
export async function importUserModule<T>(load: () => Promise<T>): Promise<Either<unknown, T>> {
  try {
    const module = await load();
    return { _tag: "Right", right: module };
  } catch (e) {
    return { _tag: "Left", left: e };
  }
}
