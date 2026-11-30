// Engine errors as thrown JS errors: a WIT `result` error becomes an EngineError with the
// diagnostic's code, message and hint; `E-JS-CALLBACK` rethrows the JS callback's own error.
import type { Diagnostic } from "./generated/interfaces/lonim-engine-types.js";
import { _util } from "./generated/lonim.js";
import { takePending } from "./host.ts";

/** An engine rule or argument error: `diagnostic` keeps its own place, if any. */
export class EngineError extends Error {
  readonly code: string;
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "EngineError";
    this.code = diagnostic.code;
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "code" in v && "message" in v && "severity" in v;
}

/** Runs an engine call; its result error is thrown as an EngineError (or the callback's error). */
export function call<T>(f: () => T): T {
  try {
    return f();
  } catch (e) {
    if (_util.isComponentError(e) && isDiagnostic(e.payload)) {
      const d = e.payload;
      if (d.code === "E-JS-CALLBACK") throw takePending();
      throw new EngineError(d);
    }
    throw e;
  }
}
