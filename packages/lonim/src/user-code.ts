// The two places where lonim runs code that is not lonim's: chapter, kit, project and theme
// modules. That code can throw anything (a TypeError, the LonimError of a wrong engine argument,
// the error of a WIT `result`); here the throw becomes a `Left`, and `diagnosticOf` (run.ts)
// turns the `Left` into a diagnostic at its line.
import type { Either } from "./errors.ts";

/** Runs `f`, chapter or kit code: its value, or what it threw. */
export function runUserCode<T>(f: () => T): Either<unknown, T> {
  try {
    const value = f();
    return { _tag: "Right", right: value };
    // oxlint-disable-next-line lonim/no-catch -- the user-code boundary: a chapter or kit throw becomes a Left
  } catch (e) {
    return { _tag: "Left", left: e };
  }
}

/** Imports a user module with `load` (an `import()`): the module, or what the import threw. */
export async function importUserModule<T>(load: () => Promise<T>): Promise<Either<unknown, T>> {
  try {
    const module = await load();
    return { _tag: "Right", right: module };
    // oxlint-disable-next-line lonim/no-catch -- the user-code boundary: an import or module error becomes a Left
  } catch (e) {
    return { _tag: "Left", left: e };
  }
}
