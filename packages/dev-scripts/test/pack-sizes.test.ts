// The size rule of the published npm packages (pack-sizes.ts).
import { createHash } from "node:crypto";

import { expect, test } from "vitest";

import { MAX_BYTES, type PackedFile, packProblems } from "../pack-sizes.ts";

/** A file of a tarball whose bytes are `content`: each file passes its path when its bytes differ only by name. */
const file = (path: string, bytes: number, content: string): PackedFile => ({
  path,
  bytes,
  sha256: createHash("sha256").update(content).digest("hex"),
});

test("a model, voice or music file in a package breaks the rule, at any size", () => {
  expect(
    packProblems([
      file("package/dist/aula-voice-62dc1918e2c0.avw", 34_099_104, "package/dist/aula-voice-62dc1918e2c0.avw"),
      file(
        "package/dist/web/site/music/v0.1.0/pulse-0.wav",
        1_720_364,
        "package/dist/web/site/music/v0.1.0/pulse-0.wav",
      ),
      file("package/dist/model.onnx", 10, "package/dist/model.onnx"),
      file("package/dist/model.q8.gguf", 10, "package/dist/model.q8.gguf"),
    ]),
  ).toHaveLength(4);
});

test("a file over the limit breaks the rule, except the engine's large files", () => {
  expect(packProblems([file("package/dist/big.js", MAX_BYTES + 1, "package/dist/big.js")])).toEqual([
    `package/dist/big.js: ${String(MAX_BYTES + 1)} bytes, over ${String(MAX_BYTES)}`,
  ]);
  expect(
    packProblems([
      file("package/dist/generated/aula.core5.wasm", 8_480_844, "package/dist/generated/aula.core5.wasm"),
      file("package/dist/generated/tagger.bin", 6_282_056, "package/dist/generated/tagger.bin"),
      file("package/dist/src-Bdy09LOw.js.map", 7_004_570, "package/dist/src-Bdy09LOw.js.map"),
      file(
        "package/dist/web/app/assets/phonon_tts_simd_bg-DvN6vjkD.wasm",
        5_178_000,
        "package/dist/web/app/assets/phonon_tts_simd_bg-DvN6vjkD.wasm",
      ),
      file("package/dist/small.js", MAX_BYTES, "package/dist/small.js"),
    ]),
  ).toEqual([]);
  // Phonon's builds without SIMD are not shipped: no page loads them.
  expect(
    packProblems([
      file(
        "package/dist/web/app/assets/phonon_tts_bg-CfLDEriB.wasm",
        5_197_250,
        "package/dist/web/app/assets/phonon_tts_bg-CfLDEriB.wasm",
      ),
    ]),
  ).toHaveLength(1);
});

test("a file with the same bytes as another file of the package breaks the rule, at any size", () => {
  expect(
    packProblems([
      file("package/dist/src/generated/tagger.bin", 6_282_056, "tagger"),
      file("package/dist/web/app/assets/tagger-Ed1a2aQO.bin", 6_282_056, "tagger"),
      file("package/dist/web/app/isolation.js", 655, "isolation"),
      file("package/dist/web/site/isolation.js", 655, "isolation"),
      file("package/dist/web/site/assets/run-CxmyRUc9.js", 202_345, "package/dist/web/site/assets/run-CxmyRUc9.js"),
    ]),
  ).toEqual([
    "package/dist/web/app/assets/tagger-Ed1a2aQO.bin: the same bytes as package/dist/src/generated/tagger.bin (ship each file one time)",
    "package/dist/web/site/isolation.js: the same bytes as package/dist/web/app/isolation.js (ship each file one time)",
  ]);
});

test("two license texts with the same bytes keep the rule", () => {
  expect(
    packProblems([
      file("package/dist/licenses/misaki-LICENSE.txt", 11_357, "Apache-2.0"),
      file("package/dist/licenses/phonon-tts-LICENSE-APACHE.txt", 11_357, "Apache-2.0"),
    ]),
  ).toEqual([]);
});
