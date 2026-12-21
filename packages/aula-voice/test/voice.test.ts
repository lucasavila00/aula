import { expect, test } from "vitest";

import { effectiveVoice } from "../src/voice.ts";

test("the player's voice: the picked voice, else the project's", () => {
  expect(effectiveVoice("phonon/hugh", { picked: null })).toBe("phonon/hugh");
  expect(effectiveVoice("phonon/hugh", { picked: "phonon/maeve" })).toBe("phonon/maeve");
  expect(effectiveVoice("aula/george", { picked: null })).toBe("aula/george");
});
