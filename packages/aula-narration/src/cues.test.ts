import { describe, expect, test } from "vitest";

import { cueKey, narrateCue, type SpeechStore, storedSpeeches } from "./cues.ts";
import type { ScriptCue } from "@beff/aula/text";
import type { Speech } from "./kokoro.ts";

const cues: ScriptCue[] = [
  { text: "One heading.", kind: "heading", leadIn: 1.4, pause: 1.1, speed: 0.9 },
  { text: "Two words.", kind: "paragraph", leadIn: 0, pause: 0.25, speed: 1 },
  { text: "Three more words.", kind: "paragraph", leadIn: 0, pause: 0, speed: 1 },
];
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
  test("a cue's key has its text, speed and narrator, and not its silences", () => {
    const [heading, paragraph] = cues;
    if (!heading || !paragraph) throw new Error("no cues");
    expect(JSON.parse(cueKey(heading, "a voice"))).toEqual({ text: "One heading.", speed: 0.9, narrator: "a voice" });
    expect(cueKey({ ...paragraph, pause: 0 }, "a")).toBe(cueKey({ ...paragraph, leadIn: 1, pause: 0.25 }, "a"));
    expect(cueKey(paragraph, "a")).not.toBe(cueKey(paragraph, "b"));
  });

  test("the store gives the leading cues it has; a narrated cue is kept", async () => {
    const store = memoryStore();
    const spoken: string[] = [];
    const narrator = {
      id: "a voice",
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
    expect(await storedSpeeches(store, "a voice", cues)).toHaveLength(1);
    expect(await storedSpeeches(store, "another voice", cues)).toHaveLength(0);
    await narrateCue(narrator, store, first);
    expect(await storedSpeeches(store, "a voice", cues)).toHaveLength(3);
    // A kept cue is not narrated again.
    await narrateCue(narrator, store, second);
    expect(spoken).toEqual(["One heading.", "Three more words.", "Two words."]);
  });
});
