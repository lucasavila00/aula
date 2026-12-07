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
  test("each call has the pad token at both ends; 16 frames of each pad stay", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, ["Hi", "you."]);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 16 frames of the first pad, then 7 tokens of 1 frame, then the last pad up to 16 frames after
    // the end of the last sound ("u", which ends 1 frame before the last pad starts): 15 frames.
    expect(speech.samples.length).toBe((16 + 7 + 15) * 300);
    expect(speech.samples.subarray(0, 16 * 300).every((sample) => sample === 0.5)).toBe(true);
    expect(speech.samples.subarray(16 * 300, 23 * 300).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.samples.subarray(23 * 300).every((sample) => sample === 0.5)).toBe(true);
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
    // Two times 16 + 150 + 15 frames (the last "a" ends 1 frame before its last pad starts), and a
    // pause of 0.25 s after the first sentence: the second sentence starts at 181 frames + 0.25 s +
    // 16 frames.
    expect(speech.samples.length).toBe(2 * 181 * 300 + 6000);
    expect(speech.samples[181 * 300]).toBe(0);
    expect(speech.words.map((word) => word.start)).toEqual([0.2, 2.712]);
  });

  test("the clock is the clock of the speech, from the token lengths alone", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}.`;
    const speech = await speakAulaVoice({ model: fakeModel(), phonemize }, split(text));
    const timing = await timeAulaVoice(
      { model: { ...fakeModel(), speak: () => expect.unreachable() }, phonemize },
      split(text),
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
      await speakAulaVoice({ model, phonemize }, words);
      await timeAulaVoice({ model, phonemize }, words);
    }
    expect(model.rest.length).toBeGreaterThanOrEqual(6);
    expect(model.rest.every((others) => others.length === 1 && others[0] === 0)).toBe(true);
  });

  test("a phoneme gets the frames of its own token", async () => {
    // The tokens of "ab cd." with fixed lengths: 20 frames for each pad, then 2, 3, 4, 5, 6 and 7.
    // Token i of the call starts at frame 0, 20, 22, 25, 29, 34, 40, 47 and ends at 67. The speech is
    // from frame 4 (16 frames before the first pad ends) to frame 56 (16 frames after "d" ends).
    const lengths = [20, 2, 3, 4, 5, 6, 7, 20];
    const model: AulaVoiceModel = {
      speak: () => expect.unreachable(),
      durations: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab cd.", id), 0]);
        return lengths;
      },
    };
    const timing = await timeAulaVoice({ model, phonemize }, ["ab", "cd."]);
    expect(timing.samples).toBe((56 - 4) * 300);
    expect(timing.words).toEqual([
      // "a" starts where its frames start (frame 20), and "b" ends where its frames end (frame 25).
      { text: "ab", start: 0.2, end: 0.262 },
      // "c" is frames 29 to 34, and "d" 34 to 40.
      { text: "cd.", start: 0.312, end: 0.45 },
    ]);
  });

  test("the audio ends 16 frames after the last sound: the silence of the last pad is cut", async () => {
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
    // The speech is from frame 4 (16 frames before the first pad ends) to frame 41 (16 frames after
    // the end of "b"), not to frame 69 (the end of the last pad).
    const timing = await timeAulaVoice({ model, phonemize }, ["ab."]);
    expect(timing.samples).toBe((41 - 4) * 300);
    expect(timing.words).toEqual([{ text: "ab.", start: 0.2, end: 0.262 }]);
    const speech = await speakAulaVoice({ model, phonemize }, ["ab."]);
    expect(speech.samples).toEqual(audio.subarray(4 * 300, 41 * 300));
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
    // Each token is 1/80 s, after 0.2 s of the first pad: the word starts at its first sound and
    // ends after its last sound.
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    expect(speech.words[2]).toMatchObject({ start: ms(first), end: ms(first + "ɡˈɪɡə bˌIts".length) });
  });

  test("the narrator counts the words that it speaks: a number is its words", async () => {
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const parts = { model: fakeModel(), phonemize: british };
    const words = split("In 2024 we had 1,024 users.");
    // "In twenty twenty-four we had one thousand twenty-four users": 11 words, not the 6 written.
    expect((await speakAulaVoice(parts, words)).spoken).toBe(11);
    expect((await timeAulaVoice(parts, words)).spoken).toBe(11);
    const timed = await tryTimeAulaVoice(runStorageCapabilities(processRunStorage), parts, words);
    expect(timed._tag === "Right" ? timed.right.spoken : null).toBe(11);
    // A mark alone is no word.
    expect((await timeAulaVoice(parts, split("Two cats — three dogs."))).spoken).toBe(4);
  });
});
