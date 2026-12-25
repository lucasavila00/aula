// The errors of the engine's calls. jco throws the `diagnostic` error of a WIT `result` as that
// plain object. Each call of the engine is wrapped here, in
// one place, so that it throws that diagnostic as an AulaError with its text: a new call of the
// WIT gets it too. The same place finds the trap that stops the engine.
import { AulaError, Problems } from "./errors.ts";
import { keepCall, takePanic } from "./host.ts";
import type { Diagnostic } from "./generated/interfaces/aula-engine-types.js";

function isDiagnostic(value: unknown): value is Diagnostic {
  return typeof value === "object" && value != null && "message" in value && "severity" in value;
}

/** True for a WIT `result` error that is a list of diagnostics. */
function isDiagnosticList(value: unknown): value is Diagnostic[] {
  return Array.isArray(value) && value.every((item) => isDiagnostic(item));
}

/** True for the class of a resource: jco makes its class and its prototype with no prototype. */
function isResource(value: Function): value is Function & { prototype: object } {
  return Object.getPrototypeOf(value) == null;
}

/** The error class of a trap: the lib of this package has no WebAssembly types. */
declare const WebAssembly: {
  RuntimeError: new (message: string, options?: { cause: unknown } | null | undefined) => Error;
};

const BUG = "an engine bug, not a chapter error: report it with the chapter line";

/** An error diagnostic with no place. */
const diagnostic = (code: string, message: string, hint: string): Diagnostic => ({
  severity: "error",
  code,
  message,
  hint,
  stack: [],
  related: [],
});

/** The diagnostic of the error `first`, which stopped an engine that holds `bytes` of memory. */
function stopDiagnostic(first: Error, bytes: number): Diagnostic {
  const panic = takePanic();
  const range = first instanceof RangeError ? first : first.cause;
  if (range instanceof RangeError) {
    // The same error as a function of the chapter that calls itself with no call of the engine.
    return range.message.includes("call stack")
      ? diagnostic("range-error", range.message, "too much recursion or a loop that never ends")
      : diagnostic(
          "limit-memory",
          `the engine cannot hold more objects: ${range.message}`,
          "make fewer objects: read a list of objects one time before a loop, and use an object again in place of a new one for each frame",
        );
  }
  if (panic != null) return diagnostic("engine-stopped", `the engine stopped: ${panic.replace("\n", " ")}`, BUG);
  // Rust stops with no panic when it gets no memory.
  if (first.message.includes("unreachable")) {
    return diagnostic(
      "limit-memory",
      `the engine needs more memory than it can have: it holds ${String(Math.round(bytes / 2 ** 20))} MB, and the limit is 4096 MB`,
      "make fewer objects in this chapter, or objects with fewer points, or divide the chapter into two chapters",
    );
  }
  return diagnostic("engine-stopped", `the engine stopped: ${first.message}`, BUG);
}

/** The end of an instance of the engine. After a trap, or a full call stack in the engine, its memory is not in
 * order and no call can enter it: `error` is what stopped it, and each later call throws the same error. */
export class EngineStop {
  #first: Error | null | undefined;
  #error: AulaError | null | undefined;
  readonly #bytes: () => number;
  readonly #end: () => void;

  /** `bytes` gives the memory that the instance holds, and `end` ends it: it then frees no handle. */
  constructor(bytes: () => number, end: () => void) {
    this.#bytes = bytes;
    this.#end = end;
  }

  /** What stopped the engine, when something did. */
  get error(): AulaError | null | undefined {
    if (this.#first == null) return undefined;
    // Made at the first read: when the call stack was full, there was no room for it before. Its stack has the
    // line of the call.
    this.#error ??= new AulaError(stopDiagnostic(this.#first, this.#bytes()));
    return this.#error;
  }

  /** Gives the error its diagnostic at the line of the chapter, which the run of the chapter knows: the error from
   * now on. */
  at(placed: Diagnostic): AulaError {
    this.#error = new AulaError(placed);
    return this.#error;
  }

  /** Takes `thrown`, an error of a call of the engine: true when it stopped the engine. */
  take(thrown: unknown): boolean {
    if (!(thrown instanceof WebAssembly.RuntimeError || thrown instanceof RangeError)) return false;
    if (this.#first == null) {
      this.#first = thrown;
      this.#end();
    }
    return true;
  }
}

/** The interfaces of the engine with each call wrapped: the wrapped call throws a thrown
 * diagnostic as an AulaError, and adds it to `thrown`; a thrown list of diagnostics goes up as
 * Problems. A trap goes to `stop`, and that call and each later one throw its error. A function of an
 * interface is wrapped in a new object; the methods and the static functions of a resource are wrapped
 * in its class, which is this instance's own, and its constructor in a Proxy of the class. Any other
 * throw goes up as it is. */
export function diagnosticErrors(thrown: WeakSet<AulaError>, stop: EngineStop): <T extends object>(exports: T) => T {
  /** Throws what `error`, an error of a call, is for the caller. */
  const fail = (error: unknown): never => {
    if (stop.take(error)) throw stop.error;
    if (isDiagnostic(error)) {
      const surfaced = new AulaError(error);
      thrown.add(surfaced);
      throw surfaced;
    }
    if (isDiagnosticList(error)) throw new Problems(error);
    throw error;
  };
  const wrapped = (call: Function) =>
    function (this: unknown, ...args: unknown[]): unknown {
      if (stop.error != null) throw stop.error;
      try {
        return Reflect.apply(call, this, args);
      } catch (error: unknown) {
        return fail(error);
      } finally {
        keepCall();
      }
    };
  /** A resource class with its constructor wrapped. */
  const constructed: ProxyHandler<Function> = {
    construct: (target, args): object => {
      if (stop.error != null) throw stop.error;
      try {
        return Reflect.construct(target, args);
      } catch (error: unknown) {
        return fail(error);
      }
    },
  };
  const wrapOwn = (target: object): void => {
    for (const key of Object.getOwnPropertyNames(target)) {
      const value: unknown = Reflect.get(target, key);
      if (key !== "constructor" && typeof value === "function" && !isResource(value)) {
        Reflect.set(target, key, wrapped(value));
      }
    }
  };
  return <T extends object>(exports: T): T => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(exports)) {
      if (typeof value !== "function") out[key] = value;
      else if (isResource(value)) {
        wrapOwn(value.prototype);
        wrapOwn(value);
        out[key] = new Proxy(value, constructed);
      } else out[key] = wrapped(value);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same keys, each call wrapped with its own signature
    return out as T;
  };
}
