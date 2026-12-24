// The Phonon narrator on a fake runtime (the capability `phonon`): its model makes a flat sound for
// each sentence and records the text. The files are the pinned ones, and the reference is the default
// aula voice of the language. The predicted time of a Phonon voice is the time of its reference.
import { videoRun } from "@beff/aula";
import { getEngine, memoryStorage, narrationScript, type RunStorage } from "aula-engine";
import { pageEngine } from "aula-engine/test";
import { expect, test } from "vitest";

import { cueSpeech } from "../src/cue.ts";
import { getPhononNarratorMemoized, phononLanguage, type PhononRuntime } from "../src/phonon.ts";
import { textTokens } from "../src/program.ts";
import { getAulaVoiceNarratorMemoized } from "../src/speech-narrator.ts";

/** The engine of the tests. */
const tested = await pageEngine();

/** A fake Phonon runtime: its model gives one flat frame for each sentence, and adds the text of the
 * sentence to `heard`. */
function fakeRuntime(heard: string[]): PhononRuntime {
  return {
    Model: {
      load: () => {
        let chunks = 0;
        let frames = 0;
        return Promise.resolve({
          add_voice: () => 0,
          start_generation: (_voice, sentence) => {
            heard.push(sentence);
            chunks = 1;
            return chunks;
          },
          next_chunk: () => {
            if (chunks === 0) return undefined;
            chunks -= 1;
            frames = 1;
            return 1;
          },
          generation_step: () => {
            if (frames === 0) return Promise.resolve(undefined);
            frames -= 1;
            return Promise.resolve(new Float32Array(2400).fill(0.25));
          },
        });
      },
    },
  };
}

/** The bag of a test, with the values of its run in `runStorage`: the fake runtime adds each sentence
 * that it speaks to `heard`. */
const bagOf = (runStorage: RunStorage, heard: string[]) => ({
  ...tested,
  phonon: () => Promise.resolve(fakeRuntime(heard)),
  runStorage,
});

test(
  "a Phonon voice speaks a sentence once, and its time is the time of its reference",
  { timeout: 60_000 },
  async () => {
    await using _run = await videoRun(tested);
    await using runStorage = memoryStorage();
    const heard: string[] = [];
    const bag = bagOf(runStorage, heard);
    const narrator = getPhononNarratorMemoized(bag, "phonon/hugh", "en");
    const sentence = { words: ["Hi", "you."], plain: "Hi you." };
    const reference = getAulaVoiceNarratorMemoized(bag, getEngine(tested).site.defaultVoice("en"), "en");
    expect(await narrator.predict(sentence)).toEqual(await reference.predict(sentence));
    expect(heard).toEqual([]);
    const spoken = await narrator.speak(sentence);
    expect(spoken.words).toHaveLength(sentence.words.length);
    await narrator.speak(sentence);
    expect(heard).toEqual(["Hi you."]);
  },
);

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

test(
  "Phonon and aula-voice say the same words for each case of the spoken step (no digit gets to a voice)",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(tested);
    await using runStorage = memoryStorage();
    // The text that the fake Phonon model gets.
    const heard: string[] = [];
    const bag = bagOf(runStorage, heard);
    for (const language of ["en", "pt-br", "es"] as const) {
      const tokens = textTokens(tested, {}, language);
      const phonemize = async (spoken: string): Promise<string[]> =>
        (await tokens(spoken)).map((batch) => batch.phonemes);
      const narrator = getPhononNarratorMemoized(bag, "phonon/hugh", language);
      for (const [written, said] of CASES[language]) {
        const theme = { narration: { lexicon: {}, paragraphPauseSeconds: 1, sentencePauseSeconds: 0.5 } };
        const cue = narrationScript(tested, { titleParts: [{ text: written }], theme, language }, [])[0]?.[0];
        if (cue == null) throw new Error(`no title cue for ${written}`);
        heard.length = 0;
        await cueSpeech(tested, cue, (sentence) => narrator.speak(sentence));
        expect(heard, `${language} ${written}`).toEqual([`${said}.`]);
        expect(heard.join(" ")).not.toMatch(/\d/);
        // aula-voice phonemizes the words of the cue as the same words.
        expect(await phonemize(cue.words.join(" ")), `${language} ${written}`).toEqual(await phonemize(`${said}.`));
      }
    }
  },
);
