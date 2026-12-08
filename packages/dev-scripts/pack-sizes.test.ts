// The size rule of the published npm packages (pack-sizes.ts).
import { createHash } from "node:crypto";

import { expect, test } from "vitest";

import { MAX_BYTES, type PackedFile, packProblems } from "./pack-sizes.ts";

/** A file of a tarball whose bytes are `content` (by default, its path: each file is different). */
const file = (path: string, bytes: number, content = path): PackedFile => ({
  path,
  bytes,
  sha256: createHash("sha256").update(content).digest("hex"),
});

test("a model, voice or music file in a package breaks the rule, at any size", () => {
  expect(
    packProblems([
      file("package/dist/aula-voice-62dc1918e2c0.avw", 34_099_104),
      file("package/dist/web/site/music/v0.1.0/pulse-0.wav", 1_720_364),
      file("package/dist/model.onnx", 10),
      file("package/dist/model.q8.gguf", 10),
    ]),
  ).toHaveLength(4);
});

test("a file over the limit breaks the rule, except the engine's large files", () => {
  expect(packProblems([file("package/dist/big.js", MAX_BYTES + 1)])).toEqual([
    `package/dist/big.js: ${String(MAX_BYTES + 1)} bytes, over ${String(MAX_BYTES)}`,
  ]);
  expect(
    packProblems([
      file("package/dist/generated/aula.core5.wasm", 8_480_844),
      file("package/dist/web/site/assets/esbuild-BaXVPFT2.wasm", 13_978_850),
      file("package/dist/generated/tagger.bin", 6_282_056),
      file("package/dist/src-Bdy09LOw.js.map", 7_004_570),
      file("package/dist/web/app/assets/phonon_tts_simd_bg-DvN6vjkD.wasm", 5_178_000),
      file("package/dist/small.js", MAX_BYTES),
    ]),
  ).toEqual([]);
  // Phonon's builds without SIMD are not shipped: no page loads them.
  expect(packProblems([file("package/dist/web/app/assets/phonon_tts_bg-CfLDEriB.wasm", 5_197_250)])).toHaveLength(1);
});

test("a file with the same bytes as another file of the package breaks the rule, at any size", () => {
  expect(
    packProblems([
      file("package/dist/src/generated/tagger.bin", 6_282_056, "tagger"),
      file("package/dist/web/app/assets/tagger-Ed1a2aQO.bin", 6_282_056, "tagger"),
      file("package/dist/web/app/isolation.js", 655, "isolation"),
      file("package/dist/web/site/isolation.js", 655, "isolation"),
      file("package/dist/web/site/assets/run-CxmyRUc9.js", 202_345),
    ]),
  ).toEqual([
    "package/dist/web/app/assets/tagger-Ed1a2aQO.bin: the same bytes as package/dist/src/generated/tagger.bin (ship each file one time)",
    "package/dist/web/site/isolation.js: the same bytes as package/dist/web/app/isolation.js (ship each file one time)",
  ]);
});
