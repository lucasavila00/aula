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
// A scope is local: its owner opens it for values of a shorter lifetime than the run, and a helper
// gets the lazy, not the scope. It is never in a bag: the values of the run are in `runStorage`
// (run-storage.ts).

/** The lazies of one scope. Close it with `await using`. */
export interface LazyScope extends AsyncDisposable {
  /** One promise, made on the first call. */
  async<T>(make: () => Promise<T>): () => Promise<T>;
  /** One promise for each key: a `string`, a `number` or a `symbol`. */
  keyed<Key extends PropertyKey, T>(make: (key: Key) => Promise<T>): (key: Key) => Promise<T>;
  /** One value, made on the first call. */
  sync<T>(make: () => T): () => T;
}

type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: unknown };

const usedAfterClose = (): Error => new Error("Lazy value used after its scope closed");

/** Closes `value` with its `[Symbol.asyncDispose]`, or its `[Symbol.dispose]`. A value with none stays as it is. */
async function closeValue(value: unknown): Promise<void> {
  if ((typeof value !== "object" && typeof value !== "function") || value == null) return;
  const closable: Partial<AsyncDisposable & Disposable> = value;
  const asyncDispose = closable[Symbol.asyncDispose];
  const dispose = closable[Symbol.dispose];
  if (typeof asyncDispose === "function") await asyncDispose.call(value);
  else if (typeof dispose === "function") dispose.call(value);
}

/** Closes each of `values`, last first, also after one fails. Then throws the error, or an `AggregateError` with the
 * message `many` when there are more. */
export async function closeValues(values: readonly unknown[], many: string): Promise<void> {
  const errors: unknown[] = [];
  for (const value of values.toReversed()) {
    try {
      await closeValue(value);
    } catch (error) {
      errors.push(error);
    }
  }
  const [first] = errors;
  if (errors.length === 1) throw first;
  if (errors.length > 1) throw new AggregateError(errors, many);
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
  const keepWhenMade = async (promise: Promise<unknown>): Promise<void> => {
    try {
      made.push(await promise);
    } catch {
      return;
    }
  };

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
        } catch (error) {
          result = { ok: false, error };
        }
        results.set(0, result);
      }
      if (!result.ok) throw result.error;
      return result.value;
    };
  }

  async function close(): Promise<void> {
    await Promise.all(making);
    const values = made;
    made = [];
    making = [];
    for (const map of caches) map.clear();
    caches = [];
    await closeValues(values, "Many lazy values failed to close");
  }

  return {
    async: <T>(make: () => Promise<T>) => {
      const get = keyed<0, T>(make);
      return () => get(0);
    },
    keyed,
    sync,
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
