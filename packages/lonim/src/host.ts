// The host side of the engine component (WIT interface `lonim:engine/host`): JS callbacks
// by id. A callback that throws never unwinds through the component: the error is kept here,
// the host call returns a failure, the export returns an error, and `call()` in errors.ts
// rethrows the original error with its own stack.

import type { Point } from "./generated/interfaces/lonim-engine-types.js";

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

function run(id: number, args: unknown[]): { ok: true; value: unknown } | { ok: false } {
  const f = table.get(id);
  if (f === undefined) return { ok: true, value: undefined };
  try {
    const value: unknown = Reflect.apply(f, undefined, args);
    return { ok: true, value };
    // oxlint-disable-next-line lonim/no-catch -- the engine host: a callback's error is kept and thrown again after the engine call
  } catch (e) {
    pending.push(e);
    return { ok: false };
  }
}

export function callUpdater(id: number, dt: number): boolean {
  return run(id, [dt]).ok;
}

export function callAlpha(id: number, alpha: number): boolean {
  return run(id, [alpha]).ok;
}

export function callRedraw(id: number): boolean {
  return run(id, []).ok;
}

export function callPoint(id: number, p: Point): Point | undefined {
  const r = run(id, [p]);
  if (!r.ok) return undefined;
  const v = r.value;
  return Array.isArray(v) && typeof v[0] === "number" && typeof v[1] === "number" ? [v[0], v[1]] : undefined;
}

export function dropCallback(id: number): void {
  table.delete(id);
}

/** A Rust panic: an engine bug. The instance traps right after this. */
export function reportPanic(message: string): void {
  console.error(`error: ${message}\n  = hint: an engine bug, not a chapter error: report it with the chapter line`);
}
