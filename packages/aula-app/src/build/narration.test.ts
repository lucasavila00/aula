import { describe, expect, test } from "vitest";

import { joinCues, narrateCues, type NarrationScript, type Speech } from "@beff/aula-narration";

import { chapterCues, cueKey, joinChapter, narrateCue, type SpeechStore, storedSpeeches } from "./narration.ts";

const script: NarrationScript = {
  cues: [
    { text: "Title.", kind: "title", leadIn: 0.8, pause: 1.7 },
    { text: "One heading.", kind: "heading", leadIn: 1.4, pause: 1.1 },
    { text: "Two words.", kind: "paragraph", leadIn: 0, pause: 0.25 },
    { text: "Three more words.", kind: "paragraph", leadIn: 0, pause: 0 },
  ],
};

/** Speech of each word as 10 samples at 10 per second. */
const speak = (text: string, speed: number): Promise<Speech> => {
  const words = [...text.matchAll(/\S+/g)].map((m, i) => ({ text: m[0], char: m.index, start: i, end: i + 0.5 }));
  return Promise.resolve({ samples: new Float32Array(10 * words.length).fill(speed), sampleRate: 10, words });
};

function memoryStore(): SpeechStore & { kept: Map<string, Speech> } {
  const kept = new Map<string, Speech>();
  return {
    kept,
    get: (key) => Promise.resolve(kept.get(key) ?? null),
    put: (key, speech) => {
      kept.set(key, speech);
      return Promise.resolve();
    },
  };
}

describe("narration one cue at a time", () => {
  const cues = chapterCues(script, 1);

  test("the cues of a chapter", () => {
    expect(chapterCues(script, 0)).toEqual([script.cues[0]]);
    expect(cues.map((c) => c.text)).toEqual(["One heading.", "Two words.", "Three more words."]);
  });

  test("the join of the speech of each cue is the narration of the cues", async () => {
    const speeches = await Promise.all(cues.map((c) => speak(c.text, c.kind === "paragraph" ? 1 : 0.9)));
    expect(joinCues(cues, speeches)).toEqual(await narrateCues(speak, cues));
  });

  test("the join of the first cues is the start of the join of all cues", async () => {
    const speeches = await Promise.all(cues.map((c) => speak(c.text, 1)));
    const all = joinChapter(cues, speeches);
    for (const k of [1, 2]) {
      const part = joinChapter(cues, speeches.slice(0, k));
      expect(part.meta.cues).toEqual(all.meta.cues.slice(0, k));
      expect(part.samples).toEqual(all.samples.slice(0, part.samples.length));
      // The part ends where the next cue starts: after the pause of its last cue.
      expect(part.samples.length).toBe(all.meta.cues[k]?.start_frame);
      expect(part.meta.chapters).toEqual([{ first_cue: 0, start_frame: 0, end_frame: part.samples.length }]);
    }
  });

  test("a cue's key has its text, speed, voice and model revision, and not its silences", () => {
    const [heading, paragraph] = cues;
    if (!heading || !paragraph) throw new Error("no cues");
    expect(JSON.parse(cueKey(heading))).toMatchObject({ text: "One heading.", speed: 0.9, voice: "bf_emma" });
    expect(cueKey({ ...paragraph, pause: 0 })).toBe(cueKey({ ...paragraph, leadIn: 1, pause: 0.25 }));
  });

  test("the store gives the leading cues it has; a narrated cue is kept", async () => {
    const store = memoryStore();
    const spoken: string[] = [];
    const narrator = {
      speak: (text: string, speed: number) => {
        spoken.push(text);
        return speak(text, speed);
      },
    };
    const [heading, first, second] = cues;
    if (!heading || !first || !second) throw new Error("no cues");
    await narrateCue(narrator, store, heading);
    await narrateCue(narrator, store, second);
    expect(spoken).toEqual(["One heading.", "Three more words."]);
    // The second cue is missing: the third is not taken.
    expect(await storedSpeeches(store, cues)).toHaveLength(1);
    await narrateCue(narrator, store, first);
    expect(await storedSpeeches(store, cues)).toHaveLength(3);
    // A kept cue is not narrated again.
    await narrateCue(narrator, store, second);
    expect(spoken).toEqual(["One heading.", "Three more words.", "Two words."]);
  });
});
