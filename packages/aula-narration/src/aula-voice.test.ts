import { describe, expect, test } from "vitest";

import { type AulaVoiceModel, MAX_TOKENS, speakAulaVoice, timeAulaVoice, tryTimeAulaVoice } from "./aula-voice.ts";
import { britishPhonemizer } from "./phonemize.ts";
import { processRunStorage, runStorageCapabilities } from "./run-storage.ts";
import { timesOfWords } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** A fake misaki: the text itself, lower case, as its phonemes. */
const phonemize = (text: string): Promise<string> => Promise.resolve(text.toLowerCase());

/** The words of a text, at its spaces. */
const split = (text: string): string[] => text.split(" ").filter(Boolean);

/** One sentence, with no pause: the pace of a cue that is one sentence. */
const ONE = { sentences: [0], sentencePause: 0 };

/** Samples of the speech after the end of the last sound token: 40 ms. */
const TAIL = 960;

/** Seconds, to the millisecond, at the end of `tokens` tokens of the fake model after its first
 * pad (the speech starts there): 1/80 s each. */
const ms = (tokens: number): number => {
  // Rounded half to even, as the word times are.
  const value = tokens * 12.5;
  const floor = Math.floor(value);
  return (value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value)) / 1000;
};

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
  test("each call has the pad token at both ends; the speech is from the first sound to 40 ms after the last", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, ["Hi", "you."], ONE);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 6 tokens of 1 frame up to the end of the last sound ("u"), then 40 ms: the "." and the start
    // of the last pad. No frame of the first pad.
    expect(speech.samples.length).toBe(6 * 300 + TAIL);
    // A fade of 5 ms (120 samples) at each edge, so the cut does not click.
    expect(speech.samples[0]).toBe(0);
    expect(speech.samples.subarray(120, 7 * 300).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.samples.subarray(7 * 300, 6 * 300 + TAIL - 120).every((sample) => sample === 0.5)).toBe(true);
    expect(speech.words).toEqual([
      { text: "Hi", start: 0, end: 0.025 },
      { text: "you.", start: 0.038, end: 0.075 },
    ]);
  });

  test("the sentences are cut to their sound, with the set pause between them", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, [sentence, sentence], {
      sentences: [0, 1],
      sentencePause: 1.5,
    });
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Each sentence is 149 frames of sound and 40 ms; 1.5 s of silence between them, in place of
    // the pause of the mark between the two calls.
    const one = 149 * 300 + TAIL;
    expect(speech.samples.length).toBe(2 * one + 36_000);
    expect(speech.samples.subarray(one, one + 36_000).every((sample) => sample === 0)).toBe(true);
    expect(speech.words.map((word) => word.start)).toEqual([0, (one + 36_000) / 24_000]);
  });

  test("the clock is the clock of the speech, from the token lengths alone", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}. Done.`;
    // Three sentences, 0.7 s between two of them.
    const pace = { sentences: [0, 2, 4], sentencePause: 0.7 };
    const speech = await speakAulaVoice({ model: fakeModel(), phonemize }, split(text), pace);
    const timing = await timeAulaVoice(
      { model: { ...fakeModel(), speak: () => expect.unreachable() }, phonemize },
      split(text),
      pace,
    );
    expect(timing).toEqual({
      samples: speech.samples.length,
      sampleRate: speech.sampleRate,
      words: speech.words,
      spoken: speech.spoken,
    });
    const checked = await tryTimeAulaVoice(
      runStorageCapabilities(processRunStorage),
      { model: { ...fakeModel(), speak: () => expect.unreachable() }, phonemize },
      split(text),
      pace,
    );
    expect(checked._tag).toBe("Right");
    if (checked._tag !== "Right") return;
    expect(checked.right.cue).toEqual({
      spoken: text,
      phonemes: expect.any(String),
      unknowns: expect.any(Array),
      alonePhonemes: expect.any(Array),
    });
  });

  test("the model gets only the ids and the voice: no speed, for a title, a heading and a paragraph", async () => {
    const model = fakeModel();
    for (const words of [["From", "request", "to", "video."], ["A", "bank."], split(`Hi you. ${"b".repeat(200)}.`)]) {
      await speakAulaVoice({ model, phonemize }, words, ONE);
      await timeAulaVoice({ model, phonemize }, words, ONE);
    }
    expect(model.rest.length).toBeGreaterThanOrEqual(6);
    expect(model.rest.every((others) => others.length === 1 && others[0] === 0)).toBe(true);
  });

  test("a phoneme gets the frames of its own token", async () => {
    // The tokens of "ab cd." with fixed lengths: 20 frames for each pad, then 2, 3, 4, 5, 6 and 7.
    // Token i of the call starts at frame 0, 20, 22, 25, 29, 34, 40, 47 and ends at 67. The speech is
    // from frame 20 (the end of the first pad) to 40 ms after frame 40 (the end of "d").
    const lengths = [20, 2, 3, 4, 5, 6, 7, 20];
    const model: AulaVoiceModel = {
      speak: () => expect.unreachable(),
      durations: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab cd.", id), 0]);
        return lengths;
      },
    };
    const timing = await timeAulaVoice({ model, phonemize }, ["ab", "cd."], ONE);
    expect(timing.samples).toBe((40 - 20) * 300 + TAIL);
    expect(timing.words).toEqual([
      // "a" starts where its frames start (frame 20), and "b" ends where its frames end (frame 25).
      { text: "ab", start: 0, end: 0.062 },
      // "c" is frames 29 to 34, and "d" 34 to 40.
      { text: "cd.", start: 0.112, end: 0.25 },
    ]);
  });

  test("the audio ends 40 ms after the last sound: the silence of the last pad is cut", async () => {
    // The tokens of "ab." with fixed lengths: 20, 2, 3, 4 and 40. Token i of the call starts at frame
    // 0, 20, 22, 25 and 29. The last pad holds the pause after the call.
    const lengths = [20, 2, 3, 4, 40];
    const audio = new Float32Array(69 * 300).map((_, i) => (i % 7) / 10);
    const model: AulaVoiceModel = {
      speak: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab.", id), 0]);
        return { audio, durations: lengths };
      },
      durations: () => lengths,
    };
    // The speech is from frame 20 (the end of the first pad) to 40 ms after frame 25 (the end of
    // "b"), not to frame 69 (the end of the last pad).
    const timing = await timeAulaVoice({ model, phonemize }, ["ab."], ONE);
    expect(timing.samples).toBe(5 * 300 + TAIL);
    expect(timing.words).toEqual([{ text: "ab.", start: 0, end: 0.062 }]);
    const speech = await speakAulaVoice({ model, phonemize }, ["ab."], ONE);
    // The samples of the model, with a fade of 120 samples at each edge.
    const kept = audio.subarray(20 * 300, 25 * 300 + TAIL);
    expect(speech.samples.length).toBe(kept.length);
    expect(speech.samples.subarray(120, -120)).toEqual(kept.subarray(120, -120));
    expect(speech.samples[0]).toBe(0);
    expect(speech.words).toEqual(timing.words);
  });

  test("a text with nothing to pronounce is an error", async () => {
    const model = fakeModel();
    await expect(speakAulaVoice({ model, phonemize }, [], ONE)).rejects.toThrow('Nothing to say: "" has no phonemes');
    await expect(timeAulaVoice({ model, phonemize }, ["."], ONE)).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
    await expect(timeAulaVoice({ model, phonemize }, ["..."], ONE)).rejects.toThrow(
      'Nothing to say: "..." has no spoken sounds',
    );
    expect(model.calls).toEqual([]);
    await expect(timesOfWords(phonemize, ["Hello"], [{ phoneme: ".", start: 0, end: 0.1 }])).rejects.toThrow(
      'the narrator gave no phoneme timings for "Hello"',
    );
    await expect(timesOfWords(phonemize, ["."], [{ phoneme: ".", start: 0, end: 0.1 }])).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
  });

  test("the phonemes of a pronounce word reach the model, and its word time covers them", async () => {
    const model = fakeModel();
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const speech = await speakAulaVoice({ model, phonemize: british }, ["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."], ONE);
    const said = (model.calls[0] ?? []).map((token) => [...KOKORO_VOCAB].find(([, v]) => v === token)?.[0]).join("");
    expect(said).toContain("ɡˈɪɡə bˌIts.");
    expect(speech.words.map((w) => w.text)).toEqual(["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    // Each token is 1/80 s: the word starts at its first sound and ends after its last sound. The
    // speech starts at the first sound of the cue (token `lead`, after a stress mark).
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    const lead = Array.from(phonemes).findIndex((phoneme) => /\p{L}/u.test(phoneme) && !"ˈˌ".includes(phoneme));
    expect(speech.words[2]?.start).toBeCloseTo(ms(first) - lead / 80, 9);
    expect(speech.words[2]?.end).toBeCloseTo(ms(first + "ɡˈɪɡə bˌIts".length) - lead / 80, 9);
  });

  test("the narrator counts the words that it speaks: a number is its words", async () => {
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const parts = { model: fakeModel(), phonemize: british };
    const words = split("In 2024 we had 1,024 users.");
    // "In twenty twenty-four we had one thousand twenty-four users": 11 words, not the 6 written.
    expect((await speakAulaVoice(parts, words, ONE)).spoken).toBe(11);
    expect((await timeAulaVoice(parts, words, ONE)).spoken).toBe(11);
    const timed = await tryTimeAulaVoice(runStorageCapabilities(processRunStorage), parts, words, ONE);
    expect(timed._tag === "Right" ? timed.right.spoken : null).toBe(11);
    // A mark alone is no word.
    expect((await timeAulaVoice(parts, split("Two cats — three dogs."), ONE)).spoken).toBe(4);
  });
});
