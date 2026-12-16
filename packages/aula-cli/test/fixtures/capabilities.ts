// The capabilities of the tests: the files of Node, the logs that collect their lines, and a fake
// aula-voice model with the real G2P. A test gives the lines it collects; a line it does not
// collect is dropped, as the copies this replaces did.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";

import {
  type AulaVoiceModel,
  type AulaVoiceParts,
  britishPhonemizer,
  KOKORO_VOCAB,
  processRunStorage,
  runStorageCapabilities,
} from "aula-voice";

/** The files of a test (`FsCapability`): Node's promises, with the sync reads the capability
 * takes. */
export const testFs = { ...fs, existsSync, statSync, readFileSync };

/** The tagger of a pt-BR root (`TaggerPtCapability`): the roots of the tests are not pt-BR. */
export const noTaggerPt = (): Promise<void> => Promise.reject(new Error("the roots of the tests are not pt-BR"));

/** A log that collects `out` and `write` in `lines`, and `err` in `errLines`: in `lines` by
 * default, or dropped when `errLines` is `null`. */
export function collectingLog(lines: string[], errLines: string[] | null | undefined) {
  return {
    out: (line: string) => void lines.push(line),
    write: (text: string) => void lines.push(text),
    err: errLines == null ? () => undefined : (line: string) => void errLines.push(line),
  };
}

/** A log that collects only `out` in `lines` (`write` is dropped): a test of `aula web` or
 * `aula site` reads the printed lines. `err` goes to `errLines`, in `lines` by default, or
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

/** A fake aula-voice model: each token lasts `frames` frames (300 samples each), with a flat
 * audio of 0.25. The words and their times come from the real G2P in `fakeParts`. */
function fakeModel(frames: number): AulaVoiceModel {
  return {
    speak: (ids) => ({
      audio: new Float32Array(ids.length * 300 * frames).fill(0.25),
      durations: ids.map(() => frames),
    }),
    durations: (ids) => ids.map(() => frames),
  };
}

/** The phonemizer of the fake narrator: the real British G2P, keeping Kokoro's tokens. */
export const testPhonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()), {});

/** The parts of the fake narrator `speakAulaVoice` takes: `fakeModel(frames)` and the real G2P. */
export function fakeParts(frames: number): AulaVoiceParts {
  return { model: fakeModel(frames), phonemize: testPhonemize, language: "en" };
}

/** The run storage of the fake narrator: the process store, as the tests that timed cues with it
 * had. */
export const fakeStorage = runStorageCapabilities(processRunStorage);
