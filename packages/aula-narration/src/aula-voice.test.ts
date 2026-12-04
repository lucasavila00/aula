import { describe, expect, test } from "vitest";

import { type AulaVoiceModel, MAX_TOKENS, speakAulaVoice, timeAulaVoice } from "./aula-voice.ts";
import { britishPhonemizer } from "./phonemize.ts";
import { timesOfWords } from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** A fake misaki: the text itself, lower case, as its phonemes. */
const phonemize = (text: string): Promise<string> => Promise.resolve(text.toLowerCase());

/** The words of a text, at its spaces. */
const split = (text: string): string[] => text.split(" ").filter(Boolean);

/** Seconds, to the millisecond, at the end of `tokens` tokens of the fake model after its first
 * pad (0.2 s): 1/80 s each. */
const ms = (tokens: number): number => {
  // Rounded half to even, as the word times are.
  const value = 200 + tokens * 12.5;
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
  test("each call has the pad token at both ends; the last pad is cut, and 16 frames of the first stay", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, ["Hi", "you."]);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 16 frames of the first pad, then 7 tokens of 1 frame.
    expect(speech.samples.length).toBe((16 + 7) * 300);
    expect(speech.samples.subarray(0, 16 * 300).every((sample) => sample === 0.5)).toBe(true);
    expect(speech.samples.subarray(16 * 300).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.words).toEqual([
      // One token earlier than the token lengths: "Hi" starts 3 frames before the first pad ends.
      { text: "Hi", start: 0.162, end: 0.212 },
      { text: "you.", start: 0.225, end: 0.262 },
    ]);
  });

  test("a long text is cut at its sentences, with the pause of the mark between the calls", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, [sentence, sentence]);
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Two times 16 + 150 frames, and a pause of 0.25 s after the first sentence: the second
    // sentence starts at 166 frames + 0.25 s + 13 frames (3 frames before its first pad ends).
    expect(speech.samples.length).toBe(2 * 166 * 300 + 6000);
    expect(speech.samples[166 * 300]).toBe(0);
    expect(speech.words.map((word) => word.start)).toEqual([0.162, 2.488]);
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

  test("the token lengths are one token late: a phoneme gets the frames of the token before it", async () => {
    // The tokens of "ab cd." with fixed lengths: 20 frames for each pad, then 2, 3, 4, 5, 6 and 7.
    // Token i of the call starts at frame 0, 20, 22, 25, 29, 34, 40 and 47; the speech is from
    // frame 4 (16 frames before the first pad ends) to frame 47.
    const lengths = [20, 2, 3, 4, 5, 6, 7, 20];
    const model: AulaVoiceModel = {
      speak: () => expect.unreachable(),
      durations: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab cd.", id), 0]);
        return lengths;
      },
    };
    const timing = await timeAulaVoice({ model, phonemize }, ["ab", "cd."]);
    expect(timing.samples).toBe((47 - 4) * 300);
    expect(timing.words).toEqual([
      // "a" starts 3 frames before the first pad ends (frame 17), and "b" ends where the frames of
      // "b" start (frame 22). Without the shift: frames 20 to 25.
      { text: "ab", start: 0.162, end: 0.225 },
      // "c" starts where the frames of the space start (frame 25), and "d" ends where the frames of
      // "d" start (frame 34). Without the shift: frames 29 to 40.
      { text: "cd.", start: 0.262, end: 0.375 },
    ]);
  });

  test("the audio ends 16 frames after the last sound: the silence of the last tokens is cut", async () => {
    // The tokens of "ab." with fixed lengths: 20, 2, 40, 10 and 20. Token i of the call starts at
    // frame 0, 20, 22, 62 and 72. The lengths are one token late: the sound of "b" is in the frames
    // of "a" (frames 20 to 22), and the frames of "b" and "." hold the pause after it.
    const lengths = [20, 2, 40, 10, 20];
    const audio = new Float32Array(92 * 300).map((_, i) => (i % 7) / 10);
    const model: AulaVoiceModel = {
      speak: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab.", id), 0]);
        return { audio, durations: lengths };
      },
      durations: () => lengths,
    };
    // The speech is from frame 4 (16 frames before the first pad ends) to frame 38 (16 frames after
    // the end of the sound of "b"), not to frame 72 (the last pad).
    const timing = await timeAulaVoice({ model, phonemize }, ["ab."]);
    expect(timing.samples).toBe((38 - 4) * 300);
    expect(timing.words).toEqual([{ text: "ab.", start: 0.162, end: 0.225 }]);
    const speech = await speakAulaVoice({ model, phonemize }, ["ab."]);
    expect(speech.samples).toEqual(audio.subarray(4 * 300, 38 * 300));
    expect(speech.words).toEqual(timing.words);
  });

  test("a text with nothing to pronounce is an error", async () => {
    const model = fakeModel();
    await expect(speakAulaVoice({ model, phonemize }, [])).rejects.toThrow('Nothing to say: "" has no phonemes');
    await expect(timeAulaVoice({ model, phonemize }, ["."])).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
    await expect(timeAulaVoice({ model, phonemize }, ["..."])).rejects.toThrow(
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
    const speech = await speakAulaVoice({ model, phonemize: british }, ["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    const said = (model.calls[0] ?? []).map((token) => [...KOKORO_VOCAB].find(([, v]) => v === token)?.[0]).join("");
    expect(said).toContain("ɡˈɪɡə bˌIts.");
    expect(speech.words.map((w) => w.text)).toEqual(["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    // Each token is 1/80 s, after 0.2 s of the first pad. The sound of a token is in the frames of
    // the token before it: the word starts one token before its first sound and ends one token
    // before the end of its last sound.
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    expect(speech.words[2]).toMatchObject({ start: ms(first - 1), end: ms(first + "ɡˈɪɡə bˌIts".length - 1) });
  });
});
