import { statSync } from "node:fs";
import { createRequire } from "node:module";

import { expect, test } from "vitest";

import { ORT_WASM_BYTES } from "./ort-wasm.ts";

test("the pinned size of the ONNX Runtime wasm is the size of the installed file", () => {
  const file = createRequire(import.meta.url).resolve("onnxruntime-web/ort-wasm-simd-threaded.wasm");
  expect(statSync(file).size).toBe(ORT_WASM_BYTES);
});
