// The AVW2 header of a weight file (src/format.ts): Beff validates the header JSON (outside
// data), each tensor entry included, and a malformed header's error is built from Beff's errors.
import { expect, test } from "vitest";

import { readHeader } from "../src/format.ts";

/** A weight file whose header JSON is `header` (no tensor data follows it). */
function weightFile(header: unknown): ArrayBuffer {
  const text = new TextEncoder().encode(JSON.stringify(header));
  const file = new ArrayBuffer(8 + text.length);
  new Uint8Array(file).set(new TextEncoder().encode("AVW2"));
  new DataView(file).setUint32(4, text.length, true);
  new Uint8Array(file).set(text, 8);
  return file;
}

const HEADER = {
  kind: "student",
  config: { vocab: 2, voices: 1, channels: 192, head_blocks: 8 },
  student_config: { head: "convnext-src" },
  tensors: [["model.tokens.weight", [2, 192], "f32"]],
};

test("a well-formed header is read", () => {
  const { header, data } = readHeader(weightFile(HEADER));
  expect(header.kind).toBe("student");
  expect(header.config.vocab).toBe(2);
  expect(header.tensors).toEqual([["model.tokens.weight", [2, 192], "f32"]]);
  expect(data % 16).toBe(0);
});

test("a malformed header is an error from the parser, with the path", () => {
  expect(() => readHeader(weightFile({ ...HEADER, tensors: [["model.tokens.weight", [2, 192], "f64"]] }))).toThrow(
    'the header of the weight file is not a header: tensors[0][2]: expected "f32"',
  );
  expect(() => readHeader(weightFile({ ...HEADER, tensors: "model.tokens.weight" }))).toThrow(
    "the header of the weight file is not a header: tensors: expected array",
  );
  expect(() => readHeader(weightFile({ tensors: [] }))).toThrow(
    "the header of the weight file is not a header: config: expected object",
  );
});
