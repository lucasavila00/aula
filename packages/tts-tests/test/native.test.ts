// The voice of the aula program, in native code, against that of a page, in WebAssembly. The kernels of the two add in
// another order, so the samples are not equal: a sentence has the same number of samples, and audio within `GATES`.
// The page speaks what `aula build` saved for it (`BrowserVoice`): the build measured the speech, so the number of samples
// of each sentence is exact.
import { getEngine, type NarrationLanguage } from "aula-engine";
import { BrowserVoice } from "aula-engine/browser-voice";
import { pageEngine } from "aula-engine/test";
import { expect, test } from "vitest";

import { sharedStorage, voiceBag } from "../../dev-scripts/assets.ts";
import { programSpeech, savedSentences } from "../../dev-scripts/test/program-voice.ts";
import { GATES, medianFrameSnr, wholeSnr } from "../src/distance.ts";
import { logMelDifference } from "../src/mel.ts";

const TEXTS = {
  en: [
    "One request, three layers.",
    "Why does the move wait until the first word of its paragraph, and not start before?",
  ],
  "pt-BR": ["Por que a jogada espera a primeira palavra da sua frase?"],
  es: ["¿Por qué espera la jugada a la primera palabra de su frase?"],
} as const satisfies Record<NarrationLanguage, readonly string[]>;

test.for(["en", "pt-BR", "es"] as const)(
  "%s: the program speaks as a page does",
  { tags: ["program"], timeout: 240_000 },
  async (language) => {
    const tested = await pageEngine();
    const { site, tts } = getEngine(tested);
    const sentences = TEXTS[language].map((plain) => ({ words: plain.split(" "), plain }));
    const cues = sentences.map(({ words }) => ({ words, plain: words, sentences: Uint32Array.of(0) }));
    const speak = await programSpeech(tested, language, cues);
    const saved = await savedSentences(tested, language, TEXTS[language]);
    const capabilities = voiceBag(sharedStorage);
    const file = site.voiceFiles(language)[0];
    const weights = file == null ? null : await capabilities.assets.hosted(file);
    if (weights?._tag !== "Right") throw new Error(`no weight file of ${language}`);
    const voice = await BrowserVoice.load(capabilities, weights.right);
    for (const [index, { samples, sound, tokens, frames }] of saved.entries()) {
      const sentence = sentences[index];
      if (sentence == null) throw new Error("a saved sentence that the test did not write");
      const native = await speak(sentence);
      const spoken = voice.speak(Uint32Array.from([...sound, ...tokens, ...frames]));
      expect([spoken.length, native.samples.length]).toEqual([samples, samples]);
      // Both as a stored speech: its samples have 16 bits, and that rounding is most of what a silent margin has.
      const page = tts.readSpeech(tts.speechBytes({ samples: spoken, words: native.words }));
      const [ours, theirs] = [Float32Array.from(native.samples), Float32Array.from(page.samples)];
      const median = medianFrameSnr(ours, theirs);
      const whole = wholeSnr(ours, theirs);
      const mel = logMelDifference(ours, theirs);
      console.log(
        `${language}, ${String(ours.length)} samples: median frame SNR ${median.toFixed(1)} dB, whole SNR ${whole.toFixed(1)} dB, log-mel ${mel.mean.toFixed(3)} / p99 ${mel.p99.toFixed(3)} dB`,
      );
      expect(median).toBeGreaterThanOrEqual(GATES.medianFrameSnr);
      expect(whole).toBeGreaterThanOrEqual(GATES.wholeSnr);
      expect(mel.mean).toBeLessThanOrEqual(GATES.logMelMean);
      expect(mel.p99).toBeLessThanOrEqual(GATES.logMelP99);
    }
  },
);
