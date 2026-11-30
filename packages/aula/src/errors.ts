// aula errors as thrown JS errors: a WIT `result` error, an engine argument error and a
// chapter error are a AulaError with the diagnostic's message and hint; when a JS callback
// threw during the call, its own error is rethrown instead.
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";
import { _util } from "./generated/aula.js";
import { hasPending, takePending } from "./host.ts";

/** A aula error: `diagnostic` keeps its own place, if any. */
export class AulaError extends Error {
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "AulaError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

/** A AulaError with `message` and an optional hint: the fix. */
export function aulaError(message: string, hint?: string): AulaError {
  return new AulaError({
    severity: "error",
    message,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

/** Throws a AulaError with `message` and an optional hint: the fix. */
export function fault(message: string, hint?: string): never {
  throw aulaError(message, hint);
}

/** The JSON value of `text`, the content of `file`. Text that is not JSON throws a AulaError
 * that names the file, with `fix`. */
export function parseJson(text: string, file: string, fix: string): unknown {
  try {
    return JSON.parse(text);
    // oxlint-disable-next-line aula/no-catch -- JSON.parse throws a SyntaxError with no file name; this error names the file
  } catch (e) {
    return fault(`${file}: ${e instanceof Error ? e.message : String(e)}`, fix);
  }
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "message" in v && "severity" in v;
}

/** Runs an engine call; its result error is thrown as a AulaError (or the callback's error). */
export function call<T>(f: () => T): T {
  try {
    return f();
    // oxlint-disable-next-line aula/no-catch -- the engine host: a WIT result error becomes a AulaError, or the callback's own error
  } catch (e) {
    if (_util.isComponentError(e) && isDiagnostic(e.payload)) {
      if (hasPending()) throw takePending();
      throw new AulaError(e.payload);
    }
    throw e;
  }
}
