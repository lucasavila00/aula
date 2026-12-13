// The table of the voices (#934): each entry meets the rules that each voice must meet.
import { NARRATORS, nonCommercial, speaks, voices } from "@beff/aula-core";
import { expect, test } from "vitest";

import { VOICES, voiceFiles, voiceKey } from "./voices.ts";

test("the table has one entry for each voice, with its own id and the provider of its id", () => {
  expect(Object.keys(VOICES).toSorted()).toEqual([...voices].toSorted());
  for (const voice of voices) {
    expect(VOICES[voice].id).toBe(voice);
    expect(VOICES[voice].provider).toBe(NARRATORS[voice].provider);
    expect(voice.startsWith(`${VOICES[voice].provider}/`)).toBe(true);
  }
});

test("each voice is 24 kHz, with a language, a license and pinned files", () => {
  for (const voice of voices) {
    const entry = VOICES[voice];
    expect(entry.sampleRate).toBe(24_000);
    expect(["en-GB", "en-US", "pt-BR"]).toContain(entry.language);
    expect(entry.card.license).not.toBe("");
    expect(entry.card.source).toMatch(/^https:\/\//);
    expect(entry.files.length).toBeGreaterThan(0);
    for (const file of entry.files) {
      expect(file.url).toMatch(/^https:\/\//);
      expect(file.bytes).toBeGreaterThan(0);
      expect(file.sha256).toMatch(/^[0-9a-f]{64}$/);
    }
  }
});

test("the key of a voice has its id and its pins, and each voice has its own key", () => {
  const keys = voices.map((voice) => voiceKey(voice, "en"));
  expect(new Set(keys).size).toBe(voices.length);
  for (const voice of voices) {
    expect(voiceKey(voice, "en").startsWith(`${voice}:`)).toBe(true);
    for (const file of VOICES[voice].files) expect(voiceKey(voice, "en")).toContain(file.sha256.slice(0, 12));
  }
});

test("aula/aula speaking pt-BR has the pt-BR weights, its host and its own key", () => {
  const files = voiceFiles("aula/aula", "pt-BR");
  expect(files).toHaveLength(1);
  expect(files[0]?.sha256).toBe("6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea");
  expect(files[0]?.path).toBe("6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea/aula-voice.avw");
  expect(files[0]?.url).toBe(
    "https://lucasavila00.github.io/aula-voice/models/aula-voice-pt-br/6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea/aula-voice.avw",
  );
  expect(voiceKey("aula/aula", "pt-BR")).not.toBe(voiceKey("aula/aula", "en"));
  expect(voiceKey("aula/aula", "pt-BR")).toContain("6d322126e41c");
  // English does not change.
  expect(voiceFiles("aula/aula", "en")[0]?.sha256).toBe(VOICES["aula/aula"].files[0]?.sha256);
});

test("the pt-BR Phonon voices run Phonon 40M pt, CC BY-NC 4.0, and speak only pt-BR (#1438)", () => {
  const portuguese = voices.filter((voice) => VOICES[voice].language === "pt-BR");
  expect(portuguese).toHaveLength(12);
  expect(portuguese).toContain("phonon/manuela-lu");
  expect(portuguese).toContain("phonon/debora");
  for (const voice of portuguese) {
    expect(VOICES[voice].card.name.startsWith("Phonon 40M, voice ")).toBe(true);
    expect(VOICES[voice].card.license).toBe("CC-BY-NC-4.0");
    expect(VOICES[voice].files[0]?.sha256).toBe("e1ab3d6a1a6835ab73ac1fc1b326c9a8238292c101d2050296413ab30dba7681");
    expect(NARRATORS[voice].license).toBe("CC-BY-NC-4.0");
    expect(nonCommercial(voice)).toBe(true);
    expect(speaks(voice, "pt-BR")).toBe(true);
    expect(speaks(voice, "en")).toBe(false);
  }
  // English does not change: every English voice is Apache-2.0 and speaks only English.
  for (const voice of voices.filter((each) => VOICES[each].language !== "pt-BR")) {
    expect(nonCommercial(voice)).toBe(false);
    expect(VOICES[voice].card.license).toBe("Apache-2.0");
    expect(speaks(voice, "en")).toBe(true);
    expect(speaks(voice, "pt-BR")).toBe(voice === "aula/aula");
  }
});
