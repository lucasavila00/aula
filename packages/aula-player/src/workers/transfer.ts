// The objects of a message that `postMessage` moves to or from a worker, in place of a copy.

/** The objects in `value` that a `postMessage` moves: each `ArrayBuffer`
 * (also the whole buffer of a typed array that covers it), and each `MessagePort`,
 * `OffscreenCanvas` and `ImageBitmap` (by constructor name, where this thread has the class).
 * A sender does not use them after it posts the message. */
export function transferables(value: unknown): Transferable[] {
  const found = new Set<object>();
  const seen = new Set<object>();
  const walk = (item: unknown): void => {
    if (typeof item !== "object" || item == null || seen.has(item)) return;
    seen.add(item);
    if (item instanceof ArrayBuffer) {
      found.add(item);
      return;
    }
    if (ArrayBuffer.isView(item)) {
      const { buffer } = item;
      if (buffer instanceof ArrayBuffer && item.byteOffset === 0 && item.byteLength === buffer.byteLength)
        found.add(buffer);
      return;
    }
    const proto: unknown = Object.getPrototypeOf(item);
    for (let up: unknown = proto; typeof up === "object" && up != null; up = Object.getPrototypeOf(up)) {
      const ctor: unknown = Reflect.get(up, "constructor");
      const name = typeof ctor === "function" ? Reflect.get(ctor, "name") : undefined;
      if (name === "MessagePort" || name === "OffscreenCanvas" || name === "ImageBitmap") {
        found.add(item);
        return;
      }
    }
    if (Array.isArray(item)) {
      for (const each of item) walk(each);
      return;
    }
    if (proto !== Object.prototype && proto != null) return;
    for (const each of Object.values(item)) walk(each);
  };
  walk(value);
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- it finds only ArrayBuffers, ports, canvases and bitmaps: each is Transferable
  return [...found] as Transferable[];
}
