import { phonemizePtBr } from "@beff/aula-core/text";
import { describe, expect, test } from "vitest";

import {
  type AulaVoiceModel,
  type AulaVoiceParts,
  MAX_TOKENS,
  predictAulaVoice,
  speakAulaVoice,
} from "../src/aula-voice.ts";
import { speechNarrator, timingOf } from "../src/speech-narrator.ts";
import type { SentencePace } from "../src/pace.ts";
import { britishPhonemizer } from "../src/phonemize.ts";
import { processRunStorage, runStorageCapabilities } from "../src/run-storage.ts";
import { isSound, type Speech, timesOfWords } from "../src/tokens.ts";
import { KOKORO_VOCAB } from "../src/vocab.ts";

/** A fake misaki: the text itself, lower case, as its phonemes. */
const phonemize = (text: string): Promise<string> => Promise.resolve(text.toLowerCase());

/** The words of a text, at its spaces. */
const split = (text: string): string[] => text.split(" ").filter(Boolean);

/** One sentence, with no pause: the pace of a cue that is one sentence. */
const ONE = { sentences: [0], sentencePause: 0 };

/** The speech of `speakAulaVoice`, which is a `Left` for a cue with nothing to say. */
async function speechOf(parts: AulaVoiceParts, words: readonly string[], pace: SentencePace): Promise<Speech> {
  const said = await speakAulaVoice(parts, words, pace);
  if (said._tag === "Left") throw new Error(`no speech: ${said.left}`);
  return said.right;
}

/** The run storage of a test: the process store, as `aula check` gives it to the narrator. */
const storage = runStorageCapabilities(processRunStorage);

/** Seconds, to the millisecond, at the end of `tokens` tokens of the fake model after its first
 * pad (the sound starts there): 1/80 s each. */
const ms = (tokens: number): number => {
  // Rounded half to even, as the word times are.
  const value = tokens * 12.5;
  const floor = Math.floor(value);
  return (value - floor === 0.5 && floor % 2 === 0 ? floor : Math.round(value)) / 1000;
};

/** The token id of a phoneme. */
const id = (phoneme: string): number => KOKORO_VOCAB.get(phoneme) ?? -1;

/** The phoneme of a token id. */
const phonemeOf = (token: number): string => [...KOKORO_VOCAB].find(([, value]) => value === token)?.[0] ?? "";

/** The fake model's durations: each pad token lasts 20 frames of 300 samples, each other token 1. */
const durations = (ids: readonly number[]): number[] => ids.map((token) => (token === 0 ? 20 : 1));

/** A fake model's durations for the predicted-clock equality test: each pad token lasts 20 frames
 * and each other token 4 frames of 300 samples (50 ms), so the end of the last sound token of a
 * sentence is on a frame of the level scan (10 ms). */
const frames = (ids: readonly number[]): number[] => ids.map((token) => (token === 0 ? 20 : 4));

/** The audio of a call of the model with `frames`: sound only in the tokens of a sound phoneme. */
const soundAudio = (ids: readonly number[]): Float32Array => {
  const out = new Float32Array(frames(ids).reduce((a, b) => a + b, 0) * 300);
  let at = 0;
  for (const [i, n] of frames(ids).entries()) {
    if (isSound(phonemeOf(ids[i] ?? 0))) out.fill(0.25, at, at + n * 300);
    at += n * 300;
  }
  return out;
};

/** A fake model with `durations`. Its audio is silence in the pads and 0.25 in the other tokens.
 * It keeps the ids of each `speak` call (`calls`) and of each `durations` call (`predicted`), and
 * the other arguments of each call (`rest`: the voice, and a speed if the pipeline gave one). */
function fakeModel(): AulaVoiceModel & { calls: number[][]; predicted: number[][]; rest: unknown[][] } {
  const calls: number[][] = [];
  const predicted: number[][] = [];
  const rest: unknown[][] = [];
  return {
    calls,
    predicted,
    rest,
    speak: (ids, ...others: unknown[]) => {
      calls.push([...ids]);
      rest.push(others);
      const lengths = durations(ids);
      const audio = new Float32Array(lengths.reduce((a, b) => a + b, 0) * 300);
      let at = 0;
      for (const [i, n] of lengths.entries()) {
        audio.fill(ids[i] === 0 ? 0 : 0.25, at, at + n * 300);
        at += n * 300;
      }
      return { audio, durations: lengths };
    },
    durations: (ids, ...others: unknown[]) => {
      predicted.push([...ids]);
      rest.push(others);
      return durations(ids);
    },
  };
}

describe("aula-voice", () => {
  test("each call has the pad token at both ends; the speech is the sound of the call", async () => {
    const model = fakeModel();
    const speech = await speechOf({ model, phonemize, language: "en" }, ["Hi", "you."], ONE);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 7 tokens of 1 frame, all of them sound in the fake model, and the rest of the last 10 ms frame
    // of the level scan (60 samples of the last pad): the span of sound. Before it 150 ms (3600
    // samples) of the first pad, and after it 200 ms (4800 samples) of the last pad.
    expect(speech.samples.length).toBe(3600 + 7 * 300 + 60 + 4800);
    // No sample of the sound changes: the fades are in the silence of the margins.
    expect(speech.samples.subarray(3600, 3600 + 7 * 300).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.samples.subarray(0, 3600).every((sample) => sample === 0)).toBe(true);
    expect(speech.samples.subarray(3600 + 7 * 300).every((sample) => sample === 0)).toBe(true);
    expect(speech.words).toEqual([
      { text: "Hi", start: 0.15, end: 0.175 },
      { text: "you.", start: 0.188, end: 0.225 },
    ]);
  });

  test("each sentence is spoken alone and cut to its sound, with the set pause between them", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speechOf({ model, phonemize, language: "en" }, [sentence, sentence], {
      sentences: [0, 1],
      sentencePause: 1.5,
    });
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Each sentence is 150 frames of sound and the rest of its last 10 ms frame (120 samples), with
    // 3600 samples before it and 4800 after it; 1.5 s from the last sound of the first sentence to
    // the first sound of the second.
    const span = 150 * 300 + 120;
    const one = 3600 + span + 4800;
    expect(speech.samples.length).toBe(2 * one + 36_000 - 3600 - 4800);
    expect(speech.samples.subarray(3600 + span - 120, 3600 + span + 36_000).every((sample) => sample === 0)).toBe(true);
    expect(speech.samples[3600 + span + 36_000]).toBe(0.25);
    expect(speech.words.map((word) => word.start)).toEqual([0.15, (3600 + span + 36_000) / 24_000]);
  });

  test("the clock is the clock of the speech, and the narrator makes the speech once", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}. Done.`;
    // Three sentences, 0.7 s between two of them.
    const pace = { sentences: [0, 2, 4], sentencePause: 0.7 };
    const speech = await speechOf({ model: fakeModel(), phonemize, language: "en" }, split(text), pace);
    const model = fakeModel();
    const narrator = speechNarrator(
      (words, cue) => speakAulaVoice({ model, phonemize, language: "en" }, words, cue),
      () => expect.unreachable(),
    );
    const cue = { plain: split(text), ...pace };
    expect(await narrator.time(split(text), cue)).toEqual(timingOf(speech));
    const calls = model.calls.length;
    const spoken = await narrator.speak(split(text), cue);
    expect(spoken.samples).toEqual(speech.samples);
    expect(model.calls.length).toBe(calls);
    // A caller may transfer the samples to another thread: the kept speech stays whole.
    const { buffer } = spoken.samples;
    if (!(buffer instanceof ArrayBuffer)) throw new Error("the samples are not in an ArrayBuffer");
    structuredClone(buffer, { transfer: [buffer] });
    expect(await narrator.time(split(text), cue)).toEqual(timingOf(speech));
    expect((await narrator.speak(split(text), cue)).samples).toEqual(speech.samples);
    // `tryTime` of the same cue is the clock of the kept speech, with no new model call: the cue
    // phonemes that `aula check` reads are added by `narratorOf`, built only for `tryTime`. The
    // predicted clock carries them itself (its tests below).
    const checked = await narrator.tryTime(storage, split(text), cue);
    expect(checked).toEqual({ _tag: "Right", right: timingOf(speech) });
    expect(model.calls.length).toBe(calls);
  });

  test("the predicted clock: the durations alone, and the sound is from the first sound token to the end of the last", async () => {
    const model = fakeModel();
    const predicted = await predictAulaVoice(storage, { model, phonemize, language: "en" }, ["Hi", "you."], ONE);
    expect(predicted._tag).toBe("Right");
    if (predicted._tag !== "Right") return;
    // No sound is made: `speak` is not called.
    expect(model.calls).toEqual([]);
    expect(model.predicted).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // The sound of "hi you" is from the start of h to the end of u: 6 frames of 300 samples (h, i,
    // the space between them, y, o and u; the full stop has no sound), with 3600 samples before it
    // and 4800 after it.
    expect(predicted.right.samples).toBe(3600 + 6 * 300 + 4800);
    expect(predicted.right.sampleRate).toBe(24_000);
    expect(predicted.right.sentences).toEqual([0]);
    expect(predicted.right.spoken).toBe(2);
    // The words are on the same tokens as in the speech; the last one ends with its last sound.
    expect(predicted.right.words).toEqual([
      { text: "Hi", start: 0.15, end: 0.175 },
      { text: "you.", start: 0.188, end: 0.225 },
    ]);
    // The cue phonemes are there for the notes of `aula check`, as in `tryTime`.
    expect(predicted.right.cue).toEqual({
      spoken: "Hi you.",
      phonemes: expect.any(String),
      unknowns: expect.any(Array),
      alonePhonemes: expect.any(Array),
    });
  });

  test("the predicted clock of a pt-BR cue carries the phonemes of its own pipe (#1462)", async () => {
    const model = fakeModel();
    const predicted = await predictAulaVoice(
      storage,
      { model, phonemize, language: "pt-BR" },
      ["A", "casa", "amarela."],
      ONE,
    );
    expect(predicted._tag).toBe("Right");
    if (predicted._tag !== "Right") return;
    // No dictionary in the pt-BR pipe, so no dictionary-miss parts; the phonemes of the cue
    // and of each word alone are the pt-BR ones, as English has its own.
    expect(predicted.right.cue).toEqual({
      spoken: "A casa amarela.",
      phonemes: phonemizePtBr("A casa amarela.", {}),
      unknowns: [],
      alonePhonemes: ["A", "casa", "amarela."].map((word) => phonemizePtBr(word, {})),
    });
  });

  test("each sentence is predicted alone and paced with the set pause between them", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const predicted = await predictAulaVoice(storage, { model, phonemize, language: "en" }, [sentence, sentence], {
      sentences: [0, 1],
      sentencePause: 1.5,
    });
    expect(predicted._tag).toBe("Right");
    if (predicted._tag !== "Right") return;
    expect(model.predicted.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.predicted.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Each sentence is 149 frames of sound (the full stop has none), with 3600 samples before it and
    // 4800 after it; 1.5 s from the last sound of the first sentence to the first sound of the second.
    const one = 3600 + 149 * 300 + 4800;
    expect(predicted.right.samples).toBe(2 * one + 36_000 - 3600 - 4800);
    expect(predicted.right.sentences).toEqual([0, (one + 36_000 - 3600 - 4800) / 24_000]);
    expect(model.calls).toEqual([]);
  });

  test("the predicted clock is the clock of the speech when the audio is sound only in the sound tokens", async () => {
    const model: AulaVoiceModel = {
      speak: (ids) => ({ audio: soundAudio(ids), durations: frames(ids) }),
      durations: (ids) => frames(ids),
    };
    const words = split("It runs. Then it stops.");
    const pace = { sentences: [0, 2], sentencePause: 1.5 };
    const speech = await speechOf({ model, phonemize, language: "en" }, words, pace);
    const predicted = await predictAulaVoice(storage, { model, phonemize, language: "en" }, words, pace);
    expect(predicted._tag).toBe("Right");
    if (predicted._tag !== "Right") return;
    const { cue: _phonemes, ...clock } = predicted.right;
    expect(clock).toEqual(timingOf(speech));
  });

  test("the predicted clock of a text with nothing to pronounce is a Left, and no call of the model", async () => {
    const model = fakeModel();
    for (const [words, left] of [
      [[], "no-phonemes"],
      [["."], "no-spoken"],
      [["..."], "no-spoken"],
    ] as const) {
      expect(await predictAulaVoice(storage, { model, phonemize, language: "en" }, words, ONE)).toEqual({
        _tag: "Left",
        left,
      });
    }
    expect(model.calls).toEqual([]);
    expect(model.predicted).toEqual([]);
  });

  test("the model gets only the ids and the voice: no speed, for a title, a heading and a paragraph", async () => {
    const model = fakeModel();
    for (const words of [["From", "request", "to", "video."], ["A", "bank."], split(`Hi you. ${"b".repeat(200)}.`)]) {
      await speechOf({ model, phonemize, language: "en" }, words, ONE);
    }
    expect(model.rest.length).toBeGreaterThanOrEqual(3);
    expect(model.rest.every((others) => others.length === 1 && others[0] === 0)).toBe(true);
  });

  test("a phoneme gets the frames of its own token", async () => {
    // The tokens of "ab cd." with fixed lengths: 20 frames for each pad, then 2, 3, 4, 5, 6 and 7.
    // Token i of the call starts at frame 0, 20, 22, 25, 29, 34, 40, 47 and ends at 67. The sound is
    // from frame 20 (the end of the first pad) to frame 47 (the end of ".").
    const lengths = [20, 2, 3, 4, 5, 6, 7, 20];
    const audio = new Float32Array(67 * 300).fill(0.25, 20 * 300, 47 * 300);
    const model: AulaVoiceModel = {
      speak: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab cd.", id), 0]);
        return { audio, durations: lengths };
      },
      durations: () => lengths,
    };
    const speech = await speechOf({ model, phonemize, language: "en" }, ["ab", "cd."], ONE);
    // The rest of the last 10 ms frame of the level scan is 60 samples; the margins are 3600 and
    // 4800 samples.
    expect(speech.samples.length).toBe(3600 + (47 - 20) * 300 + 60 + 4800);
    // The times are from the start of the speech: the sound starts at 0.15 s.
    expect(speech.words).toEqual([
      // "a" starts where its frames start (frame 20), and "b" ends where its frames end (frame 25).
      { text: "ab", start: 0.15, end: 0.212 },
      // "c" is frames 29 to 34, and "d" 34 to 40.
      { text: "cd.", start: 0.262, end: 0.4 },
    ]);
  });

  test("the speech is the sound of the audio, also where the sound is outside its tokens", async () => {
    // The tokens of "ab." with fixed lengths: 20, 2, 3, 4 and 40. Token i of the call starts at frame
    // 0, 20, 22, 25 and 29. The sound starts 4 frames before "a" (in the first pad), and ends 3
    // frames after "b" (in "." and the last pad). Frames 16 and 28 are on 10 ms frames.
    const lengths = [20, 2, 3, 4, 40];
    const audio = new Float32Array(69 * 300);
    for (let i = 16 * 300; i < 28 * 300; i++) audio[i] = ((i % 7) + 1) / 10;
    const model: AulaVoiceModel = {
      speak: (ids) => {
        expect(ids).toEqual([0, ...Array.from("ab.", id), 0]);
        return { audio, durations: lengths };
      },
      durations: () => lengths,
    };
    const speech = await speechOf({ model, phonemize, language: "en" }, ["ab."], ONE);
    // The samples of the model from frame 16 to frame 28 (the sound), with 3600 samples before and
    // 4800 after it. Only the outer 10 ms (240 samples) of each margin fade.
    const kept = audio.subarray(16 * 300 - 3600, 28 * 300 + 4800);
    expect(speech.samples.length).toBe(kept.length);
    expect(speech.samples.subarray(240, -240)).toEqual(kept.subarray(240, -240));
    expect(speech.samples.subarray(3600, 3600 + 12 * 300)).toEqual(audio.subarray(16 * 300, 28 * 300));
    expect(speech.samples[0]).toBe(0);
    // The word starts at "a" (4 frames into the sound) and ends at the end of "b" (9 frames).
    expect(speech.words).toEqual([{ text: "ab.", start: 0.2, end: 0.262 }]);
  });

  test("a text with nothing to pronounce is an error", async () => {
    const model = fakeModel();
    await expect(speakAulaVoice({ model, phonemize, language: "en" }, [], ONE)).resolves.toEqual({
      _tag: "Left",
      left: "no-phonemes",
    });
    await expect(speakAulaVoice({ model, phonemize, language: "en" }, ["."], ONE)).resolves.toEqual({
      _tag: "Left",
      left: "no-spoken",
    });
    await expect(speakAulaVoice({ model, phonemize, language: "en" }, ["..."], ONE)).resolves.toEqual({
      _tag: "Left",
      left: "no-spoken",
    });
    expect(model.calls).toEqual([]);
    // The narrator throws the `Left` from `speak` and `time`, with the same messages.
    const narrator = speechNarrator(
      (words, cue) => speakAulaVoice({ model, phonemize, language: "en" }, words, cue),
      (runStorage, words, cue) => predictAulaVoice(runStorage, { model, phonemize, language: "en" }, words, cue),
    );
    await expect(narrator.speak([], { plain: [], ...ONE })).rejects.toThrow('Nothing to say: "" has no phonemes');
    await expect(narrator.time(["."], { plain: ["."], ...ONE })).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
    await expect(narrator.tryTime(storage, ["..."], { plain: ["..."], ...ONE })).resolves.toEqual({
      _tag: "Left",
      left: "no-spoken",
    });
    await expect(timesOfWords(phonemize, ["Hello"], [{ phoneme: ".", start: 0, end: 0.1 }])).rejects.toThrow(
      'the narrator gave no phoneme timings for "Hello"',
    );
    await expect(timesOfWords(phonemize, ["."], [{ phoneme: ".", start: 0, end: 0.1 }])).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
  });

  test("the phonemes of a pronounce word reach the model, and its word time covers them", async () => {
    const model = fakeModel();
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});
    const speech = await speechOf(
      { model, phonemize: british, language: "en" },
      ["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."],
      ONE,
    );
    const said = (model.calls[0] ?? []).map((token) => [...KOKORO_VOCAB].find(([, v]) => v === token)?.[0]).join("");
    expect(said).toContain("ɡˈɪɡə bˌIts.");
    expect(speech.words.map((w) => w.text)).toEqual(["It", "is", "[GB](/ɡˈɪɡə bˌIts/)."]);
    // Each token is 1/80 s, and each one is sound in the fake model: the word starts at its first
    // sound and ends after its last sound. The sound starts at 0.15 s.
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    expect(speech.words[2]?.start).toBeCloseTo(0.15 + ms(first), 9);
    expect(speech.words[2]?.end).toBeCloseTo(0.15 + ms(first + "ɡˈɪɡə bˌIts".length), 9);
  });

  test("the narrator counts the words that it speaks: a number is its words", async () => {
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});
    const parts = { model: fakeModel(), phonemize: british, language: "en" as const };
    const words = split("In 2024 we had 1,024 users.");
    // "In twenty twenty-four we had one thousand twenty-four users": 11 words, not the 6 written.
    expect((await speechOf(parts, words, ONE)).spoken).toBe(11);
    const narrator = speechNarrator(
      (w, text) => speakAulaVoice(parts, w, text),
      (runStorage, w, text) => predictAulaVoice(runStorage, parts, w, text),
    );
    const timed = await narrator.tryTime(runStorageCapabilities(processRunStorage), words, { plain: words, ...ONE });
    expect(timed._tag === "Right" ? timed.right.spoken : null).toBe(11);
    // A mark alone is no word.
    expect((await speechOf(parts, split("Two cats — three dogs."), ONE)).spoken).toBe(4);
  });
});
