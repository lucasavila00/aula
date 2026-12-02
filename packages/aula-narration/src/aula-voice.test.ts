import { describe, expect, test } from "vitest";

import { type AulaVoiceModel, aulaVoiceId, MAX_TOKENS, speakAulaVoice, timeAulaVoice } from "./aula-voice.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** A fake misaki: the text itself, lower case, as its phonemes. */
const phonemize = (text: string): Promise<string> => Promise.resolve(text.toLowerCase());

/** A fake model: each pad token lasts 5 frames of 300 samples, each other token 1. Its audio is
 * 0.5 in the pads and 0.25 in the speech. It keeps the ids of each call. */
function fakeModel(): AulaVoiceModel & { calls: number[][] } {
  const calls: number[][] = [];
  const durations = (ids: readonly number[]): number[] => ids.map((id) => (id === 0 ? 5 : 1));
  return {
    calls,
    speak: (ids) => {
      calls.push([...ids]);
      const frames = durations(ids);
      const audio = new Float32Array(frames.reduce((a, b) => a + b, 0) * 300);
      let at = 0;
      for (const [i, n] of frames.entries()) {
        audio.fill(ids[i] === 0 ? 0.5 : 0.25, at, at + n * 300);
        at += n * 300;
      }
      return { audio, durations: frames };
    },
    durations: (ids) => {
      calls.push([...ids]);
      return durations(ids);
    },
  };
}

describe("aula-voice", () => {
  test("each call has the pad token at both ends, and the pads are cut from the speech", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, "Hi you.", 1);
    const id = (phoneme: string): number => KOKORO_VOCAB.get(phoneme) ?? -1;
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 7 tokens of 1 frame: no pad audio is left.
    expect(speech.samples.length).toBe(7 * 300);
    expect(speech.samples.every((sample) => sample === 0.25)).toBe(true);
    expect(speech.words).toEqual([
      { text: "Hi", char: 0, start: 0, end: 0.025 },
      { text: "you.", char: 3, start: 0.038, end: 0.075 },
    ]);
  });

  test("a long text is cut at its sentences, with the pause of the mark between the calls", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, `${sentence} ${sentence}`, 1);
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Two times 150 frames, and a pause of 0.25 s after the first sentence.
    expect(speech.samples.length).toBe(2 * 150 * 300 + 6000);
    expect(speech.samples[150 * 300]).toBe(0);
    expect(speech.words.map((word) => word.start)).toEqual([0, 0.25 + 150 * 0.0125]);
  });

  test("the clock is the clock of the speech, from the token lengths alone", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}.`;
    const speech = await speakAulaVoice({ model: fakeModel(), phonemize }, text, 1);
    const timing = await timeAulaVoice(
      { model: { ...fakeModel(), speak: () => expect.unreachable() }, phonemize },
      text,
      1,
    );
    expect(timing).toEqual({ samples: speech.samples.length, sampleRate: speech.sampleRate, words: speech.words });
  });

  test("a text with nothing to pronounce is an error", async () => {
    await expect(speakAulaVoice({ model: fakeModel(), phonemize }, "   ", 1)).rejects.toThrow("Nothing to say");
  });

  test("the id names the release, the weight file and the voice", () => {
    expect(aulaVoiceId("wasm")).toMatch(/^aula-voice@v\d+\.\d+\.\d+\+[0-9a-f]{12}\/bf_emma\/wasm$/);
  });
});
