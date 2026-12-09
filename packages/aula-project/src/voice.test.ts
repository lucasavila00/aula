import { expect, test } from "vitest";

import { effectiveVoice } from "./voice.ts";

const all = ["aula-voice", "phonon/maeve", "phonon/hugh"] as const;

test("the player's voice: the forced voice, then the project's, and aula-voice when the page cannot run it", () => {
  expect(effectiveVoice("phonon/hugh", { forced: null, runnable: all })).toBe("phonon/hugh");
  expect(effectiveVoice("phonon/hugh", { forced: "phonon/maeve", runnable: all })).toBe("phonon/maeve");
  expect(effectiveVoice("phonon/hugh", { forced: null, runnable: ["aula-voice"] })).toBe("aula-voice");
});
