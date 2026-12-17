// The values of a run (`runStorage`): the engine, the taggers, the sampler, the loaded voices. Each
// entry opens one store with `await using` and puts it in its bag. A value that is built from the
// bag is a plain function of the bag, named `get<Name>Memoized`, that keeps its value here with
// `once`: `getEngineMemoized(capabilities)`, `getTaggerMemoized(capabilities, language)`. The store
// is always in memory, for one run: a value that must outlive the run is a file.
//
// - `once` keeps what `make` gives: a promise is kept as it is, so two callers share one load, and
//   a rejection is kept.
// - The close closes each kept value with its `[Symbol.asyncDispose]`, or its `[Symbol.dispose]`,
//   last kept first. It waits for a kept promise first. After that, `get` and `set` throw.

import type { Capabilities, Capability } from "@beff/diy";

/** The values of one run, by key. Close it with `await using`. */
export type RunStorage = AsyncDisposable & {
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type of its key
  get<T>(key: string): T | null | undefined;
  // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type of its key
  set<T>(key: string, value: T): void;
};
export type RunStorageCapability = Capability<"runStorage", RunStorage>;

/** The value of `key` in `capabilities.runStorage`: on a miss, `make` gives it, and it is kept. The
 * key is the name of the value and its arguments (`tagger:pt-BR`). */
export function once<T>(capabilities: Capabilities<RunStorageCapability>, key: string, make: () => T): T {
  const kept = capabilities.runStorage.get<T>(key);
  if (kept != null) return kept;
  const made = make();
  capabilities.runStorage.set(key, made);
  return made;
}

const usedAfterClose = (key: string): Error => new Error(`run storage used after its close (${key})`);

async function closeValue(value: unknown): Promise<void> {
  if ((typeof value !== "object" && typeof value !== "function") || value == null) return;
  const closable: Partial<AsyncDisposable & Disposable> = value;
  const asyncDispose = closable[Symbol.asyncDispose];
  const dispose = closable[Symbol.dispose];
  if (typeof asyncDispose === "function") await asyncDispose.call(value);
  else if (typeof dispose === "function") dispose.call(value);
}

/** A kept value, settled: a rejected promise closes nothing (its caller got the rejection). */
async function settled(value: unknown): Promise<unknown> {
  if (!(value instanceof Promise)) return value;
  // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- the caller of the value gets the rejection; here it only closes nothing
  return value.then(
    (made: unknown) => made,
    () => undefined,
  );
}

/** Opens the store of a run, in memory. Close it with `await using`. */
export function memoryStorage(): RunStorage {
  let values: Map<string, unknown> | null | undefined = new Map();
  let closing: Promise<void> | null | undefined = null;
  async function close(): Promise<void> {
    const kept = [...(values?.values() ?? [])];
    values = null;
    const made = await Promise.all(kept.map(settled));
    const errors: unknown[] = [];
    for (const value of made.toReversed()) {
      try {
        await closeValue(value);
        // oxlint-disable-next-line aula/no-catch -- a close that fails does not stop the others; the close throws its errors at the end
      } catch (error) {
        errors.push(error);
      }
    }
    const [first] = errors;
    if (errors.length === 1) throw first;
    if (errors.length > 1) throw new AggregateError(errors, "Many values of the run failed to close");
  }
  return {
    // oxlint-disable-next-line typescript/no-unnecessary-type-parameters -- the caller names the type of its key
    get: <T>(key: string): T | null | undefined => {
      if (values == null) throw usedAfterClose(key);
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- one key has one `make`, so one type
      return values.get(key) as T | null | undefined;
    },
    set: (key, value) => {
      if (values == null) throw usedAfterClose(key);
      values.set(key, value);
    },
    [Symbol.asyncDispose]: () => (closing ??= close()),
  };
}
