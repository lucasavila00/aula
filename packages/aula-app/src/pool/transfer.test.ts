import { expect, test } from "vitest";

import { transferables } from "./transfer.ts";

test("a message moves the whole buffers of its typed arrays, and copies a part of a buffer", () => {
  const samples = new Float32Array(4);
  const bytes = new ArrayBuffer(8);
  const part = new Uint8Array(new ArrayBuffer(16), 4, 4);
  const message = { kind: "result", value: { samples, list: [bytes, part], words: ["a"] } };
  expect(transferables(message)).toEqual([samples.buffer, bytes]);
});

test("a shared buffer is not moved", () => {
  const shared = new Uint8Array(new SharedArrayBuffer(8));
  expect(transferables({ shared, again: shared.buffer })).toEqual([]);
});

test("a buffer named two times is moved one time", () => {
  const samples = new Float32Array(2);
  expect(transferables([samples, samples, samples.buffer])).toEqual([samples.buffer]);
});
