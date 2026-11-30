// lonim errors as thrown JS errors: a WIT `result` error, an engine argument error and a
// chapter error are a LonimError with the diagnostic's code, message and hint;
// `E-JS-CALLBACK` rethrows the JS callback's own error.
import type { Diagnostic } from "./generated/interfaces/lonim-engine-types.js";
import { _util } from "./generated/lonim.js";
import { takePending } from "./host.ts";

/** A lonim error: `diagnostic` keeps its own place, if any. */
export class LonimError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "LonimError";
    this.code = diagnostic.code;
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

/** Throws a LonimError with `code`, `message` and an optional hint. */
export function fault(code: string, message: string, hint?: string): never {
  throw new LonimError({
    severity: "error",
    code,
    message,
    stack: [],
    related: [],
    ...(hint === undefined ? {} : { hint }),
  });
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "code" in v && "message" in v && "severity" in v;
}

/** Runs an engine call; its result error is thrown as a LonimError (or the callback's error). */
export function call<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (_util.isComponentError(e) && isDiagnostic(e.payload)) {
      const d = e.payload;
      if (d.code === "E-JS-CALLBACK") throw takePending();
      throw new LonimError(d);
    }
    throw e;
  }
}
