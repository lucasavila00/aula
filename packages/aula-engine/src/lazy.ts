// Lazy services, owned by a scope that closes them.
//
// - Each lazy runs `make` on its first call. Later calls, also calls made before the first one
//   settles, give the same promise (`sync`: the same value).
// - A rejection (`sync`: a thrown error) is kept: later calls give it again, and `make` does not
//   run again.
// - `await using` closes each made value with its `[Symbol.asyncDispose]`, or its
//   `[Symbol.dispose]`, last made first. It waits for a pending `make` first. After that, a call
//   throws.
//
// Each entry opens one scope and puts it in its bag as `lazies` (`LaziesCapability`). A value that
// is built from the bag is a plain function of the bag, and `capabilities.lazies.once` keeps it for
// the run: `engine(capabilities)`, `tagger(capabilities, language)`. A scope of a shorter lifetime
// is a local scope of its owner (`async`, `keyed`, `sync`): a helper gets the lazy, not the scope.

import type { Capability } from "@beff/diy";

/** The lazies of one scope. Close it with `await using`. */
export interface LazyScope extends AsyncDisposable {
  /** One promise, made on the first call. */
  async<T>(make: () => Promise<T>): () => Promise<T>;
  /** One promise for each key: a `string`, a `number` or a `symbol`. */
  keyed<Key extends PropertyKey, T>(make: (key: Key) => Promise<T>): (key: Key) => Promise<T>;
  /** One value, made on the first call. */
  sync<T>(make: () => T): () => T;
  /** The one value of `owner` (and `key`): `make` runs on the first call, and each later call gives
   * its value (a promise is kept as it is). `owner` is the function that builds the value. */
  once<T>(owner: object, make: () => T, key?: PropertyKey): T;
}

/** The scope of the entry, in its bag. */
export type LaziesCapability = Capability<"lazies", LazyScope>;

type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown };

const usedAfterClose = (): Error => new Error("Lazy value used after its scope closed");

async function closeValue(value: unknown): Promise<void> {
  if ((typeof value !== "object" && typeof value !== "function") || value == null) return;
  const closable: Partial<AsyncDisposable & Disposable> = value;
  const asyncDispose = closable[Symbol.asyncDispose];
  const dispose = closable[Symbol.dispose];
  if (typeof asyncDispose === "function") await asyncDispose.call(value);
  else if (typeof dispose === "function") dispose.call(value);
}

/** `make` of `key`, as a promise also when it throws. */
const start = async <Key, T>(make: (key: Key) => Promise<T>, key: Key): Promise<T> => make(key);

function scope(): LazyScope {
  // The made values, in the order they settled.
  let made: unknown[] = [];
  let making: Promise<void>[] = [];
  let caches: Map<unknown, unknown>[] = [];
  let closing: Promise<void> | null | undefined;

  function cache<Key, Value>(): Map<Key, Value> {
    const map = new Map<Key, Value>();
    caches.push(map);
    return map;
  }

  /** Keeps the value of `promise` to close it. The caller gets a rejection; it closes nothing. */
  const keepWhenMade = (promise: Promise<unknown>): Promise<void> =>
    // oxlint-disable-next-line aula/no-catch, aula/no-swallow -- the caller of the lazy gets the rejection; here it only closes nothing
    promise.then(
      (value) => {
        made.push(value);
      },
      () => undefined,
    );

  function keyed<Key extends PropertyKey, T>(make: (key: Key) => Promise<T>): (key: Key) => Promise<T> {
    const promises = cache<Key, Promise<T>>();
    return (key) => {
      if (closing != null) return Promise.reject(usedAfterClose());
      let promise = promises.get(key);
      if (promise == null) {
        promise = start(make, key);
        making.push(keepWhenMade(promise));
        promises.set(key, promise);
      }
      return promise;
    };
  }

  function sync<T>(make: () => T): () => T {
    const results = cache<0, Result<T>>();
    return () => {
      if (closing != null) throw usedAfterClose();
      let result = results.get(0);
      if (result == null) {
        try {
          const value = make();
          made.push(value);
          result = { ok: true, value };
          // oxlint-disable-next-line aula/no-catch -- the error of `make` is kept, and each call throws it again
        } catch (error) {
          result = { ok: false, error };
        }
        results.set(0, result);
      }
      if (!result.ok) throw result.error;
      return result.value;
    };
  }

  // The values of `once`, by owner and key.
  let onces = new Map<object, Map<PropertyKey, Result<unknown>>>();
  const NO_KEY = Symbol("no key");

  function once<T>(owner: object, make: () => T, key?: PropertyKey): T {
    if (closing != null) throw usedAfterClose();
    let results = onces.get(owner);
    if (results == null) {
      results = new Map();
      onces.set(owner, results);
    }
    const at = key ?? NO_KEY;
    let result = results.get(at);
    if (result == null) {
      try {
        const value = make();
        if (value instanceof Promise) making.push(keepWhenMade(value));
        else made.push(value);
        result = { ok: true, value };
        // oxlint-disable-next-line aula/no-catch -- the error of `make` is kept, and each call throws it again
      } catch (error) {
        result = { ok: false, error };
      }
      results.set(at, result);
    }
    if (!result.ok) throw result.error;
    // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- one owner and key have one `make`, so one type
    return result.value as T;
  }

  async function close(): Promise<void> {
    await Promise.all(making);
    const values = made;
    made = [];
    making = [];
    for (const map of caches) map.clear();
    caches = [];
    onces = new Map();
    const errors: unknown[] = [];
    for (const value of values.toReversed()) {
      try {
        await closeValue(value);
        // oxlint-disable-next-line aula/no-catch -- a close that fails does not stop the others; the close throws its errors at the end
      } catch (error) {
        errors.push(error);
      }
    }
    const [first] = errors;
    if (errors.length === 1) throw first;
    if (errors.length > 1) throw new AggregateError(errors, "Many lazy values failed to close");
  }

  return {
    async: <T>(make: () => Promise<T>) => {
      const get = keyed<0, T>(make);
      return () => get(0);
    },
    keyed,
    sync,
    once,
    [Symbol.asyncDispose]: () => (closing ??= close()),
  };
}

/** Lazy services, owned by a scope that closes them:
 *
 * ```ts
 * await using lazies = Lazy.scope();
 * const getPage = lazies.async(() => loadPage());
 * ```
 */
export const Lazy = {
  /** Makes a scope. Close it with `await using`. */
  scope,
};
