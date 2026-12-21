// The capabilities of the tests: the files of Node, the logs that collect their lines, and a fake
// narrator with no model and no G2P. A test gives the lines it collects; a line it does not
// collect is dropped, as the copies this replaces did.

import {
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import * as fs from "node:fs/promises";

import { type Narrator, type Narrators, speechNarrator, timingOf } from "aula-voice";

/** The files of a test (`FsCapability`): Node's promises, with the sync reads the capability
 * takes. */
export const testFs = {
  ...fs,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
};

/** A log that collects `out` and `write` in `lines`, and `err` in `errLines`: in `lines` by
 * default, or dropped when `errLines` is `null`. */
export function collectingLog(lines: string[], errLines: string[] | null | undefined) {
  return {
    out: (line: string) => void lines.push(line),
    write: (text: string) => void lines.push(text),
    err: errLines == null ? () => undefined : (line: string) => void errLines.push(line),
  };
}

/** A log that collects only `out` in `lines` (`write` is dropped): a test of `aula dev` or
 * `aula build` reads the printed lines. `err` goes to `errLines`, in `lines` by default, or
 * dropped when it is `null`. */
export function lineLog(lines: string[], errLines: string[] | null | undefined) {
  return {
    out: (line: string) => void lines.push(line),
    write: () => undefined,
    err: errLines == null ? () => undefined : (line: string) => void errLines.push(line),
  };
}

/** A log that drops every line. */
export const silentLog = {
  out: () => undefined,
  write: () => undefined,
  err: () => undefined,
};

/** The sample rate of `fakeNarrator`. */
const RATE = 24_000;

/** The words that the fake narrator speaks for `word`: two for a word with a digit or a dot
 * ("Node.js", "1,024"), one for another word. A dot that ends the word does not count. */
const spokenOf = (word: string): number => (/[\d.]/.test(word.replace(/[.,;:!?]+$/, "")) ? 2 : 1);

/** A fake narrator, with no model and no G2P: each word lasts `samplesPerWord` samples, and the
 * cue waits `text.sentencePause` seconds before each sentence after the first. Its audio is a flat
 * 0.25, and `predict` gives the clock of the same speech. */
export function fakeNarrator(samplesPerWord: number): Narrator {
  const make: Parameters<typeof speechNarrator>[0] = (words, text) => {
    if (words.length === 0) return Promise.resolve({ _tag: "Left", left: "no-phonemes" });
    const firsts = new Set(Array.from(text.sentences));
    const pause = Math.round(text.sentencePause * RATE);
    const starts: number[] = [];
    const sentences: number[] = [];
    let at = 0;
    words.forEach((_, i) => {
      if (firsts.has(i)) {
        if (i > 0) at += pause;
        sentences.push(at);
      }
      starts.push(at);
      at += samplesPerWord;
    });
    const spoken = words.reduce((sum, word) => sum + spokenOf(word), 0);
    return Promise.resolve({
      _tag: "Right",
      right: {
        samples: new Float32Array(at).fill(0.25),
        sampleRate: RATE,
        words: Uint32Array.from(starts),
        spoken,
        sentences: Uint32Array.from(sentences),
        sounds: Uint32Array.from(sentences),
      },
    });
  };
  return speechNarrator(make, async (words, text) => {
    const made = await make(words, text);
    return made._tag === "Left"
      ? { tag: "no-speech" as const, val: made.left }
      : { tag: "timing" as const, val: timingOf(made.right) };
  });
}

/** The narrators of the one narrator `given`, for each voice: for tests with a fake narrator. */
export function oneNarrator(given: Narrator): Narrators {
  return { of: () => given, files: () => Promise.resolve({ _tag: "Right", right: undefined }) };
}
