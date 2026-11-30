// lonim errors as thrown JS errors: a WIT `result` error, an engine argument error and a
// chapter error are a LonimError with the diagnostic's message and hint; when a JS callback
// threw during the call, its own error is rethrown instead.
import type { Diagnostic } from "./generated/interfaces/lonim-engine-types.js";
import { _util } from "./generated/lonim.js";
import { hasPending, takePending } from "./host.ts";

/** A lonim error: `diagnostic` keeps its own place, if any. */
export class LonimError extends Error {
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "LonimError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

/** A LonimError with `message` and an optional hint: the fix. */
export function lonimError(message: string, hint?: string): LonimError {
  return new LonimError({
    severity: "error",
    message,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

/** Throws a LonimError with `message` and an optional hint: the fix. */
export function fault(message: string, hint?: string): never {
  throw lonimError(message, hint);
}

/** The JSON value of `text`, the content of `file`. Text that is not JSON throws a LonimError
 * that names the file, with `fix`. */
export function parseJson(text: string, file: string, fix: string): unknown {
  try {
    return JSON.parse(text);
    // oxlint-disable-next-line lonim/no-catch -- JSON.parse throws a SyntaxError with no file name; this error names the file
  } catch (e) {
    return fault(`${file}: ${e instanceof Error ? e.message : String(e)}`, fix);
  }
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "message" in v && "severity" in v;
}

/** Runs an engine call; its result error is thrown as a LonimError (or the callback's error). */
export function call<T>(f: () => T): T {
  try {
    return f();
    // oxlint-disable-next-line lonim/no-catch -- the engine host: a WIT result error becomes a LonimError, or the callback's own error
  } catch (e) {
    if (_util.isComponentError(e) && isDiagnostic(e.payload)) {
      if (hasPending()) throw takePending();
      throw new LonimError(e.payload);
    }
    throw e;
  }
}
