import { describe, expect, test } from "vitest";

import { type AulaVoiceModel, MAX_TOKENS, speakAulaVoice, tryTimeAulaVoice } from "./aula-voice.ts";
import { speechNarrator, timingOf } from "./speech-narrator.ts";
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

/** A fake model with `durations`. Its audio is silence in the pads and 0.25 in the other tokens.
 * It keeps the ids of each call, and the other arguments of each call (`rest`: the voice, and a
 * speed if the pipeline gave one). */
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
        audio.fill(ids[i] === 0 ? 0 : 0.25, at, at + n * 300);
        at += n * 300;
      }
      return { audio, durations: frames };
    },
  };
}

describe("aula-voice", () => {
  test("each call has the pad token at both ends; the speech is the sound of the call", async () => {
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, ["Hi", "you."], ONE);
    expect(model.calls).toEqual([[0, ...Array.from("hi you.", id), 0]]);
    // 7 tokens of 1 frame, all of them sound in the fake model, and the rest of the last 10 ms frame
    // of the level scan (60 samples of the last pad). No other sample of the pads.
    expect(speech.samples.length).toBe(7 * 300 + 60);
    // A fade of 5 ms (120 samples) at each edge, so the cut does not click.
    expect(speech.samples[0]).toBe(0);
    expect(speech.samples.subarray(120, 7 * 300 - 120).every((sample) => sample === 0.25)).toBe(true);
    expect(speech.words).toEqual([
      { text: "Hi", start: 0, end: 0.025 },
      { text: "you.", start: 0.038, end: 0.075 },
    ]);
  });

  test("each sentence is spoken alone and cut to its sound, with the set pause between them", async () => {
    const sentence = `${"a".repeat(149)}.`;
    const model = fakeModel();
    const speech = await speakAulaVoice({ model, phonemize }, [sentence, sentence], {
      sentences: [0, 1],
      sentencePause: 1.5,
    });
    expect(model.calls.map((ids) => ids.length - 2)).toEqual([150, 150]);
    expect(Math.max(...model.calls.map((ids) => ids.length - 2))).toBeLessThanOrEqual(MAX_TOKENS);
    // Each sentence is 150 frames of sound and the rest of its last 10 ms frame (120 samples); 1.5 s
    // of silence between them.
    const one = 150 * 300 + 120;
    expect(speech.samples.length).toBe(2 * one + 36_000);
    expect(speech.samples.subarray(one, one + 36_000).every((sample) => sample === 0)).toBe(true);
    expect(speech.words.map((word) => word.start)).toEqual([0, (one + 36_000) / 24_000]);
  });

  test("the clock is the clock of the speech, and the narrator makes the speech once", async () => {
    const text = `Hi you. ${"b".repeat(200)}, ${"c".repeat(100)}. Done.`;
    // Three sentences, 0.7 s between two of them.
    const pace = { sentences: [0, 2, 4], sentencePause: 0.7 };
    const speech = await speakAulaVoice({ model: fakeModel(), phonemize }, split(text), pace);
    const model = fakeModel();
    const narrator = speechNarrator(
      (words, cue) => speakAulaVoice({ model, phonemize }, words, cue),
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
    const checked = await tryTimeAulaVoice(
      runStorageCapabilities(processRunStorage),
      { model: fakeModel(), phonemize },
      split(text),
      pace,
    );
    expect(checked._tag).toBe("Right");
    if (checked._tag !== "Right") return;
    const { cue: phonemes, ...clock } = checked.right;
    expect(clock).toEqual(timingOf(speech));
    expect(phonemes).toEqual({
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
    };
    const speech = await speakAulaVoice({ model, phonemize }, ["ab", "cd."], ONE);
    // The rest of the last 10 ms frame of the level scan is 60 samples.
    expect(speech.samples.length).toBe((47 - 20) * 300 + 60);
    expect(speech.words).toEqual([
      // "a" starts where its frames start (frame 20), and "b" ends where its frames end (frame 25).
      { text: "ab", start: 0, end: 0.062 },
      // "c" is frames 29 to 34, and "d" 34 to 40.
      { text: "cd.", start: 0.112, end: 0.25 },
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
    };
    const speech = await speakAulaVoice({ model, phonemize }, ["ab."], ONE);
    // The samples of the model from frame 16 to frame 28, with a fade of 120 samples at each edge.
    const kept = audio.subarray(16 * 300, 28 * 300);
    expect(speech.samples.length).toBe(kept.length);
    expect(speech.samples.subarray(120, -120)).toEqual(kept.subarray(120, -120));
    expect(speech.samples[0]).toBe(0);
    // The word starts at "a" (4 frames into the speech) and ends at the end of "b" (9 frames).
    expect(speech.words).toEqual([{ text: "ab.", start: 0.05, end: 0.112 }]);
  });

  test("a text with nothing to pronounce is an error", async () => {
    const model = fakeModel();
    await expect(speakAulaVoice({ model, phonemize }, [], ONE)).rejects.toThrow('Nothing to say: "" has no phonemes');
    await expect(speakAulaVoice({ model, phonemize }, ["."], ONE)).rejects.toThrow(
      'Nothing to say: "." has no spoken sounds',
    );
    await expect(speakAulaVoice({ model, phonemize }, ["..."], ONE)).rejects.toThrow(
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
    // Each token is 1/80 s, and each one is sound in the fake model: the word starts at its first
    // sound and ends after its last sound.
    const phonemes = said.slice(1, -1);
    const first = phonemes.indexOf("ɡˈɪɡə");
    expect(speech.words[2]?.start).toBeCloseTo(ms(first), 9);
    expect(speech.words[2]?.end).toBeCloseTo(ms(first + "ɡˈɪɡə bˌIts".length), 9);
  });

  test("the narrator counts the words that it speaks: a number is its words", async () => {
    const british = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));
    const parts = { model: fakeModel(), phonemize: british };
    const words = split("In 2024 we had 1,024 users.");
    // "In twenty twenty-four we had one thousand twenty-four users": 11 words, not the 6 written.
    expect((await speakAulaVoice(parts, words, ONE)).spoken).toBe(11);
    const timed = await tryTimeAulaVoice(runStorageCapabilities(processRunStorage), parts, words, ONE);
    expect(timed._tag === "Right" ? timed.right.spoken : null).toBe(11);
    // A mark alone is no word.
    expect((await speakAulaVoice(parts, split("Two cats — three dogs."), ONE)).spoken).toBe(4);
  });
});
