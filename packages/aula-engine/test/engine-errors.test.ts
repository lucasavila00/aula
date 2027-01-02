// The error of a trap: which text each cause gets. The real traps of a chapter are in
// packages/aula-cli/test/program/check.test.ts; a memory of 4 GB is too large for a test.
import { expect, test } from "vitest";

import { diagnosticErrors, EngineStop } from "../src/engine-errors.ts";
import { engineHost } from "../src/host.ts";
import { runUserCode } from "../src/user-code.ts";

declare const WebAssembly: {
  RuntimeError: new (message: string, options?: { cause: unknown } | null | undefined) => Error;
};

/** An engine whose call `trap` throws `error`, after `panic`, with 4000 MB of memory. */
function engineThatThrows(error: () => Error, panic?: string | null | undefined) {
  const calls: string[] = [];
  const host = engineHost();
  const stop = new EngineStop(
    host,
    () => 4000 * 2 ** 20,
    () => calls.push("end"),
    (bytes) => `${String(bytes)} bytes`,
  );
  const engine = diagnosticErrors(
    new WeakSet(),
    stop,
    host,
  )({
    trap: () => {
      calls.push("trap");
      if (panic != null) host.imports.reportPanic(panic);
      throw error();
    },
    other: () => calls.push("other"),
  });
  return { engine, stop, calls };
}

test("a trap stops the engine: each later call throws the first error and does not enter it", () => {
  const { engine, stop, calls } = engineThatThrows(() => new WebAssembly.RuntimeError("integer divide by zero"));
  engine.other();
  const first = runUserCode(() => engine.trap());
  expect(first).toEqual({ _tag: "Left", left: stop.error });
  expect(runUserCode(() => engine.other())).toEqual(first);
  expect(calls).toEqual(["other", "trap", "end"]);
  const placed = stop.at({ severity: "error", message: "chapter 1: it stopped", stack: [], related: [] });
  expect(runUserCode(() => engine.other())).toEqual({ _tag: "Left", left: placed });
});

/** The trap of Rust that has no memory, or after a panic. */
const unreachable = () => new WebAssembly.RuntimeError("wasm trap: wasm `unreachable` instruction executed");
/** The text of the error of an engine that `error` stopped. */
const said = (error: () => Error, panic?: string | null | undefined): string => {
  const { engine, stop } = engineThatThrows(error, panic);
  runUserCode(() => engine.trap());
  const { code, message, hint } = stop.error?.diagnostic ?? {};
  return `${String(code)}: ${String(message)}\n${String(hint)}`;
};

test("the error of a trap says what the limit is and what to do", () => {
  expect(
    [
      said(unreachable),
      said(unreachable, "panicked at crates/a.rs:1:2:\nindex out of bounds"),
      said(() => {
        const cause = new RangeError("Set maximum size exceeded");
        return new WebAssembly.RuntimeError("out of bounds memory access", { cause });
      }),
      said(() => new RangeError("Maximum call stack size exceeded")),
      said(() => new WebAssembly.RuntimeError("wasm trap: integer divide by zero")),
    ].join("\n\n"),
  ).toMatchInlineSnapshot(`
    "limit-memory: the engine needs more memory than it can have: it holds 4194304000 bytes, and the limit is 4294967296 bytes
    make fewer objects in this chapter, or objects with fewer points, or divide the chapter into two chapters

    engine-stopped: the engine stopped: panicked at crates/a.rs:1:2: index out of bounds
    an engine bug, not a chapter error: report it with the chapter line

    limit-memory: the engine cannot hold more objects: Set maximum size exceeded
    make fewer objects: read a list of objects one time before a loop, and use an object again in place of a new one for each frame

    range-error: Maximum call stack size exceeded
    too much recursion or a loop that never ends

    engine-stopped: the engine stopped: wasm trap: integer divide by zero
    an engine bug, not a chapter error: report it with the chapter line"
  `);
});
