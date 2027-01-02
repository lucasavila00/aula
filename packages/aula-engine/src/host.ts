// The host side of an instance of the engine component (WIT interface `aula:engine/host`): JS callbacks by id, and
// the report of a panic. A callback that throws never unwinds through the component: that is a trap. The host keeps
// the first error, Rust uses a neutral value and finishes its step, and the wrapper of the call that the chapter
// made (engine-errors.ts) takes the error and throws it. After the call, nothing about it is kept.

import type * as HostImports from "./generated/interfaces/aula-engine-host.js";
import type { Point } from "./generated/interfaces/aula-engine-types.js";
import { aulaError } from "./errors.ts";
import { runUserCode } from "./user-code.ts";

/** The error that a callback threw. */
interface Kept {
  readonly error: unknown;
}

/** The host of one instance of the engine. */
export interface EngineHost {
  readonly imports: typeof HostImports;
  /** Keeps `f` for the engine; the engine drops it with its owner. */
  register(f: (...args: never[]) => unknown): number;
  /** The first error of a callback in the call that ended, taken. None while a callback runs: the call is then
   * inside the call that the chapter made. */
  takeKept(): Kept | null | undefined;
  /** The message of the panic, taken: an engine bug. The instance traps right after it. */
  takePanic(): string | null | undefined;
}

/** True for the error of a full call stack. It has one route from each place where the stack becomes full: it stops
 * the engine (`EngineStop`). */
export const isFullStack = (error: unknown): boolean =>
  error instanceof RangeError && error.message.includes("call stack");

/** Two numbers, finite or not. */
const isPair = (v: unknown): v is Point =>
  Array.isArray(v) && v.length === 2 && typeof v[0] === "number" && typeof v[1] === "number";

/** True for a point: two finite numbers. */
export const isPoint = (v: unknown): v is Point => isPair(v) && Number.isFinite(v[0]) && Number.isFinite(v[1]);

/** A wrong value of an author, in an error. */
export const given = (value: unknown): string =>
  typeof value === "number"
    ? `the number ${String(value)}`
    : typeof value === "string"
      ? `the string ${JSON.stringify(value)}`
      : Array.isArray(value)
        ? `[${value.map(String).join(", ")}]`
        : String(value);

const isFiniteNumber = (v: unknown): v is number => Number.isFinite(v);

export function engineHost(): EngineHost {
  const table = new Map<number, (...args: never[]) => unknown>();
  let next = 1;
  let running = 0;
  let kept: Kept | null | undefined;
  let panic: string | null | undefined;

  /** Runs callback `id`: its value, or none when it threw (the error is kept). */
  const run = (id: number, args: unknown[]): { value: unknown } | null | undefined => {
    const f = table.get(id);
    if (f == null) return { value: undefined };
    running++;
    const ran = runUserCode((): unknown => Reflect.apply(f, undefined, args));
    running--;
    if (ran._tag === "Right") return { value: ran.right };
    // The same trap as a stack that becomes full in the engine.
    if (isFullStack(ran.left)) throw ran.left;
    kept ??= { error: ran.left };
    return null;
  };

  /** The value of callback `id`, the function `name`, at `at`, when it `is` right. A wrong value is an error, as if
   * the callback threw. */
  const valueOf = <T>(
    id: number,
    args: unknown[],
    is: (value: unknown) => value is T,
    name: string,
    at: string,
    hint: string,
  ): T | null | undefined => {
    const ran = run(id, args);
    if (ran == null) return undefined;
    if (is(ran.value)) return ran.value;
    kept ??= { error: aulaError(`${name}: returned ${given(ran.value)} for ${at}`, hint) };
    return undefined;
  };

  return {
    register: (f) => {
      const id = next++;
      table.set(id, f);
      return id;
    },
    takeKept: () => {
      if (running > 0) return undefined;
      const taken = kept;
      kept = undefined;
      return taken;
    },
    takePanic: () => {
      const taken = panic;
      panic = undefined;
      return taken;
    },
    imports: {
      callUpdater: (id) => void run(id, []),
      callAlpha: (id, alpha) => void run(id, [alpha]),
      callRedraw: (id) => void run(id, []),
      callPoint: (id, p) =>
        valueOf(
          id,
          [p],
          isPoint,
          "a point function",
          `the point [${p.join(", ")}]`,
          "a point function returns a point: [x, y], two finite numbers",
        ),
      callField: (id, p) => {
        const value = valueOf(
          id,
          [p],
          isPair,
          "a field function",
          `the point [${p.join(", ")}]`,
          "a field function returns a vector: [x, y], two numbers",
        );
        return isPoint(value) ? value : undefined;
      },
      callNumber: (id, x) =>
        valueOf(
          id,
          [x],
          isFiniteNumber,
          "a number function",
          `x = ${String(x)}`,
          "a number function returns a finite number",
        ),
      callRate: (id, t) =>
        valueOf(
          id,
          [t],
          isFiniteNumber,
          "rateFunc",
          `t = ${String(t)}`,
          "a rate function returns a finite number, like m.smooth or (t) => t * t",
        ),
      callPath: (id, starts, ends, t) =>
        valueOf(
          id,
          [starts, ends, t],
          (v): v is Point[] => Array.isArray(v) && v.length === starts.length && v.every(isPoint),
          "pathFunc",
          `t = ${String(t)}`,
          "a path function returns one point [x, y], two finite numbers, for each start point",
        ),
      dropCallback: (id) => void table.delete(id),
      reportPanic: (message) => {
        panic = message;
      },
    },
  };
}
