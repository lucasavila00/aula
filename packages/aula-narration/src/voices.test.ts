// The table of the voices (#934): each entry meets the rules that each voice must meet.
import { NARRATORS, voices } from "@beff/aula-core";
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
    expect(["en-GB", "en-US"]).toContain(entry.language);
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
  const keys = voices.map((voice) => voiceKey(voice));
  expect(new Set(keys).size).toBe(voices.length);
  for (const voice of voices) {
    expect(voiceKey(voice).startsWith(`${voice}:`)).toBe(true);
    for (const file of VOICES[voice].files) expect(voiceKey(voice)).toContain(file.sha256.slice(0, 12));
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
  expect(voiceKey("aula/aula", "pt-BR")).not.toBe(voiceKey("aula/aula"));
  expect(voiceKey("aula/aula", "pt-BR")).toContain("6d322126e41c");
  // English does not change.
  expect(voiceFiles("aula/aula")[0]?.sha256).toBe(VOICES["aula/aula"].files[0]?.sha256);
});
