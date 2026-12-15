// One Phonon cue computes the aula-voice layout once (#1365): with a fake Phonon model and a fake
// reference narrator that counts its `make` calls, one `tryTime` makes the reference speech once,
// and its `Timing.reference` is the reference's `tryTime`.
import { expect, test } from "vitest";

import { phononLanguage, phononNarrator, type PhononModel } from "../src/phonon.ts";
import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import { InMemoryRunStorage, runStorageCapabilities } from "../src/run-storage.ts";
import type { Speech } from "../src/tokens.ts";
import { VOICES } from "../src/voices.ts";

const storage = runStorageCapabilities(new InMemoryRunStorage());

const words = ["Hi", "you."];
const text = { plain: words, sentences: [0], sentencePause: 0 };

/** The speech of the fake reference: a flat sound with two word times. */
const referenceSpeech: Speech = {
  samples: new Float32Array(4800).fill(0.25),
  sampleRate: 24_000,
  words: [
    { text: "Hi", start: 0, end: 0.1 },
    { text: "you.", start: 0.1, end: 0.2 },
  ],
  sentences: [0],
  spoken: 2,
};

/** A fake Phonon model: each sentence is a shorter flat sound. `sounds` counts its calls. */
function fakeModel(sounds: { count: number }): PhononModel {
  return {
    voice: () => Promise.resolve(0),
    sound: () => {
      sounds.count += 1;
      return Promise.resolve(new Float32Array(2400).fill(0.25));
    },
  };
}

const voiceFile = VOICES["phonon/hugh"].files[3];
if (voiceFile == null) throw new Error("phonon/hugh has no voice file");

test("one tryTime makes the reference speech once, and Timing.reference is its tryTime", async () => {
  let makeCalls = 0;
  const reference = speechNarrator(
    async () => {
      makeCalls += 1;
      return { _tag: "Right" as const, right: referenceSpeech };
    },
    async () => ({ _tag: "Right" as const, right: timingOf(referenceSpeech) }),
  );
  const sounds = { count: 0 };
  const narrator = phononNarrator("phonon/hugh", voiceFile, fakeModel(sounds), () => reference);
  const timed = await narrator.tryTime(storage, words, text);
  expect(timed._tag).toBe("Right");
  if (timed._tag !== "Right") return;
  expect(makeCalls).toBe(1);
  expect(sounds.count).toBe(1);
  expect(timed.right.reference).toEqual(timingOf(referenceSpeech));
  // The same clock from the reference itself, and still one make.
  expect(await reference.tryTime(storage, words, text)).toEqual({ _tag: "Right", right: timed.right.reference });
  expect(makeCalls).toBe(1);
  // `speak` after `tryTime` reuses the Phonon speech and the reference speech.
  const spoken = await narrator.speak(words, text);
  expect(spoken.words.map((word) => word.text)).toEqual(words);
  expect(makeCalls).toBe(1);
  expect(sounds.count).toBe(1);
});

test("the runtime language is the voice tag's primary subtag, with `en` as the terminal (#1438)", () => {
  expect(phononLanguage("en-GB")).toBe("en");
  expect(phononLanguage("en-US")).toBe("en");
  expect(phononLanguage("pt-BR")).toBe("pt");
  expect(phononLanguage("es-MX")).toBe("es");
  expect(phononLanguage("es-ES")).toBe("es");
  // Past the type, a regional tag of a registered subtag needs no new branch, and a subtag with
  // no row takes the terminal.
  type VoiceLanguage = Parameters<typeof phononLanguage>[0];
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion -- tags past the type on purpose: the subtag lookup's fallback is what is pinned
  const tag = (value: string): VoiceLanguage => value as unknown as VoiceLanguage;
  expect(phononLanguage(tag("en-CA"))).toBe("en");
  expect(phononLanguage(tag("pt-PT"))).toBe("pt");
  expect(phononLanguage(tag("fr-FR"))).toBe("en");
});

test("a reference Left is the Phonon tryTime, with no Phonon sound", async () => {
  const reference = speechNarrator(
    async () => ({ _tag: "Left" as const, left: "no-spoken" as const }),
    async () => ({ _tag: "Left" as const, left: "no-spoken" as const }),
  );
  const sounds = { count: 0 };
  const narrator = phononNarrator("phonon/hugh", voiceFile, fakeModel(sounds), () => reference);
  await expect(narrator.tryTime(storage, ["."], { plain: ["."], sentences: [0], sentencePause: 0 })).resolves.toEqual({
    _tag: "Left",
    left: "no-spoken",
  });
  expect(sounds.count).toBe(0);
});
