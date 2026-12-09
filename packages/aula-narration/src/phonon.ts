// The narrator of the Phonon voices (#934, ADR 03): Phonon 31M of Gradium on its runtime
// `phonon-tts` (the raw `Model` of its WebAssembly build), with no platform in it. The CLI's
// workers (node.ts) and the player's workers give the runtime and the bytes of the files.
//
// - One call of the runtime for each sentence of the cue (the `sentences` of the script cue), with
//   its `plain` words joined with one space. The sounds of the sentences are joined in order, with
//   no pause added and nothing cut. The inputs of the runtime are constants, so a cue gives the
//   same samples on each run.
// - Phonon gives no word times. aula-voice speaks the same cue (the reference), and `warp` of the
//   engine maps the start of each word of the reference to the Phonon speech. The start of each
//   sentence is an anchor: it is exact in both sounds.
// - `time` is `speak` with no samples. A cue costs the same for its clock and for its speech, so the
//   narrator keeps its last speeches: the speech after the clock of a cue is not made again.

import { tts } from "@beff/aula-core/run";
import { fault, inStep } from "@beff/aula-core/errors";
import type * as Raw from "phonon-tts/raw";

import type { Timing } from "./aula-voice.ts";
import type { Narrator, TextCue } from "./narrator.ts";
import type { Speech } from "./tokens.ts";
import type { PinnedFile } from "./voices.ts";

/** The runtime: the raw module of `phonon-tts`, loaded. */
export type PhononRuntime = Pick<typeof Raw, "Model">;

/** The fixed inputs of the runtime (#934): constants of the family, not settings. They are the
 * defaults of the runtime; the seed makes its noise the same on each run. */
const QUANT = "q8";
const LANGUAGE = "en";
const REWRITES = "default";
const TEMPERATURE = 0.3;
const SEED = 4_242_424_242_424_242n;
/** The samples a second of the speech. */
const RATE = 24_000;
/** The speeches that the narrator keeps. */
const KEPT = 16;

/** What the model needs: the runtime, and the bytes of a pinned file. */
export interface PhononParts {
  runtime(): Promise<PhononRuntime>;
  file(file: PinnedFile): Promise<Uint8Array>;
}

/** The name of a pinned file: the last part of its path (`<sha256>/<file>`). */
const fileName = (file: PinnedFile): string => file.path.split("/").at(-1) ?? file.path;

/** Runs the step `what` for the voice `name`. */
const step = <T>(name: string, what: string, run: () => T | Promise<T>): Promise<T> => inStep(`${name}: ${what}`, run);

/** The Phonon model of one process or worker: one copy of the weights for all the Phonon voices
 * (each voice is a voice of the model, `add_voice`). It makes one sound at a time. `name` is the
 * voice that asks: an error of a step goes up as `<name>: <step> failed: <message>`, with the error
 * as its `cause` (#990). */
export interface PhononModel {
  /** The index of the voice whose file is `file` in the model: the first call loads the model. */
  voice(file: PinnedFile, name: string): Promise<number>;
  /** The sound of `text` with the voice `voice`. */
  sound(voice: number, text: string, name: string): Promise<Float32Array>;
}

/** The model whose files are `files`: the weights, the tokenizer and the config (`VOICES`).
 * Nothing loads before the first voice. The steps: `runtime load`, `file <name> download`, `model
 * load`, `voice add` and `speech`. */
export function phononModel(files: readonly PinnedFile[], parts: PhononParts): PhononModel {
  const [weights, tokenizer, config] = files;
  if (!weights || !tokenizer || !config) return fault("a Phonon model has three files", "report it");
  const download = (name: string, file: PinnedFile): Promise<Uint8Array> =>
    step(name, `file ${fileName(file)} download`, () => parts.file(file));
  let loading: Promise<Raw.Model> | null = null;
  /** The model: the voice `name` that loads it first names the steps of its load. */
  const loaded = (name: string): Promise<Raw.Model> =>
    (loading ??= (async () => {
      const runtime = await step(name, "runtime load", () => parts.runtime());
      const [w, t, c] = await Promise.all([weights, tokenizer, config].map((file) => download(name, file)));
      if (!w || !t || !c) return fault("a file of the Phonon model did not load", "report it");
      return step(name, "model load", () => runtime.Model.load(w, t, c, QUANT, LANGUAGE, REWRITES, [], "cpu"));
    })());
  const voices = new Map<string, Promise<number>>();
  /** The model makes one sound at a time: each call waits for the one before it. */
  let turn: Promise<void> = Promise.resolve();
  return {
    voice: (file, name) => {
      let found = voices.get(file.path);
      if (!found) {
        found = (async () => {
          const [model, bytes] = await Promise.all([loaded(name), download(name, file)]);
          return step(name, "voice add", () => model.add_voice(bytes));
        })();
        voices.set(file.path, found);
      }
      return found;
    },
    sound: async (voice, text, name) => {
      const before = turn;
      const mine = Promise.withResolvers<void>();
      turn = mine.promise;
      await before;
      try {
        const model = await loaded(name);
        return await step(name, "speech", async () => {
          model.start_generation(voice, text, TEMPERATURE, SEED);
          const frames: Float32Array[] = [];
          while (model.next_chunk() !== undefined) {
            for (;;) {
              const frame: unknown = await model.generation_step();
              if (!(frame instanceof Float32Array)) break;
              frames.push(frame);
            }
          }
          return join(frames);
        });
      } finally {
        mine.resolve();
      }
    },
  };
}

/** The narrator of the Phonon voice `name`, whose file is `voice`, on `model`, with the narrator
 * of aula-voice `reference` (the reference of the word times). */
export function phononNarrator(
  name: string,
  voice: PinnedFile,
  model: PhononModel,
  reference: () => Narrator,
): Narrator {
  const sound = async (text: string): Promise<Float32Array> => model.sound(await model.voice(voice, name), text, name);
  /** The last speeches, by the key of their cue. */
  const kept = new Map<string, Promise<Speech>>();
  const speak = (words: readonly string[], text?: TextCue): Promise<Speech> => {
    if (text === undefined) return fault("a Phonon voice needs the text of the cue", "report it");
    const key = JSON.stringify([words, text.plain, Array.from(text.sentences)]);
    const found = kept.get(key);
    if (found) return found;
    const made = speech(words, text, sound, reference());
    kept.set(key, made);
    for (const old of kept.keys()) {
      if (kept.size <= KEPT) break;
      kept.delete(old);
    }
    return made;
  };
  const time = async (words: readonly string[], text?: TextCue): Promise<Timing> => {
    const { samples, sampleRate, words: times } = await speak(words, text);
    return { samples: samples.length, sampleRate, words: times };
  };
  return {
    speak,
    time,
    tryTime: async (storage, words, text) => {
      // aula-voice's check of the cue: a cue with no spoken sound is a Left for each voice.
      const checked = await reference().tryTime(storage, words, text);
      if (checked._tag === "Left") return checked;
      return { _tag: "Right", right: await time(words, text) };
    },
  };
}

/** The samples of `frames`, one after the other. */
function join(frames: readonly Float32Array[]): Float32Array {
  const out = new Float32Array(frames.reduce((sum, frame) => sum + frame.length, 0));
  let at = 0;
  for (const frame of frames) {
    out.set(frame, at);
    at += frame.length;
  }
  return out;
}

/** The samples of one frame of the onset: 10 ms. */
const FRAME = 240;
/** A frame is sound when its level is this share of the loudest frame of the piece. */
const SOUND = 0.05;

/** The first sample of the first frame of `piece` that is sound, not silence. */
function onset(piece: Float32Array | undefined): number {
  if (!piece) return 0;
  const levels: number[] = [];
  for (let at = 0; at + FRAME <= piece.length; at += FRAME) {
    let power = 0;
    for (let i = at; i < at + FRAME; i++) power += (piece[i] ?? 0) ** 2;
    levels.push(Math.sqrt(power / FRAME));
  }
  const loudest = Math.max(0, ...levels);
  const first = levels.findIndex((level) => level > SOUND * loudest);
  return first < 0 ? 0 : first * FRAME;
}

/** The speech of a cue: each sentence by `sound`, joined, and the start of each word from the
 * speech of the reference by the warp. */
async function speech(
  words: readonly string[],
  text: TextCue,
  sound: (text: string) => Promise<Float32Array>,
  reference: Narrator,
): Promise<Speech> {
  const starts = Array.from(text.sentences);
  const pieces = await Promise.all(
    starts.map((start, k) => sound(text.plain.slice(start, starts[k + 1] ?? text.plain.length).join(" "))),
  );
  const samples = join(pieces);
  const offsets: number[] = [];
  let at = 0;
  for (const piece of pieces) {
    offsets.push(at);
    at += piece.length;
  }
  const said = await reference.speak(words);
  const marks = said.words.map((word) => Math.min(Math.round(word.start * RATE), said.samples.length));
  // The start of each sentence: the first word in the reference, and the onset of the sound of
  // the sentence in the speech (the runtime starts each sound with a short silence).
  const anchors = starts
    .slice(1)
    .map((start, k): [number, number] => [marks[start] ?? 0, (offsets[k + 1] ?? 0) + onset(pieces[k + 1])]);
  const warped = tts.warp(said.samples, samples, Uint32Array.from(marks), anchors);
  return {
    samples,
    sampleRate: RATE,
    words: said.words.map((word, i) => ({
      text: word.text,
      start: (warped[i] ?? 0) / RATE,
      end: (warped[i + 1] ?? samples.length) / RATE,
    })),
  };
}
