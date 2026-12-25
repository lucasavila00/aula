// The host side of the engine component (WIT interface `aula:engine/host`): JS callbacks
// by id. A callback that throws never unwinds through the component: the error is kept here,
// the host call returns a failure, the export returns an error, and `diagnosticOf` (run.ts)
// reports the original error, with its own stack, instead of the export's error.

import type { Point } from "./generated/interfaces/aula-engine-types.js";
import { aulaError } from "./errors.ts";
import { runUserCode } from "./user-code.ts";

const table = new Map<number, (...args: never[]) => unknown>();
let next = 1;
let pending: unknown[] = [];

/** Keeps `f` for the engine; the engine drops it with its owner. */
export function register(f: (...args: never[]) => unknown): number {
  const id = next++;
  table.set(id, f);
  return id;
}

/** True when a callback threw since the last `takePending`. */
export function hasPending(): boolean {
  return pending.length > 0;
}

/** The first error a callback threw since the last call, taken. */
export function takePending(): unknown {
  const first = pending[0];
  pending = [];
  return first;
}

/** Runs callback `id`: its value, or null when it threw (the error is kept). */
function run(id: number, args: unknown[]): { value: unknown } | null | undefined {
  const f = table.get(id);
  if (f == null) return { value: undefined };
  const r = runUserCode((): unknown => Reflect.apply(f, undefined, args));
  if (r._tag === "Left") {
    pending.push(r.left);
    return null;
  }
  return { value: r.right };
}

export function callUpdater(id: number, dt: number): boolean {
  return run(id, [dt]) != null;
}

export function callAlpha(id: number, alpha: number): boolean {
  return run(id, [alpha]) != null;
}

export function callRedraw(id: number): boolean {
  return run(id, []) != null;
}

export function callPoint(id: number, p: Point) {
  const r = run(id, [p]);
  if (r == null) return undefined;
  const v = r.value;
  if (!Array.isArray(v) || typeof v[0] !== "number" || typeof v[1] !== "number") return undefined;
  const point: Point = [v[0], v[1]];
  return point;
}

/** A number function's value: undefined when it threw or did not return a number. */
export function callNumber(id: number, x: number) {
  const r = run(id, [x]);
  if (r == null) return undefined;
  return typeof r.value === "number" ? r.value : undefined;
}

/** A rate function's value. When it returns no finite number, the error is kept as if it threw. */
export function callRate(id: number, t: number) {
  const r = run(id, [t]);
  if (r == null) return undefined;
  if (typeof r.value === "number" && Number.isFinite(r.value)) return r.value;
  pending.push(
    aulaError(
      `rateFunc: returned ${String(r.value)} for t = ${String(t)}`,
      "a rate function returns a finite number, like m.smooth or (t) => t * t",
    ),
  );
  return undefined;
}

/** The points of a path function. When it returns no list of points, the error is kept as if
 * it threw. */
export function callPath(id: number, starts: Point[], ends: Point[], t: number) {
  const r = run(id, [starts, ends, t]);
  if (r == null) return undefined;
  const v = r.value;
  const ok =
    Array.isArray(v) &&
    v.length === starts.length &&
    v.every((p: unknown) => Array.isArray(p) && typeof p[0] === "number" && typeof p[1] === "number");
  if (ok) return v.map((p: Point): Point => [p[0], p[1]]);
  pending.push(
    aulaError(
      `pathFunc: returned ${String(v)} for t = ${String(t)}`,
      "a path function returns one point [x, y] for each start point",
    ),
  );
  return undefined;
}

export function dropCallback(id: number): void {
  table.delete(id);
}

let panic: string | null | undefined;

/** A Rust panic: an engine bug. The instance traps right after this, and the error of that trap has the message
 * (`EngineStop`). */
export function reportPanic(message: string): void {
  panic = message;
}

/** The message of the last panic since the last call, taken. */
export function takePanic(): string | null | undefined {
  const last = panic;
  panic = undefined;
  return last;
}
