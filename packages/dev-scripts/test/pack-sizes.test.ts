// The rule of the files of the published npm packages (pack-sizes.ts).
import { expect, test } from "vitest";

import { type PackedFile, packProblems } from "../pack-sizes.ts";

/** A file of a tarball: its path and its size. */
const file = (path: string, bytes: number): PackedFile => ({ path, bytes });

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
