// One Phonon cue computes the aula-voice layout once (#1365): with a fake Phonon model and a fake
// reference narrator that counts its `make` calls, one `tryTime` makes the reference speech once,
// and its `Timing.reference` is the reference's `tryTime`.
import { loadEngine, narrationScript } from "aula-engine";
import { expect, test } from "vitest";

import { languagePipe } from "../src/aula-voice.ts";
import { phononLanguage, phononNarrator, type PhononModel } from "../src/phonon.ts";
import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import { InMemoryRunStorage, runStorageCapabilities } from "../src/run-storage.ts";
import type { Speech } from "../src/tokens.ts";
import { KOKORO_VOCAB } from "../src/vocab.ts";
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

/** The cases of #1541: the written text, and the words of the spoken step in each language. */
const CASES: Record<"en" | "pt-BR" | "es-419", [string, string][]> = {
  en: [
    ["1,024", "one thousand twenty four"],
    ["3.5", "three point five"],
    ["$20", "twenty dollars"],
    ["12%", "twelve percent"],
    ["25°C", "twenty five degrees Celsius"],
    ["1 h", "one hour"],
  ],
  "pt-BR": [
    ["1.024", "mil e vinte e quatro"],
    ["3,5", "três vírgula cinco"],
    ["R$ 20", "vinte reais"],
    ["12%", "doze por cento"],
    ["02/12/2026", "dois de dezembro de dois mil e vinte e seis"],
    ["1 h", "uma hora"],
  ],
  "es-419": [
    ["1.024", "mil veinticuatro"],
    ["3,5", "tres coma cinco"],
    ["$ 20", "veinte pesos"],
    ["12%", "doce por ciento"],
    ["02/12/2026", "dos de diciembre de dos mil veintiséis"],
    ["1 h", "una hora"],
  ],
};

test("Phonon and aula-voice say the same words for each case of #1541 (no digit gets to a voice)", async () => {
  await loadEngine();
  for (const language of ["en", "pt-BR", "es-419"] as const) {
    const phonemize = languagePipe(language).phonemizer(new Set(KOKORO_VOCAB.keys()), {});
    for (const [written, said] of CASES[language]) {
      const theme = { narration: { lexicon: {}, paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 } };
      const cue = narrationScript({ titleParts: [{ text: written }], theme, language }, [])[0]?.[0];
      if (cue == null) throw new Error(`no title cue for ${written}`);
      // The text that the fake Phonon model gets.
      const heard: string[] = [];
      const model: PhononModel = {
        voice: () => Promise.resolve(0),
        sound: (_voice, sentence) => {
          heard.push(sentence);
          return Promise.resolve(new Float32Array(2400).fill(0.25));
        },
      };
      const speech: Speech = {
        samples: new Float32Array(4800).fill(0.25),
        sampleRate: 24_000,
        words: cue.words.map((word, i) => ({ text: word, start: i * 0.01, end: (i + 1) * 0.01 })),
        sentences: [0],
        spoken: cue.words.length,
      };
      const reference = speechNarrator(
        async () => ({ _tag: "Right" as const, right: speech }),
        async () => ({ _tag: "Right" as const, right: timingOf(speech) }),
      );
      const narrator = phononNarrator("phonon/hugh", voiceFile, model, () => reference);
      await narrator.speak(cue.words, { plain: cue.plain, sentences: cue.sentences, sentencePause: 0 });
      expect(heard, `${language} ${written}`).toEqual([`${said}.`]);
      expect(heard.join(" ")).not.toMatch(/\d/);
      // aula-voice phonemizes the words of the cue as the same words.
      expect(await phonemize(cue.words.join(" ")), `${language} ${written}`).toBe(await phonemize(`${said}.`));
    }
  }
});

/** The words and the text of a cue of two words: `word`, then "you.". */
const cue = (word: string) => [[word, "you."], { plain: [word, "you."], sentences: [0], sentencePause: 0 }] as const;

test("a Phonon speech has work.reference when the reference made its speech in the call, and none when the reference gave a kept speech (#1394)", async () => {
  let clock = 0;
  const now = (): number => clock;
  const reference = speechNarrator(
    async () => {
      clock += 100;
      return { _tag: "Right" as const, right: referenceSpeech };
    },
    async () => ({ _tag: "Right" as const, right: timingOf(referenceSpeech) }),
    now,
  );
  const model: PhononModel = {
    voice: () => Promise.resolve(0),
    sound: () => {
      clock += 1000;
      return Promise.resolve(new Float32Array(2400).fill(0.25));
    },
  };
  const narrator = phononNarrator("phonon/hugh", voiceFile, model, () => reference, now);
  // The first speech of each narrator loads its model: no measure.
  expect((await narrator.speak(...cue("Hi"))).work).toBeUndefined();
  // The call makes the reference speech: both measures.
  expect((await narrator.speak(...cue("Hello"))).work).toEqual({
    seconds: 1.1,
    reference: { work: 0.1, seconds: 0.2 },
  });
  // The reference speech of the cue is kept already: the Phonon speech has no reference.
  await reference.speak(...cue("Hey"));
  expect((await narrator.speak(...cue("Hey"))).work).toEqual({ seconds: 1 });
});
