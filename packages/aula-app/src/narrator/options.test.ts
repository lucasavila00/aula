import { expect, test } from "vitest";

import { narratorsOf } from "./options.ts";

test("aula web prefers the narrator of its server; the Pages build prefers tiny-voca", () => {
  expect(narratorsOf(true).map((option) => option.key)).toEqual(["kokoro-server", "kokoro-webgpu", "tiny-voca-m2"]);
  expect(narratorsOf(false).map((option) => option.key)).toEqual(["tiny-voca-m2", "kokoro-webgpu"]);
});
