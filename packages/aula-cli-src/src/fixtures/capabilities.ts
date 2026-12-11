// The capabilities of the tests: the files of Node, the logs that collect their lines, and a fake
// aula-voice model with the real G2P. A test gives the lines it collects; a line it does not
// collect is dropped, as the copies this replaces did.

import { existsSync, readFileSync, statSync } from "node:fs";
import * as fs from "node:fs/promises";
import path from "node:path";

import {
  type AulaVoiceModel,
  type AulaVoiceParts,
  britishPhonemizer,
  KOKORO_VOCAB,
  type Narrators,
  oneNarrator,
  processRunStorage,
  runStorageCapabilities,
} from "@beff/aula-narration";

import type { RenderLike } from "../capabilities.ts";

/** The files of a test (`FsCapability`): Node's promises, with the sync reads the capability
 * takes. */
export const testFs = { ...fs, existsSync, statSync, readFileSync };

/** A log that collects `out` and `write` in `lines`, and `err` in `errLines`: in `lines` by
 * default, or dropped when `errLines` is `null`. */
export function collectingLog(lines: string[], errLines: string[] | null = lines) {
  return {
    out: (line: string) => void lines.push(line),
    write: (text: string) => void lines.push(text),
    err: errLines === null ? () => undefined : (line: string) => void errLines.push(line),
  };
}

/** A log that collects only `out` in `lines` (`write` is dropped): a test of `aula web` or
 * `aula site` reads the printed lines. `err` goes to `errLines`, in `lines` by default, or
 * dropped when it is `null`. */
export function lineLog(lines: string[], errLines: string[] | null = lines) {
  return {
    out: (line: string) => void lines.push(line),
    write: () => undefined,
    err: errLines === null ? () => undefined : (line: string) => void errLines.push(line),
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
function fakeModel(frames = 1): AulaVoiceModel {
  return {
    speak: (ids) => ({
      audio: new Float32Array(ids.length * 300 * frames).fill(0.25),
      durations: ids.map(() => frames),
    }),
  };
}

/** The phonemizer of the fake narrator: the real British G2P, keeping Kokoro's tokens. */
export const testPhonemize = britishPhonemizer(new Set(KOKORO_VOCAB.keys()));

/** The parts of the fake narrator `tryTimeAulaVoice` takes: `fakeModel(frames)` and the real G2P. */
export function fakeParts(frames = 1): AulaVoiceParts {
  return { model: fakeModel(frames), phonemize: testPhonemize };
}

/** The run storage of the fake narrator: the process store, as the tests that timed cues with it
 * had. */
export const fakeStorage = runStorageCapabilities(processRunStorage);

/** A narrator that times a cue by its length (6 samples a character at 100 a second, no word
 * times) and never speaks: the clock of `aula check` and of the article stills (#1265) in the
 * tests of `aula site` and `aula web`, with no model. */
export const fakeNarrator: Narrators = oneNarrator({
  speak: () => Promise.reject(new Error("the fake narrator does not speak")),
  time: (words) =>
    Promise.resolve({ samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null }),
  tryTime: async (_capabilities, words) => ({
    _tag: "Right" as const,
    right: { samples: words.join(" ").length * 6, sampleRate: 100, sentences: null, words: null },
  }),
});

/** A renderer that writes each tile of a page as a file under its folder (its name and frame,
 * then the bytes of its scene, so two runs of one scene give the same bytes) and the sheet:
 * `RenderLike` for the tests of `aula site` and `aula web` (#1265), with no worker pool. */
export const fakeRender: RenderLike = {
  pictures: async ({ scene, out, page }) => {
    const sceneBytes = await fs.readFile(scene);
    const folder = path.join(out, page.folder);
    await fs.mkdir(folder, { recursive: true });
    for (const tile of page.tiles) {
      const head = new TextEncoder().encode(`png ${tile.name} ${String(tile.frame)}\n`);
      const bytes = new Uint8Array(head.length + sceneBytes.length);
      bytes.set(head);
      bytes.set(sceneBytes, head.length);
      await fs.writeFile(path.join(folder, `${tile.name}.png`), bytes);
    }
    const sheet = path.join(folder, page.sheet);
    await fs.writeFile(sheet, sceneBytes);
    return sheet;
  },
  clip: () => Promise.resolve(),
};
