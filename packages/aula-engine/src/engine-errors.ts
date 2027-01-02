// The errors of the engine's calls. jco throws the `diagnostic` error of a WIT `result` as that
// plain object. Each call of the engine is wrapped here, in
// one place, so that it throws that diagnostic as an AulaError with its text: a new call of the
// WIT gets it too. The same place finds the trap that stops the engine.
import { AulaError, isDiagnostic, Problems } from "./errors.ts";
import { type EngineHost, isFullStack } from "./host.ts";
import { NUMBER_ARGUMENTS } from "./generated/number-arguments.ts";
import type { Diagnostic, Location } from "./generated/interfaces/aula-engine-types.js";
import { numberCheck } from "./number-gate.ts";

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
const diagnostic = (code: string, message: string, hint?: string | null | undefined): Diagnostic => ({
  severity: "error",
  code,
  message,
  hint,
  stack: [],
  related: [],
});

/** The error of a call of the engine that ran a callback which failed: `cause` is what the callback threw, and the
 * stack is that of the call, which is near the chapter. */
export class CallbackError extends Error {
  constructor(cause: unknown) {
    super(cause instanceof Error ? cause.message : String(cause), { cause });
    this.name = "CallbackError";
  }
}

/** The `RangeError` of a trap: the error, or its cause. */
const rangeOf = (first: Error | null | undefined): RangeError | null | undefined =>
  [first, first?.cause].find((error) => error instanceof RangeError);

/** The most bytes of a wasm32 memory. */
const MOST_MEMORY = 2 ** 32;

/** The diagnostic of the error `first`, which stopped an engine that holds `bytes` of memory, after `panic`. `memoryText` writes
 * an amount of memory. */
function stopDiagnostic(
  first: Error,
  bytes: number,
  panic: string | null | undefined,
  memoryText: (bytes: number) => string,
): Diagnostic {
  const range = rangeOf(first);
  if (range != null) {
    // The same error as a function of the chapter that calls itself with no call of the engine.
    return isFullStack(range)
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
      `the engine needs more memory than it can have: it holds ${memoryText(bytes)}, and the limit is ${memoryText(MOST_MEMORY)}`,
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
  readonly #host: Pick<EngineHost, "takePanic">;
  readonly #bytes: () => number;
  readonly #end: () => void;
  readonly #memoryText: (bytes: number) => string;

  /** `host` is the host of the instance, `bytes` gives the memory that it holds, and `end` ends it: it then frees no
   * handle. `memoryText` is that of an engine that runs. */
  constructor(
    host: Pick<EngineHost, "takePanic">,
    bytes: () => number,
    end: () => void,
    memoryText: (bytes: number) => string,
  ) {
    this.#host = host;
    this.#bytes = bytes;
    this.#end = end;
    this.#memoryText = memoryText;
  }

  /** What stopped the engine, when something did. */
  get error(): AulaError | null | undefined {
    if (this.#first == null) return undefined;
    // Made at the first read: when the call stack was full, there was no room for it before. Its stack has the
    // line of the call.
    this.#error ??= new AulaError(stopDiagnostic(this.#first, this.#bytes(), this.#host.takePanic(), this.#memoryText));
    return this.#error;
  }

  /** Gives the error its diagnostic at the line of the chapter, which the run of the chapter knows: the error from
   * now on. */
  at(placed: Diagnostic): AulaError {
    this.#error = new AulaError(placed);
    return this.#error;
  }

  /** The error of a full call stack that stopped the engine. */
  get fullStack(): Error | null | undefined {
    const range = rangeOf(this.#first);
    return isFullStack(range) ? range : undefined;
  }

  /** Takes `thrown`, an error of a call of the engine: a trap stops the engine. */
  take(thrown: unknown): void {
    if (this.#first != null) return;
    if (!(thrown instanceof WebAssembly.RuntimeError || thrown instanceof RangeError)) return;
    // The end is first: with a full call stack it can fail, and a call farther out then does it.
    this.#end();
    this.#first = thrown;
  }

  /** Takes `thrown`, an error of the code of the chapter: a full call stack stops the engine there too, so that it
   * has one result. True when the engine is stopped. */
  ends(thrown: unknown): boolean {
    if (isFullStack(thrown)) this.take(thrown);
    return this.#first != null;
  }
}

/** The interfaces of the engine with each call wrapped: the wrapped call throws a thrown
 * diagnostic as an AulaError, and adds it to `thrown`; a thrown list of diagnostics goes up as
 * Problems. A trap goes to `stop`, and that call and each later one throw its error. The error of a callback that
 * `host` kept is a CallbackError of the call that the chapter made. A function of an
 * interface is wrapped in a new object; the methods and the static functions of a resource are wrapped
 * in its class, which is this instance's own, and its constructor in a Proxy of the class. A number that the
 * engine cannot take is a diagnostic of the call, which then does not enter the engine (number-gate.ts). Any
 * other throw goes up as it is. */
export function diagnosticErrors(
  thrown: WeakSet<AulaError>,
  stop: EngineStop,
  host: Pick<EngineHost, "takeKept">,
): <T extends object>(exports: T) => T {
  /** Throws the error that ended the engine, else the error of a callback. */
  const check = (): void => {
    if (stop.error != null) throw stop.error;
    const kept = host.takeKept();
    if (kept != null) throw new CallbackError(kept.error);
  };
  /** Throws what `error`, an error of a call, is for the caller. */
  const fail = (error: unknown): never => {
    stop.take(error);
    check();
    if (isDiagnostic(error)) {
      const surfaced = new AulaError(error);
      thrown.add(surfaced);
      throw surfaced;
    }
    if (isDiagnosticList(error)) throw new Problems(error);
    throw error;
  };
  /** The function that refuses arguments with a number that is wrong for the function `name` of the engine. It makes
   * its check at the first call: a chapter calls few of the functions. */
  const refusal = (name: string): ((args: readonly unknown[]) => void) | null | undefined => {
    const numbers = NUMBER_ARGUMENTS[name];
    if (numbers == null) return undefined;
    let find: ReturnType<typeof numberCheck> | null | undefined;
    return (args) => {
      find ??= numberCheck(numbers);
      const wrong = find(args);
      if (wrong == null) return;
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the table has the argument with the type `location`
      const location = numbers.place == null ? undefined : (args[numbers.place] as Location);
      fail({ ...diagnostic("bad-argument", wrong), location });
    };
  };
  /** `call`, the function `name` of the engine. */
  const wrapped = (name: string, call: Function) => {
    const refuse = refusal(name);
    return function (this: unknown, ...args: unknown[]): unknown {
      check();
      refuse?.(args);
      let value: unknown;
      try {
        value = Reflect.apply(call, this, args);
      } catch (error: unknown) {
        return fail(error);
      }
      check();
      return value;
    };
  };
  /** A resource class with its constructor wrapped. */
  const constructed = (name: string): ProxyHandler<Function> => {
    const refuse = refusal(`${name}.constructor`);
    return {
      construct: (target, args): object => {
        check();
        refuse?.(args);
        let made: object;
        try {
          made = Reflect.construct(target, args);
        } catch (error: unknown) {
          return fail(error);
        }
        check();
        return made;
      },
    };
  };
  /** Wraps the functions of `target`, which is a part of the class `name`. */
  const wrapOwn = (name: string, target: object): void => {
    for (const key of Object.getOwnPropertyNames(target)) {
      const value: unknown = Reflect.get(target, key);
      if (key !== "constructor" && typeof value === "function" && !isResource(value)) {
        Reflect.set(target, key, wrapped(`${name}.${key}`, value));
      }
    }
  };
  return <T extends object>(exports: T): T => {
    const out: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(exports)) {
      if (typeof value !== "function") out[key] = value;
      else if (isResource(value)) {
        wrapOwn(key, value.prototype);
        wrapOwn(key, value);
        out[key] = new Proxy(value, constructed(key));
      } else out[key] = wrapped(key, value);
    }
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the same keys, each call wrapped with its own signature
    return out as T;
  };
}
