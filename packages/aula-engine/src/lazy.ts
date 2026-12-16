// The one lazy load of aula-engine: a value made on its first use, one time for each key.

/** `make` of a key on the first call with that key; each later call with the key gives the same
 * promise (a rejection too). */
export function lazyKeyed<K, V>(make: (key: K) => Promise<V>): (key: K) => Promise<V> {
  const made = new Map<K, Promise<V>>();
  return (key) => {
    let value = made.get(key);
    if (value == null) {
      value = make(key);
      made.set(key, value);
    }
    return value;
  };
}
