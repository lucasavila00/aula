import { describe, expect, test } from "vitest";

import { type AulaVoiceModel, MAX_TOKENS, speakAulaVoice, timeAulaVoice } from "./aula-voice.ts";
import { britishPhonemizer } from "./phonemize.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** A fake misaki: the text itself, lower case, as its phonemes. */
const phonemize = (text: string): Promise<string> => Promise.resolve(text.toLowerCase());

/** Seconds, to the millisecond, at the end of `tokens` tokens of the fake model after its first
 * pad (0.2 s): 1/80 s each. */
/** The words of a text, at its spaces. */
const split = (text: string): string[] => text.split(" ").filter(Boolean);

const ms = (tokens: number): number => Math.round((0.2 + tokens / 80) * 1000) / 1000;

/** The token id of a phoneme. */
const id = (phoneme: string): number => KOKORO_VOCAB.get(phoneme) ?? -1;

/** The fake model's durations: each pad token lasts 20 frames of 300 samples, each other token 1. */
const durations = (ids: readonly number[]): number[] => ids.map((token) => (token === 0 ? 20 : 1));

/** A fake model with `durations`. Its audio is 0.5 in the pads and 0.25 in the speech. It keeps
 * the ids of each call, and the other arguments of each call (`rest`: the voice, and a speed if
 * the pipeline gave one). */
function fakeModel(): AulaVoiceModel & { calls: number[][]; rest: unknown[][] } {
  const calls: number[][] = [];
  const rest: unknown[][] = [];
  return {
    calls,
    rest,
    speak: (ids, ...others: unknown[]) => {
      calls.push([...ids]);
      rest.push(others);
      const frames = durations(ids);
      const audio = new Float32Array(frames.reduce((a, b) => a + b, 0) * 300);
      let at = 0;
      for (const [i, n] of frames.entries()) {
        audio.fill(ids[i] === 0 ? 0.5 : 0.25, at, at + n * 300);
        at += n * 300;
      }
      return { audio, durations: frames };
    },
    durations: (ids, ...others: unknown[]) => {
      calls.push([...ids]);
      rest.push(others);
      return durations(ids);
    },
  };
}

describe("aula-voice", () => {
  test("each call has the pad token at both ends; the last pad is cut, and 16 frames of the first stay", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, ["Hi", "you."]);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 16 frames of the first pad, then 7 tokens of 1 frame.
    expect(speech.samples.length).toBe((16 + 7) * 300);
    expect(speech.samples.subarray(0, 16 * 300).every((sample) => sample === 0.5)).toBe(true);
    expect(speech.samples.subarray(16 * 300).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.words).toEqual([
      { text: "Hi", start: 0.2, end: 0.225 },
      { text: "you.", start: 0.238, end: 0.275 },
    ]);
  });

  test("a long text is cut at its sentences, with the pause of the mark between the calls", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, [sentence, sentence]);
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Two times 16 + 150 frames, and a pause of 0.25 s after the first sentence: the second
    // sentence starts at 166 frames + 0.25 s + 16 frames.
    expect(speech.samples.length).toBe(2 * 166 * 300 + 6000);
    expect(speech.samples[166 * 300]).toBe(0);
    expect(speech.words.map((word) => word.start)).toEqual([0.2, 2.525]);
  });

  test("the clock is the clock of the speech, from the token lengths alone", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}.`;
    const speech = await speakAulaVoice({ model: fakeModel(), phonemize }, split(text));
    const timing = await timeAulaVoice(
      { model: { ...fakeModel(), speak: () => expect.unreachable() }, phonemize },
      split(text),
    );
    expect(timing).toEqual({ samples: speech.samples.length, sampleRate: speech.sampleRate, words: speech.words });
  });

  test("the model gets only the ids and the voice: no speed, for a title, a heading and a paragraph", async () => {
    const model = fakeModel();
    for (const words of [["From", "request", "to", "video."], ["A", "bank."], split(`Hi you. ${"b".repeat(200)}.`)]) {
      await speakAulaVoice({ model, phonemize }, words);
      await timeAulaVoice({ model, phonemize }, words);
    }
    expect(model.rest.length).toBeGreaterThanOrEqual(6);
    expect(model.rest.every((others) => others.length === 1 && others[0] === 0)).toBe(true);
  });

  test("a text with nothing to pronounce is an error", async () => {
    await expect(speakAulaVoice({ model: fakeModel(), phonemize }, [])).rejects.toThrow("Nothing to say");
  });

  test("the phonemes of a pronounce word reach the model, and its word time covers them", async () => {
    const model = fakeModel();
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const speech = await speakAulaVoice({ model, phonemize: british }, ["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    const said = (model.calls[0] ?? []).map((token) => [...KOKORO_VOCAB].find(([, v]) => v === token)?.[0]).join("");
    expect(said).toContain("ɡˈɪɡə bˌIts.");
    expect(speech.words.map((w) => w.text)).toEqual(["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    // Each token is 1/80 s, after 0.2 s of the first pad: the word starts at its first sound and
    // ends after its last sound.
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    expect(speech.words[2]).toMatchObject({ start: ms(first), end: ms(first + "ɡˈɪɡə bˌIts".length) });
  });
});
