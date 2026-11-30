// Engine errors as thrown JS errors: a WIT `result` error becomes an EngineError with the
// diagnostic's message and hint; when a JS callback threw during the call, its own error is
// rethrown instead.
import type { Diagnostic } from "./generated/interfaces/lonim-engine-types.js";
import { _util } from "./generated/lonim.js";
import { hasPending, takePending } from "./host.ts";

/** An engine rule or argument error: `diagnostic` keeps its own place, if any. */
export class EngineError extends Error {
  readonly hint: string | undefined;
  readonly diagnostic: Diagnostic;

  constructor(diagnostic: Diagnostic) {
    super(diagnostic.message);
    this.name = "EngineError";
    this.hint = diagnostic.hint;
    this.diagnostic = diagnostic;
  }
}

function isDiagnostic(v: unknown): v is Diagnostic {
  return typeof v === "object" && v !== null && "message" in v && "severity" in v;
}

/** Runs an engine call; its result error is thrown as an EngineError (or the callback's error). */
export function call<T>(f: () => T): T {
  try {
    return f();
    // oxlint-disable-next-line lonim/no-catch -- the engine host: a WIT result error becomes an EngineError, or the callback's own error
  } catch (e) {
    if (_util.isComponentError(e) && isDiagnostic(e.payload)) {
      if (hasPending()) throw takePending();
      throw new EngineError(e.payload);
    }
    throw e;
  }
}
