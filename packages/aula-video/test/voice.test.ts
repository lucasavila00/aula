import { expect, test } from "vitest";

import { effectiveVoice } from "../src/voice.ts";

test("the player's voice: the picked voice, else the project's", () => {
  expect(effectiveVoice("phonon/hugh", { picked: null }, "en")).toBe("phonon/hugh");
  expect(effectiveVoice("phonon/hugh", { picked: "phonon/maeve" }, "en")).toBe("phonon/maeve");
  expect(effectiveVoice("aula/aula", { picked: null }, "en")).toBe("aula/aula");
});
