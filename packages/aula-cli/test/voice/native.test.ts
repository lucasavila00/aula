// The voice of the aula program, in native code, against that of a page, in WebAssembly. The kernels of the two add in
// another order, so the samples are not equal: a sentence has the same number of samples, and audio within `GATES`.
// The page speaks what `aula build` saved for it (`PreparedVoice`): the build measured the speech, so the number of samples
// of each sentence is exact.
import { PreparedVoice } from "@beff/aula-voice/prepared";
import type { NarrationLanguage } from "aula-engine";
import { pageEngine, voiceWeights } from "aula-engine/test";
import { expect, test } from "vitest";

import { programSpeech, savedSentences, spokenList } from "../support/program-voice.ts";
import { GATES, medianFrameSnr, wholeSnr } from "./distance.ts";
import { logMelDifference } from "./mel.ts";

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
  { tags: ["program"], timeout: 30_000 },
  async (language) => {
    const tested = await pageEngine();
    const sentences = TEXTS[language].map((plain) => ({ words: plain.split(" "), plain, ipa: [] }));
    const cues = sentences.map(({ words }) => ({ words, plain: words, sentences: [0] }));
    const speak = await programSpeech(language, cues);
    const saved = await savedSentences(language, TEXTS[language]);
    const voice = await PreparedVoice.load((url) => tested.assets.wasm(url), await voiceWeights(language));
    for (const [index, one] of saved.entries()) {
      const sentence = sentences[index];
      if (sentence == null) throw new Error("a saved sentence that the test did not write");
      const native = await speak(sentence);
      const spoken = voice.speak(spokenList(one, one.sound));
      expect([spoken.length, native.samples.length]).toEqual([one.samples, one.samples]);
      // Both as a stored speech: its samples have 16 bits, and that rounding is most of what a silent margin has. The
      // speech has 48,000 samples a second, and each second one is sufficient: a voice at 24 kHz made only these.
      const ours = native.samples.filter((_, i) => i % 2 === 0);
      const theirs = spoken.filter((_, i) => i % 2 === 0).map((sample) => Math.round(sample * 32_767) / 32_767);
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
