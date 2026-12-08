// The objects of a message that the browser transport of the worker pool moves with
// `postMessage`, in place of a copy: the buffers of the typed arrays (the samples of a cue, the
// bytes of a scene), and the ports, canvases and bitmaps. A sender does not use them after it
// posts the message. A `SharedArrayBuffer` and a `WebAssembly.Module` are not moved: every worker
// reads the same one.

/** True when `value` is an instance of the global class `name`, where this thread has it (a
 * worker has no `HTMLCanvasElement`, Node has no `OffscreenCanvas`). */
function isA(value: object, kind: (abstract new (...args: never[]) => unknown) | undefined): boolean {
  return kind !== undefined && value instanceof kind;
}

/** The objects in `value` that a `postMessage` moves: each `ArrayBuffer` (also the whole buffer of
 * a typed array that covers it), and each `MessagePort`, `OffscreenCanvas` and `ImageBitmap`. A
 * typed array that is a part of a larger buffer is copied, so the rest of its buffer stays. */
export function transferables(value: unknown): Transferable[] {
  const found = new Set<Transferable>();
  const walk = (item: unknown): void => {
    if (typeof item !== "object" || item === null) return;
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
    if (
      isA(item, typeof MessagePort === "undefined" ? undefined : MessagePort) ||
      isA(item, typeof OffscreenCanvas === "undefined" ? undefined : OffscreenCanvas) ||
      isA(item, typeof ImageBitmap === "undefined" ? undefined : ImageBitmap)
    ) {
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- a port, a canvas or a bitmap: each is Transferable
      found.add(item as Transferable);
      return;
    }
    if (Array.isArray(item)) {
      for (const each of item) walk(each);
      return;
    }
    const proto: unknown = Object.getPrototypeOf(item);
    if (proto !== Object.prototype && proto !== null) return;
    for (const each of Object.values(item)) walk(each);
  };
  walk(value);
  return [...found];
}
