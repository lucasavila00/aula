// The narrator of the Phonon voices (#934, ADR 03): Phonon 31M (English) and Phonon 40M pt
// (Brazilian Portuguese, #1438) of Gradium on its runtime
// `phonon-tts` (the raw `Model` of its WebAssembly build), with no platform in it. The CLI's
// entries give the runtime (`phonon`) and the bytes of the files (`assets.hosted`).
//
// - One call of the runtime for each sentence of the cue (the `sentences` of the script cue), with
//   its `plain` words joined with one space (`sentenceTexts` of the engine). The inputs of the
//   runtime are constants, so a cue gives the same samples on each run.
// - Phonon gives no word times. aula-voice speaks the same cue (the reference), and the engine
//   (`warpedSpeech`) paces the sounds as for every voice and maps the start of each word of the
//   reference to the Phonon speech. The start of each sentence is an anchor: it is exact in both
//   sounds.
// - `time` is `speak` with no samples, as for each voice (`speechNarrator`).
// - The predicted clock (`predict`, #1362) is the clock of the reference, aula-voice: Phonon does
//   not run for it.

import type { NarrationLanguage } from "@beff/aula";
import type { Capabilities, Capability } from "@beff/diy";
import {
  type AssetsCapability,
  catalogVoice,
  getCatalogMemoized,
  getEngineMemoized,
  fault,
  inStep,
  type RunStorageCapability,
  type PinnedFile,
  once,
} from "aula-engine";
import type * as Raw from "phonon-tts/raw";

import { cueText, type Narrator, type Speech, type TextCue } from "./narrator.ts";
import { getAulaVoiceNarratorMemoized, speechNarrator } from "./speech-narrator.ts";

/** The runtime: the raw module of `phonon-tts`, loaded. */
export type PhononRuntime = Pick<typeof Raw, "Model">;
/** Loads the runtime of the Phonon voices: Node loads its one-thread build (`requirePhonon` of
 * `aula-voice/node`), a worker of the page the build that the page compiled. */
export type PhononCapability = Capability<"phonon", () => Promise<PhononRuntime>>;
/** What a Phonon voice uses: its files, its runtime and the values of the run. */
type PhononCapabilities = Capabilities<AssetsCapability | PhononCapability | RunStorageCapability>;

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
/** Runs the step `what` for the voice `name`. */
const step = <T>(name: string, what: string, run: () => T | Promise<T>): Promise<T> => inStep(`${name}: ${what}`, run);

/** The Phonon model of one process or worker: one copy of the weights for all the Phonon voices
 * (each voice is a voice of the model, `add_voice`). It makes one sound at a time. `name` is the
 * voice that asks: an error of a step goes up as `<name>: <step> failed: <message>`, with the error
 * as its `cause` (#990). */
export interface PhononModel {
  /** Adds the voice whose file is `file` to the model, and gives its index: the first call loads the
   * model. */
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

/** The language of the runtime for a voice whose speech is `locale` (`Voice.locale`). */
export const phononLanguage = (locale: string): PhononLanguage =>
  PHONON_LANGUAGES[locale.split("-")[0]?.toLowerCase() ?? ""] ?? "en";

/** The runtime of the Phonon voices, loaded one time in the run. */
const getPhononRuntimeMemoized = (
  capabilities: Capabilities<PhononCapability | RunStorageCapability>,
): Promise<PhononRuntime> => once(capabilities, "phonon-runtime", () => capabilities.phonon());

/** The bytes of the file `file` of the voice `name`: the step `file <name> download`. */
const download = (capabilities: Capabilities<AssetsCapability>, name: string, file: PinnedFile): Promise<Uint8Array> =>
  step(name, `file ${file.name} download`, async () => {
    const got = await capabilities.assets.hosted(file);
    if (got._tag === "Left") throw new Error(got.left);
    return got.right;
  });

/** The model whose files are `files`: the weights, the tokenizer and the config (the first three
 * files of a Phonon voice of the catalog), read
 * in `language`, kept in `runStorage` by its weights. Nothing loads before the first voice. The
 * steps: `runtime load`, `file <name> download`, `model load`, `voice add` and `speech`. */
export function getPhononModelMemoized(
  capabilities: PhononCapabilities,
  files: readonly PinnedFile[],
  language: PhononLanguage,
): PhononModel {
  const [weights, tokenizer, config] = files;
  if (!weights || !tokenizer || !config) return fault("a Phonon model has three files", "report it");
  /** Loads the runtime and the model files; `name` is the voice that asks first: it names the steps
   * of the load. */
  const load = async (name: string): Promise<Raw.Model> => {
    const runtime = await step(name, "runtime load", () => getPhononRuntimeMemoized(capabilities));
    const [w, t, c] = await Promise.all([weights, tokenizer, config].map((file) => download(capabilities, name, file)));
    if (!w || !t || !c) return fault("a file of the Phonon model did not load", "report it");
    return step(name, "model load", () => runtime.Model.load(w, t, c, QUANT, language, REWRITES, [], "cpu"));
  };
  return once(capabilities, `phonon-model:${weights.sha256}`, (): PhononModel => {
    /** The model: the runtime and the model files, loaded on the first call. */
    let model: Promise<Raw.Model> | null | undefined = null;
    const loaded = (name: string): Promise<Raw.Model> => (model ??= load(name));
    /** The model makes one sound at a time: each call waits for the one before it. */
    let turn: Promise<void> = Promise.resolve();
    return {
      voice: async (file, name) => {
        const [made, bytes] = await Promise.all([loaded(name), download(capabilities, name, file)]);
        return step(name, "voice add", () => made.add_voice(bytes));
      },
      sound: async (voice, text, name) => {
        const before = turn;
        const mine = Promise.withResolvers<void>();
        turn = mine.promise;
        await before;
        try {
          const made = await loaded(name);
          return await step(name, "speech", async () => {
            made.start_generation(voice, text, TEMPERATURE, SEED);
            const frames: Float32Array[] = [];
            while (made.next_chunk() != null) {
              for (;;) {
                const frame: unknown = await made.generation_step();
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
  });
}

/** The narrator of the Phonon voice `voice` speaking `language`, kept in `runStorage`, with
 * aula-voice of `language` as its reference (the reference of the word times). Its `tryTime` (the
 * clock of the sound) runs the reference first: that call makes and keeps the aula-voice speech of
 * the cue, and gives its clock as `Timing.reference`, so the Phonon speech it then makes reuses the
 * kept reference speech (one layout per cue in the worker) and the result carries both clocks. A
 * cue with no spoken sound is the reference's `Left` for each voice. Its `predict` is the
 * reference's, as it is. */
export function getPhononNarratorMemoized(
  capabilities: PhononCapabilities,
  voice: string,
  language: NarrationLanguage,
): Narrator {
  return once(capabilities, `phonon-narrator:${voice}:${language}`, (): Narrator => {
    /** The model of the voice and the file of the voice, from the catalog. */
    const phonon = (): Promise<{ model: PhononModel; voiceFile: PinnedFile }> =>
      once(capabilities, `phonon-voice-files:${voice}`, async () => {
        const entry = catalogVoice(await getCatalogMemoized(capabilities), voice);
        const voiceFile = entry.files[3] ?? fault(`the voice ${voice} has no voice file`, "report it");
        const model = getPhononModelMemoized(capabilities, entry.files.slice(0, 3), phononLanguage(entry.locale));
        return { model, voiceFile };
      });
    const reference = getAulaVoiceNarratorMemoized(capabilities, language);
    /** The index of the voice in the model: the voice is added one time. */
    const index = async (): Promise<number> => {
      const { model, voiceFile } = await phonon();
      return once(capabilities, `phonon-voice:${voiceFile.sha256}`, () => model.voice(voiceFile, voice));
    };
    const sound = async (text: string): Promise<Float32Array> =>
      (await phonon()).model.sound(await index(), text, voice);
    const base = speechNarrator(
      async (words, text) => ({
        _tag: "Right" as const,
        right: await speech(capabilities, words, text, sound, reference),
      }),
      // The predicted clock is aula-voice's, whatever the voice: Phonon does not run.
      (words, text) => reference.predict(words, text),
    );
    return {
      ...base,
      tryTime: async (words, text) => {
        const checked = await reference.tryTime(words, text);
        if (checked._tag === "Left") return checked;
        const timed = await base.tryTime(words, text);
        if (timed._tag === "Left") return timed;
        return { _tag: "Right", right: { ...timed.right, reference: checked.right } };
      },
    };
  });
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

/** The speech of a cue: each sentence by `sound`, paced, and the start of each word from the
 * speech of the reference by the warp (`warpedSpeech` of the engine). */
async function speech(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  words: readonly string[],
  text: TextCue,
  sound: (text: string) => Promise<Float32Array>,
  reference: Narrator,
): Promise<Speech> {
  // The engine has the sentences and paces the speech.
  const { tts } = await getEngineMemoized(capabilities);
  const { sampleRate } = await getCatalogMemoized(capabilities);
  const cue = cueText(text.plain, text);
  const sounds = await Promise.all(tts.sentenceTexts(cue).map((sentence) => sound(sentence)));
  const said = await reference.speak(words, text);
  const { samples, clock } = tts.warpedSpeech(sounds, cue, {
    samples: said.samples,
    clock: {
      samples: said.samples.length,
      words: Uint32Array.from(said.words),
      ...(said.sentences == null ? {} : { sentences: Uint32Array.from(said.sentences) }),
      ...(said.sounds == null ? {} : { sounds: Uint32Array.from(said.sounds) }),
    },
  });
  return {
    samples,
    sampleRate,
    sentences: [...(clock.sentences ?? [])],
    sounds: [...(clock.sounds ?? [])],
    words: [...(clock.words ?? [])],
  };
}
