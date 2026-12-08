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
// - An error of a step goes up as `<voice>: <step> failed: <message>`, with the error as its
//   `cause` (#990). The steps: `runtime load`, `file <name> download`, `model load`, `voice add`
//   and `speech`.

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

/** What the narrator needs: the runtime, the bytes of a file of the voice, and the narrator of
 * aula-voice (the reference of the word times). */
export interface PhononParts {
  runtime(): Promise<PhononRuntime>;
  file(file: PinnedFile): Promise<Uint8Array>;
  reference: Narrator;
}

/** The narrator of the Phonon voice `name`, whose files are `files`: the weights, the tokenizer,
 * the config and the voice, in this order (`VOICES`). Nothing loads before the first cue. */
export function phononNarrator(name: string, files: readonly PinnedFile[], parts: PhononParts): Narrator {
  const [weights, tokenizer, config, voice] = files;
  if (!weights || !tokenizer || !config || !voice) return fault("a Phonon voice has four files", "report it");
  /** Runs the step `step` of this voice: its error says the voice and the step. */
  const step = <T>(what: string, run: () => T | Promise<T>): Promise<T> => inStep(`${name}: ${what}`, run);
  let loading: Promise<{ model: Raw.Model; voice: number }> | null = null;
  const loaded = () =>
    (loading ??= (async () => {
      const runtime = await step("runtime load", () => parts.runtime());
      const [w, t, c, v] = await Promise.all(
        [weights, tokenizer, config, voice].map((file) =>
          step(`file ${file.path.split("/").at(-1) ?? file.path} download`, () => parts.file(file)),
        ),
      );
      if (!w || !t || !c || !v) return fault("a file of the voice did not load", "report it");
      const model = await step("model load", () => runtime.Model.load(w, t, c, QUANT, LANGUAGE, REWRITES, [], "cpu"));
      return { model, voice: await step("voice add", () => model.add_voice(v)) };
    })());
  /** The model makes one sound at a time: each call waits for the one before it. An error of a
   * sound stops the narration (it is an error of the app), so the calls after it wait for good. */
  let turn: Promise<void> = Promise.resolve();
  const sound = async (text: string): Promise<Float32Array> => {
    const before = turn;
    const mine = Promise.withResolvers<void>();
    turn = mine.promise;
    await before;
    const { model, voice: index } = await loaded();
    const samples = await step("speech", async () => {
      model.start_generation(index, text, TEMPERATURE, SEED);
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
    mine.resolve();
    return samples;
  };
  /** The last speeches, by the key of their cue. */
  const kept = new Map<string, Promise<Speech>>();
  const speak = (words: readonly string[], text?: TextCue): Promise<Speech> => {
    if (text === undefined) return fault("a Phonon voice needs the text of the cue", "report it");
    const key = JSON.stringify([words, text.plain, Array.from(text.sentences)]);
    const found = kept.get(key);
    if (found) return found;
    const made = speech(words, text, sound, parts.reference);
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
      const checked = await parts.reference.tryTime(storage, words, text);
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
