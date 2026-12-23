// One Phonon cue computes the aula-voice layout once: with a fake Phonon model and a fake reference
// narrator that counts its `make` calls (each kept in the run's storage under its key), one
// `tryTime` makes the reference speech once, and its `Timing.reference` is the reference's
// `tryTime`.
import type { NarrationLanguage } from "@beff/aula";
import { videoRun } from "@beff/aula";
import {
  catalogVoice,
  getCatalogMemoized,
  getEngine,
  narrationScript,
  memoryStorage,
  type PinnedFile,
  type RunStorage,
} from "aula-engine";
import { expect, test } from "vitest";

import { getPhononNarratorMemoized, phononLanguage, type PhononModel } from "../src/phonon.ts";
import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import type { Narrator, Speech } from "../src/narrator.ts";
import { textTokens } from "../src/program.ts";
import { pageEngine } from "aula-engine/test";

/** The engine of the tests. */
const bag = await pageEngine();

const words = ["Hi", "you."];
const text = { plain: words, sentences: [0], sentencePause: 0 };

/** The speech of the fake reference: a flat sound with two word times. */
const referenceSpeech: Speech = {
  samples: new Float32Array(4800).fill(0.25),
  sampleRate: 24_000,
  seconds: 0.2,
  words: Uint32Array.of(0, 2400),
  sentences: Uint32Array.of(0),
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

/** The narrator of phonon/hugh speaking `language`, on the run storage `runStorage` that keeps the
 * fake `reference` as aula-voice of `language` and the fake `model` as the Phonon model. */
function hugh(
  runStorage: RunStorage,
  language: NarrationLanguage,
  reference: Narrator,
  model: PhononModel,
  weights: PinnedFile,
): Narrator {
  runStorage.set(`aula-voice-narrator:${getEngine(bag).site.defaultVoice(language)}:${language}`, reference);
  runStorage.set(`phonon-model:${weights.sha256}`, model);
  return getPhononNarratorMemoized(
    { ...bag, phonon: () => Promise.reject(new Error("the test loads no runtime")), runStorage },
    "phonon/hugh",
    language,
  );
}

test("one tryTime makes the reference speech once, and Timing.reference is its tryTime", async () => {
  await using _run = await videoRun(bag);
  const weights = catalogVoice(await getCatalogMemoized(bag), "phonon/hugh").files[0];
  if (weights == null) throw new Error("phonon/hugh has no weights");
  await using runStorage = memoryStorage();
  let makeCalls = 0;
  const reference = speechNarrator(
    async () => {
      makeCalls += 1;
      return { _tag: "Right" as const, right: referenceSpeech };
    },
    async () => ({ tag: "timing" as const, val: timingOf(referenceSpeech) }),
  );
  const sounds = { count: 0 };
  const narrator = hugh(runStorage, "en", reference, fakeModel(sounds), weights);
  const timed = await narrator.tryTime(words, text);
  expect(timed.tag).toBe("timing");
  if (timed.tag !== "timing") return;
  expect(makeCalls).toBe(1);
  expect(sounds.count).toBe(1);
  expect(timed.val.reference).toEqual(timingOf(referenceSpeech));
  // The same clock from the reference itself, and still one make.
  expect(await reference.tryTime(words, text)).toEqual({ tag: "timing", val: timed.val.reference });
  expect(makeCalls).toBe(1);
  // `speak` after `tryTime` reuses the Phonon speech and the reference speech.
  const spoken = await narrator.speak(words, text);
  expect(spoken.words).toHaveLength(words.length);
  expect(makeCalls).toBe(1);
  expect(sounds.count).toBe(1);
});

test("the runtime language is the voice tag's primary subtag, with `en` as the terminal", () => {
  expect(phononLanguage("en-GB")).toBe("en");
  expect(phononLanguage("en-US")).toBe("en");
  expect(phononLanguage("pt-BR")).toBe("pt");
  expect(phononLanguage("es-MX")).toBe("es");
  expect(phononLanguage("es-ES")).toBe("es");
  // A regional tag of a registered subtag needs no new branch, and a subtag with
  // no row takes the terminal.
  expect(phononLanguage("en-CA")).toBe("en");
  expect(phononLanguage("pt-PT")).toBe("pt");
  expect(phononLanguage("fr-FR")).toBe("en");
});

test("a reference no-speech is the Phonon tryTime, with no Phonon sound", async () => {
  await using _run = await videoRun(bag);
  const weights = catalogVoice(await getCatalogMemoized(bag), "phonon/hugh").files[0];
  if (weights == null) throw new Error("phonon/hugh has no weights");
  await using runStorage = memoryStorage();
  const reference = speechNarrator(
    async () => ({ _tag: "Left" as const, left: "no-spoken" as const }),
    async () => ({ tag: "no-speech" as const, val: "no-spoken" as const }),
  );
  const sounds = { count: 0 };
  const narrator = hugh(runStorage, "en", reference, fakeModel(sounds), weights);
  await expect(narrator.tryTime(["."], { plain: ["."], sentences: [0], sentencePause: 0 })).resolves.toEqual({
    tag: "no-speech",
    val: "no-spoken",
  });
  expect(sounds.count).toBe(0);
});

/** The cases of the spoken step: the written text, and the words of the spoken step in each language. */
const CASES: Record<"en" | "pt-br" | "es", [string, string][]> = {
  en: [
    ["1,024", "one thousand twenty four"],
    ["3.5", "three point five"],
    ["$20", "twenty dollars"],
    ["12%", "twelve percent"],
    ["25°C", "twenty five degrees Celsius"],
    ["1 h", "one hour"],
  ],
  "pt-br": [
    ["1.024", "mil e vinte e quatro"],
    ["3,5", "três vírgula cinco"],
    ["R$ 20", "vinte reais"],
    ["12%", "doze por cento"],
    ["02/12/2026", "dois de dezembro de dois mil e vinte e seis"],
    ["1 h", "uma hora"],
  ],
  es: [
    ["1.024", "mil veinticuatro"],
    ["3,5", "tres coma cinco"],
    ["$ 20", "veinte pesos"],
    ["12%", "doce por ciento"],
    ["02/12/2026", "dos de diciembre de dos mil veintiséis"],
    ["1 h", "una hora"],
  ],
};

test("Phonon and aula-voice say the same words for each case of the spoken step (no digit gets to a voice)", async () => {
  await using _run = await videoRun(bag);
  const weights = catalogVoice(await getCatalogMemoized(bag), "phonon/hugh").files[0];
  if (weights == null) throw new Error("phonon/hugh has no weights");
  for (const language of ["en", "pt-br", "es"] as const) {
    const tokens = textTokens(bag, {}, language);
    const phonemize = async (spoken: string): Promise<string[]> =>
      (await tokens(spoken)).map((batch) => batch.phonemes);
    for (const [written, said] of CASES[language]) {
      await using runStorage = memoryStorage();
      const theme = { narration: { lexicon: {}, paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 } };
      const cue = narrationScript(bag, { titleParts: [{ text: written }], theme, language }, [])[0]?.[0];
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
        seconds: 0.2,
        words: Uint32Array.from(cue.words, (_, i) => i * 240),
        sentences: Uint32Array.of(0),
        spoken: cue.words.length,
      };
      const reference = speechNarrator(
        async () => ({ _tag: "Right" as const, right: speech }),
        async () => ({ tag: "timing" as const, val: timingOf(speech) }),
      );
      const narrator = hugh(runStorage, language, reference, model, weights);
      await narrator.speak(cue.words, { plain: cue.plain, sentences: cue.sentences, sentencePause: 0 });
      expect(heard, `${language} ${written}`).toEqual([`${said}.`]);
      expect(heard.join(" ")).not.toMatch(/\d/);
      // aula-voice phonemizes the words of the cue as the same words.
      expect(await phonemize(cue.words.join(" ")), `${language} ${written}`).toEqual(await phonemize(`${said}.`));
    }
  }
});
