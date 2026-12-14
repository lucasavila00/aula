import { expect, test } from "vitest";

import { effectiveVoice } from "../src/voice.ts";

test("the player's voice: the picked voice, else the project's", () => {
  expect(effectiveVoice("phonon/hugh", { picked: null }, "en")).toBe("phonon/hugh");
  expect(effectiveVoice("phonon/hugh", { picked: "phonon/maeve" }, "en")).toBe("phonon/maeve");
  expect(effectiveVoice("aula/aula", { picked: null }, "en")).toBe("aula/aula");
});

test("a picked voice that does not speak the language of the video throws (#1528)", () => {
  expect(() => effectiveVoice("aula/aula", { picked: "phonon/hugh" }, "pt-BR")).toThrow(
    "the picked voice phonon/hugh cannot speak a pt-BR video",
  );
  expect(effectiveVoice("phonon/hugh", { picked: "aula/aula" }, "pt-BR")).toBe("aula/aula");
});
