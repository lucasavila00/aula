// The size rule of the published npm packages (pack-sizes.ts).
import { expect, test } from "vitest";

import { MAX_BYTES, packProblems } from "./pack-sizes.ts";

test("a model, voice or music file in a package breaks the rule, at any size", () => {
  expect(
    packProblems([
      { path: "package/dist/aula-voice-62dc1918e2c0.avw", bytes: 34_099_104 },
      { path: "package/dist/web/site/music/v0.1.0/pulse-0.wav", bytes: 1_720_364 },
      { path: "package/dist/model.onnx", bytes: 10 },
    ]),
  ).toHaveLength(3);
});

test("a file over the limit breaks the rule, except the engine's large files", () => {
  expect(packProblems([{ path: "package/dist/big.js", bytes: MAX_BYTES + 1 }])).toEqual([
    `package/dist/big.js: ${String(MAX_BYTES + 1)} bytes, over ${String(MAX_BYTES)}`,
  ]);
  expect(
    packProblems([
      { path: "package/dist/generated/aula.core5.wasm", bytes: 8_480_844 },
      { path: "package/dist/web/site/assets/aula.core5-DuZfWc8h.wasm", bytes: 8_480_844 },
      { path: "package/dist/web/site/assets/esbuild-BaXVPFT2.wasm", bytes: 13_978_850 },
      { path: "package/dist/generated/tagger.bin", bytes: 6_282_056 },
      { path: "package/dist/src-Bdy09LOw.js.map", bytes: 7_004_570 },
      { path: "package/dist/small.js", bytes: MAX_BYTES },
    ]),
  ).toEqual([]);
});
