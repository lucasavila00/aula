// The narrator of the Phonon voices (#934, ADR 03): Phonon 31M (English) and Phonon 40M pt
// (Brazilian Portuguese, #1438) of Gradium on its runtime
// `phonon-tts` (the raw `Model` of its WebAssembly build), with no platform in it. The CLI's
// workers (node.ts) and the player's workers give the runtime and the bytes of the files.
//
// - One call of the runtime for each sentence of the cue (the `sentences` of the script cue), with
//   its `plain` words joined with one space. The sounds go to the one path of every voice
//   (`pacedSpeech` of pace.ts, #1009). The inputs of the runtime are constants, so a cue gives the
//   same samples on each run.
// - Phonon gives no word times. aula-voice speaks the same cue (the reference), and `warp` of the
//   engine maps the start of each word of the reference to the Phonon speech. The start of each
//   sentence is an anchor: it is exact in both sounds.
// - `time` is `speak` with no samples, as for each voice (`speechNarrator`).
// - The predicted clock (`predict`, #1362) is the clock of the reference, aula-voice: Phonon does
//   not run for it.
// - The work of a cue (`Speech.work`, #1394): the seconds of the whole call, and the measure of the
//   reference speech that the call made (its work and its length): the cost of the same cue with
//   aula-voice, on the same worker at the same time. A reference that was a kept speech has none.

import { tts, fault, inStep, loadEngine, paceSpeech } from "aula-engine";
import type * as Raw from "phonon-tts/raw";

import type { Narrator, TextCue } from "./narrator.ts";
import { speechNarrator } from "./speech-narrator.ts";
import { sentenceRanges } from "./pace.ts";
import type { Speech } from "./tokens.ts";
import type { PinnedFile } from "./voices.ts";

/** The runtime: the raw module of `phonon-tts`, loaded. */
export type PhononRuntime = Pick<typeof Raw, "Model">;

/** The fixed inputs of the runtime (#934): constants of the family, not settings. The seed makes
 * its noise the same on each run. The language of the runtime is the language of the model's
 * voices. The rewrites are the runtime's `"default"` without its four rules that read digits
 * (`numbers`, `currency`, `dashed-digits`, `local-dates`): the engine's spoken step writes every
 * number, amount and date of the `plain` text as words (#1541), so aula-voice and Phonon say the
 * same words. The rules for codes, emails, URLs and abbreviations stay: aula has none. */
const QUANT = "q8";
const REWRITES = "codes,emails,urls,abbreviations,elongations";
const TEMPERATURE = 0.3;
const SEED = 4_242_424_242_424_242n;
/** The samples a second of the speech. */
const RATE = 24_000;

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

/** The language of the runtime for the voices of a language: `pt` for pt-BR, `es` for es-MX and
 * es-ES, `en` for English. */
export type PhononLanguage = "en" | "pt" | "es";

/** The runtime language of each primary subtag of a voice's language: the one lookup a voice's
 * tag goes through, by its primary subtag (`en-GB` and `en-US` are both `en`, `pt-BR` is `pt`), so
 * a new regional tag of a registered subtag needs no new branch. A subtag with no row falls back
 * to the terminal `"en"` (the `uiStrings` pattern): no voice declares one today. */
const PHONON_LANGUAGES: Readonly<Record<string, PhononLanguage>> = { en: "en", pt: "pt", es: "es" };

/** The language of the runtime for a voice whose speech is `language`. */
export const phononLanguage = (language: "en-GB" | "en-US" | "pt-BR" | "es-MX" | "es-ES"): PhononLanguage =>
  PHONON_LANGUAGES[language.split("-")[0]?.toLowerCase() ?? ""] ?? "en";

/** The model whose files are `files`: the weights, the tokenizer and the config (`VOICES`), read
 * in `language`. Nothing loads before the first voice. The steps: `runtime load`, `file <name>
 * download`, `model load`, `voice add` and `speech`. */
export function phononModel(files: readonly PinnedFile[], language: PhononLanguage, parts: PhononParts): PhononModel {
  const [weights, tokenizer, config] = files;
  if (!weights || !tokenizer || !config) return fault("a Phonon model has three files", "report it");
  const download = (name: string, file: PinnedFile): Promise<Uint8Array> =>
    step(name, `file ${fileName(file)} download`, () => parts.file(file));
  let loading: Promise<Raw.Model> | null | undefined = null;
  /** Loads the runtime and the model files, and loads the model. */
  const loadModel = async (name: string): Promise<Raw.Model> => {
    const runtime = await step(name, "runtime load", () => parts.runtime());
    const [w, t, c] = await Promise.all([weights, tokenizer, config].map((file) => download(name, file)));
    if (!w || !t || !c) return fault("a file of the Phonon model did not load", "report it");
    return step(name, "model load", () => runtime.Model.load(w, t, c, QUANT, language, REWRITES, [], "cpu"));
  };
  /** The model: the voice `name` that loads it first names the steps of its load. */
  const loaded = (name: string): Promise<Raw.Model> => (loading ??= loadModel(name));
  /** Adds the voice of `file` to the model. */
  async function addVoice(file: PinnedFile, name: string): Promise<number> {
    const [model, bytes] = await Promise.all([loaded(name), download(name, file)]);
    return step(name, "voice add", () => model.add_voice(bytes));
  }
  const voices = new Map<string, Promise<number>>();
  /** The model makes one sound at a time: each call waits for the one before it. */
  let turn: Promise<void> = Promise.resolve();
  return {
    voice: (file, name) => {
      let found = voices.get(file.path);
      if (!found) {
        found = addVoice(file, name);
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
          while (model.next_chunk() != null) {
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
 * of aula-voice `reference` (the reference of the word times). Its `tryTime` (the clock of the
 * sound) runs the reference first: that call makes and keeps the aula-voice speech of the cue,
 * builds its cue phonemes in the run storage, and gives its clock as `Timing.reference`, so the
 * Phonon speech it then makes reuses the kept reference speech (one layout per cue in the worker,
 * #1365) and the result carries both clocks. A cue with no spoken sound is the reference's `Left`
 * for each voice. Its `predict` is the reference's, as it is (#1362). */
export function phononNarrator(
  name: string,
  voice: PinnedFile,
  model: PhononModel,
  reference: () => Narrator,
  now?: (() => number) | null | undefined,
): Narrator {
  const sound = async (text: string): Promise<Float32Array> => model.sound(await model.voice(voice, name), text, name);
  const base = speechNarrator(
    async (words, text) => ({ _tag: "Right" as const, right: await speech(words, text, sound, reference()) }),
    // The predicted clock is aula-voice's, whatever the voice (#1362): Phonon does not run.
    (storage, words, text) => reference().predict(storage, words, text),
    now,
  );
  return {
    ...base,
    tryTime: async (storage, words, text) => {
      const checked = await reference().tryTime(storage, words, text);
      if (checked._tag === "Left") return checked;
      const timed = await base.tryTime(storage, words, text);
      if (timed._tag === "Left") return timed;
      return { _tag: "Right", right: { ...timed.right, reference: checked.right } };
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

/** The speech of a cue: each sentence by `sound`, paced (the engine's `paceSpeech`), and the start of each word
 * from the speech of the reference by the warp. */
async function speech(
  words: readonly string[],
  text: TextCue,
  sound: (text: string) => Promise<Float32Array>,
  reference: Narrator,
): Promise<Speech> {
  const ranges = sentenceRanges(text.sentences, text.plain.length);
  // A sign whose number has its words (`R$` of `R$ 20`) has no words of its own.
  const sentences = ranges.map(([first, end]) =>
    text.plain
      .slice(first, end)
      .filter((word) => word !== "")
      .join(" "),
  );
  const sounds = await Promise.all(sentences.map((sentence) => sound(sentence)));
  // The engine paces the speech: the voice worker loads it here, before the reference speaks.
  await loadEngine();
  const { samples, clock } = paceSpeech(sounds, sentences, undefined, text.sentencePause, RATE);
  const starts = clock.sounds ?? new Uint32Array();
  const said = await reference.speak(words, text);
  const marks = said.words.map((word) => Math.min(word, said.samples.length));
  // The start of each sentence is the start of its first sound in both speeches.
  const anchors = ranges.slice(1).map(([first], k): [number, number] => [marks[first] ?? 0, starts[k + 1] ?? 0]);
  const warped = tts.warp(said.samples, samples, Uint32Array.from(marks), anchors);
  // The measure of the reference speech that this call made (`speechNarrator` adds the work of the
  // whole call).
  const work =
    said.work == null
      ? null
      : { seconds: 0, reference: { work: said.work.seconds, seconds: said.samples.length / said.sampleRate } };
  return {
    ...(work == null ? {} : { work }),
    samples,
    sampleRate: RATE,
    sentences: [...(clock.sentences ?? [])],
    sounds: [...starts],
    words: said.words.map((_, i) => warped[i] ?? 0),
  };
}
