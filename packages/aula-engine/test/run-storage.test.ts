import { describe, expect, test } from "vitest";

import { once, memoryStorage } from "../src/run-storage.ts";

/** A `make` that counts its calls. */
function counting<T>(make: () => T): { make: () => T; calls: () => number } {
  let calls = 0;
  return {
    make: () => {
      calls += 1;
      return make();
    },
    calls: () => calls,
  };
}

describe("once", () => {
  test("one make for each key, also for calls before the first one settles", async () => {
    await using runStorage = memoryStorage();
    const capabilities = { runStorage };
    const engine = counting(async () => "engine");
    const pt = counting(async () => "tagger pt-BR");
    const calls = [
      once(capabilities, "engine", engine.make),
      once(capabilities, "engine", engine.make),
      once(capabilities, "tagger:pt-BR", pt.make),
      once(capabilities, "tagger:pt-BR", pt.make),
    ];
    expect(calls[0]).toBe(calls[1]);
    expect(await Promise.all(calls)).toEqual(["engine", "engine", "tagger pt-BR", "tagger pt-BR"]);
    expect([engine.calls(), pt.calls()]).toEqual([1, 1]);
  });

  test("a failed load is kept: each call gives its rejection, and make does not run again", async () => {
    await using runStorage = memoryStorage();
    const capabilities = { runStorage };
    const failed = new Error("the engine files are not there");
    const load = counting(() => Promise.reject(failed));
    await expect(once(capabilities, "engine", load.make)).rejects.toBe(failed);
    await expect(once(capabilities, "engine", load.make)).rejects.toBe(failed);
    expect(load.calls()).toBe(1);
  });
});

describe("close", () => {
  test("closes each kept value, last kept first, after its promise settles; then get and set throw", async () => {
    const closed: string[] = [];
    const runStorage = memoryStorage();
    const capabilities = { runStorage };
    once(capabilities, "sync", () => ({ [Symbol.dispose]: () => closed.push("sync") }));
    const late = Promise.withResolvers<AsyncDisposable>();
    void once(capabilities, "async", () => late.promise);
    const failed = once(capabilities, "failed", () => Promise.reject(new Error("no value")));
    await expect(failed).rejects.toThrow("no value");
    const closing = runStorage[Symbol.asyncDispose]();
    late.resolve({ [Symbol.asyncDispose]: async () => void closed.push("async") });
    await closing;
    expect(closed).toEqual(["async", "sync"]);
    expect(runStorage[Symbol.asyncDispose]()).toBe(closing);
    expect(() => runStorage.get("engine")).toThrow(/after its close \(engine\)/);
    expect(() => runStorage.set("engine", 1)).toThrow(/after its close/);
  });
});
