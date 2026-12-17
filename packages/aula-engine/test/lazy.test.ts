import { g2p, tagger } from "aula-engine";
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { describe, expect, test } from "vitest";

import { Lazy } from "../src/lazy.ts";

type Closed = string[];

function asyncValue(closed: Closed, name: string): AsyncDisposable & { readonly name: string } {
  return {
    name,
    async [Symbol.asyncDispose]() {
      closed.push(name);
    } };
}

function counting<Args extends unknown[], T>(
  make: (...args: Args) => T,
): { readonly calls: () => number; readonly make: (...args: Args) => T } {
  let calls = 0;
  return {
    calls: () => calls,
    make: (...args) => {
      calls += 1;
      return make(...args);
    } };
}

function ignore(): void {}

function gate(): { readonly opened: Promise<void>; readonly open: () => void } {
  let open: () => void = ignore;
  const opened = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { open, opened };
}

describe("calls", () => {
  test("async runs make once, also for calls before it settles", async () => {
    await using lazies = Lazy.scope();
    const counter = counting(async () => "engine");
    const getEngine = lazies.async(counter.make);
    expect(counter.calls()).toBe(0);
    const first = getEngine();
    expect(getEngine()).toBe(first);
    expect(await first).toBe("engine");
    expect(getEngine()).toBe(first);
    expect(counter.calls()).toBe(1);
  });

  test("async keeps a rejection and does not run make again", async () => {
    await using lazies = Lazy.scope();
    const counter = counting(async () => {
      throw new Error("load failed");
    });
    const getEngine = lazies.async(counter.make);
    const first = getEngine();
    await expect(first).rejects.toThrow("load failed");
    expect(getEngine()).toBe(first);
    expect(counter.calls()).toBe(1);
  });

  test("keyed runs make once for each key; 1 and '1' are two keys", async () => {
    await using lazies = Lazy.scope();
    const counter = counting(async (key: string | number) => `tagger ${String(key)}`);
    const getTagger = lazies.keyed(counter.make);
    expect(getTagger("en")).toBe(getTagger("en"));
    expect(await getTagger("en")).toBe("tagger en");
    expect(counter.calls()).toBe(1);
    expect(getTagger(1)).not.toBe(getTagger("1"));
    expect(counter.calls()).toBe(3);
  });

  test("keyed keeps a rejection for its key only: the other keys make, and close", async () => {
    const closed: Closed = [];
    {
      await using lazies = Lazy.scope();
      const counter = counting((key: string) => {
        // A make that throws before its first await, as a call of a broken module can.
        if (key === "broken") throw new Error("broken does not load");
        return Promise.resolve(asyncValue(closed, key));
      });
      const getChapter = lazies.keyed(counter.make);
      const broken = getChapter("broken");
      await expect(broken).rejects.toThrow("broken does not load");
      expect(getChapter("broken")).toBe(broken);
      expect((await getChapter("good")).name).toBe("good");
      await expect(getChapter("broken")).rejects.toThrow("broken does not load");
      expect(counter.calls()).toBe(2);
    }
    expect(closed).toEqual(["good"]);
  });

  test("async with a make that throws before its first await gives a rejection", async () => {
    await using lazies = Lazy.scope();
    const getBroken = lazies.async((): Promise<string> => {
      throw new Error("no promise");
    });
    const first = getBroken();
    await expect(first).rejects.toThrow("no promise");
    expect(getBroken()).toBe(first);
  });

  test("sync runs make once and keeps a thrown error", async () => {
    await using lazies = Lazy.scope();
    const counter = counting(() => ({ name: "tex" }));
    const getTex = lazies.sync(counter.make);
    expect(getTex()).toBe(getTex());
    expect(counter.calls()).toBe(1);
    const error = new Error("make failed");
    const failing = counting((): string => {
      throw error;
    });
    const getBroken = lazies.sync(failing.make);
    expect(() => getBroken()).toThrow(error);
    expect(() => getBroken()).toThrow(error);
    expect(failing.calls()).toBe(1);
  });
});

describe("close", () => {
  test("closes the made values in settle order, last settled first", async () => {
    const closed: Closed = [];
    const slow = gate();
    {
      await using lazies = Lazy.scope();
      const getSlow = lazies.async(async () => {
        await slow.opened;
        return asyncValue(closed, "slow");
      });
      const getFast = lazies.async(async () => asyncValue(closed, "fast"));
      lazies.async(async () => asyncValue(closed, "unused"));
      // `slow` starts first and settles last.
      const slowValue = getSlow();
      await getFast();
      slow.open();
      await slowValue;
    }
    expect(closed).toEqual(["slow", "fast"]);
  });

  test("a value whose make awaits another lazy closes first", async () => {
    const closed: Closed = [];
    {
      await using lazies = Lazy.scope();
      const getEngine = lazies.async(async () => asyncValue(closed, "engine"));
      const getG2p = lazies.async(async () => {
        await getEngine();
        return asyncValue(closed, "g2p");
      });
      await getG2p();
    }
    expect(closed).toEqual(["g2p", "engine"]);
  });

  test("waits for a pending make, then closes its value", async () => {
    const closed: Closed = [];
    const loaded = gate();
    const lazies = Lazy.scope();
    const getEngine = lazies.async(async () => {
      await loaded.opened;
      return asyncValue(closed, "engine");
    });
    const engine = getEngine();
    const closing = lazies[Symbol.asyncDispose]();
    loaded.open();
    await closing;
    expect((await engine).name).toBe("engine");
    expect(closed).toEqual(["engine"]);
  });

  test("prefers Symbol.asyncDispose to Symbol.dispose, and uses Symbol.dispose alone", async () => {
    const closed: Closed = [];
    {
      await using lazies = Lazy.scope();
      lazies.sync(() => ({
        async [Symbol.asyncDispose]() {
          closed.push("both: async");
        },
        [Symbol.dispose]() {
          closed.push("both: sync");
        } }))();
      lazies.sync(() => ({
        [Symbol.dispose]() {
          closed.push("only sync");
        } }))();
    }
    expect(closed).toEqual(["only sync", "both: async"]);
  });

  test("closes nothing that was not made, and nothing after a rejection", async () => {
    const unused = counting(async () => asyncValue([], "unused"));
    const lazies = Lazy.scope();
    lazies.async(unused.make);
    const getBroken = lazies.async(async () => {
      throw new Error("load failed");
    });
    await expect(getBroken()).rejects.toThrow("load failed");
    await expect(lazies[Symbol.asyncDispose]()).resolves.toBeUndefined();
    expect(unused.calls()).toBe(0);
  });

  test("calls after close throw, and a second close gives the same promise", async () => {
    const closed: Closed = [];
    const lazies = Lazy.scope();
    const getEngine = lazies.async(async () => asyncValue(closed, "engine"));
    const getTagger = lazies.keyed(async (key: string) => key);
    const getTex = lazies.sync(() => "tex");
    await getEngine();
    const first = lazies[Symbol.asyncDispose]();
    expect(lazies[Symbol.asyncDispose]()).toBe(first);
    await first;
    expect(closed).toEqual(["engine"]);
    await expect(getEngine()).rejects.toThrow("Lazy value used after its scope closed");
    await expect(getTagger("en")).rejects.toThrow("Lazy value used after its scope closed");
    expect(() => getTex()).toThrow("Lazy value used after its scope closed");
  });

  test("drops the made values and the caches", async () => {
    const lazies = Lazy.scope();
    const getEngine = lazies.async(async () => ({ name: "engine" }));
    const getTagger = lazies.keyed(async (key: string) => ({ key }));
    const getTex = lazies.sync(() => ({ name: "tex" }));
    const refs = [new WeakRef(await getEngine()), new WeakRef(await getTagger("en")), new WeakRef(getTex())];
    await lazies[Symbol.asyncDispose]();
    setFlagsFromString("--expose-gc");
    const gc: unknown = runInNewContext("gc");
    expect(typeof gc).toBe("function");
    if (typeof gc !== "function") return;
    await new Promise((resolve) => setTimeout(resolve, 0));
    gc();
    expect(refs.map((ref) => ref.deref())).toEqual([undefined, undefined, undefined]);
  });

  test("one throwing close does not stop the others; many throw an AggregateError", async () => {
    const closed: Closed = [];
    const error = new Error("close failed");
    const one = Lazy.scope();
    await one.keyed(async (key: string) =>
      key === "bad"
        ? {
            async [Symbol.asyncDispose]() {
              throw error;
            } }
        : asyncValue(closed, key),
    )("bad");
    await one.async(async () => asyncValue(closed, "good"))();
    await expect(one[Symbol.asyncDispose]()).rejects.toBe(error);
    expect(closed).toEqual(["good"]);

    const many = Lazy.scope();
    const getFailing = many.keyed(async (key: string) => ({
      [Symbol.dispose]() {
        throw new Error(`close ${key} failed`);
      } }));
    await getFailing("a");
    await getFailing("b");
    const closing = many[Symbol.asyncDispose]();
    await expect(closing).rejects.toBeInstanceOf(AggregateError);
    await expect(closing).rejects.toHaveProperty("errors", [new Error("close b failed"), new Error("close a failed")]);
  });
});

test("the types: a lazy is a plain function, a key is a property key, and async takes a promise", async () => {
  await using lazies = Lazy.scope();
  const getEngine = lazies.async(async () => ({ run: () => "ran" }));
  const getG2p = lazies.async(async () => `g2p ${(await getEngine()).run()}`);
  const getTagger = lazies.keyed(async (language: string) => language.length);
  const getTex = lazies.sync(() => "tex");
  const capabilities: {
    readonly getG2p: () => Promise<string>;
    readonly getTagger: (language: string) => Promise<number>;
    readonly getTex: () => string;
  } = { getG2p, getTagger, getTex };
  expect(await g2p(capabilities)).toBe("g2p ran");
  expect(await tagger(capabilities, "es")).toBe(2);
  expect(capabilities.getTex()).toBe("tex");
  // @ts-expect-error -- a lazy key is a string, a number or a symbol.
  lazies.keyed(async (key: { id: string }) => key.id);
  // @ts-expect-error -- `async` takes a function that gives a promise.
  lazies.async(() => "value");
});

describe("once", () => {
  test("one make for each owner and key, also for calls before the first one settles", async () => {
    await using lazies = Lazy.scope();
    const made = counting(async (name: string) => name);
    const owner = (): void => {};
    const other = (): void => {};
    const calls = [
      lazies.once(owner, () => made.make("a")),
      lazies.once(owner, () => made.make("b")),
      lazies.once(owner, () => made.make("pt"), "pt"),
      lazies.once(owner, () => made.make("pt again"), "pt"),
      lazies.once(other, () => made.make("other")),
    ];
    expect(await Promise.all(calls)).toEqual(["a", "a", "pt", "pt", "other"]);
    expect(calls[1]).toBe(calls[0]);
    expect(made.calls()).toBe(3);
  });

  test("a failure is kept: each call gives it, and make does not run again", async () => {
    await using lazies = Lazy.scope();
    const failed = new Error("no file");
    const rejected = counting(async () => Promise.reject(failed));
    const thrown = counting((): number => {
      throw failed;
    });
    const owner = (): void => {};
    await expect(lazies.once(owner, rejected.make)).rejects.toBe(failed);
    await expect(lazies.once(owner, rejected.make)).rejects.toBe(failed);
    expect(() => lazies.once(thrown, thrown.make)).toThrow(failed);
    expect(() => lazies.once(thrown, thrown.make)).toThrow(failed);
    expect(rejected.calls()).toBe(1);
    expect(thrown.calls()).toBe(1);
  });

  test("the close closes each made value, last made first, and a later call throws", async () => {
    const closed: Closed = [];
    const owner = (): void => {};
    const lazies = Lazy.scope();
    lazies.once(owner, () => ({ [Symbol.dispose]: () => closed.push("sync") }));
    await lazies.once(owner, async () => asyncValue(closed, "async"), "async");
    const late = lazies.once(owner, async () => asyncValue(closed, "late"), "late");
    await lazies[Symbol.asyncDispose]();
    await late;
    expect(() => lazies.once(owner, () => 1, "after")).toThrow(/after its scope closed/);
    expect(closed).toEqual(["late", "async", "sync"]);
  });
});
