// Picking named fields of an object: the exact shape a boundary needs (a serialized
// message, a parity report, a stored subset), without copying field by field at the call
// site. Internal objects that no boundary reads should be used as they are instead.

/** The fields `keys` of `source`, in the order of `keys`. */
export function pick<T extends object, K extends keyof T>(source: T, keys: readonly K[]): Pick<T, K>;
export function pick(source: object, keys: readonly string[]): unknown {
  const picked: Record<string, unknown> = {};
  for (const key of keys) {
    const value: unknown = Reflect.get(source, key);
    picked[key] = value;
  }
  return picked;
}
