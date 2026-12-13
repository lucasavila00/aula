// The aula-voice narrator (https://github.com/lucasavila00/aula-voice): Kokoro v1.0's British
// voice bf_emma, distilled into a small model (about 8.5M parameters, v0.2.13, head convnext-src)
// that gives a duration for each token. It owns its whole pipeline:
//
// 1. misaki's British G2P (in the engine: phonemize.ts) gives the phonemes of the text, and Kokoro's
//    token table (vocab.ts) gives their ids: the tokens of `aula tokens`, which the model was
//    trained on.
// 2. Each sentence of the cue (`SentencePace.sentences`) is phonemized alone and cut into batches of at most
//    `MAX_TOKENS`, at clauses first (`splitPhonemes`). No training clip is longer than 15 s, so a
//    batch is about that long.
// 3. One model call for each batch (aula's engine, aula-tts: `aula-voice-tts.ts`), with the pad
//    token 0 at both ends, gives its audio and the length of each token in frames of 300 samples.
//    The calls of a sentence go one after the other, with their pads.
// 4. The token lengths give each phoneme a start and an end: the frames of its own token. The model
//    learned durations that put each token on its own sound (aula-voice issue #81). Each given
//    word, read alone, is aligned to these phonemes (`timesOfWords`), so each word gets a start and
//    an end. These times are for the captions only.
// 5. The audio of each sentence goes to the one path of every voice (`pacedSpeech` of pace.ts): it
//    is cut to its sound (the -40 dBFS level scan) with a fixed margin on each side, and the
//    sentences go one after the other with the set pause between them. Phonon does the same, so
//    the pauses are the same for each voice.
//
// The narrator takes the words of a cue as the engine splits them (`ScriptCue.words`), joins the
// words of each sentence with one space, and phonemizes each sentence in context. It gives the
// time of each given word, in order.
//
// The model has no noise input, so every run gives the same audio. The clock of a cue (`time`) is
// read from its speech, as for each voice (`speechNarrator` of speech-narrator.ts).
//
// The predicted clock (`predictAulaVoice`, #1362) is the same pipeline with no sound: the same
// phonemes, the same calls and the same pacing, but the duration predictor alone gives the frames
// of the tokens, so the frame transformers and the sound head do not run. `aula check`, `aula
// timeline` and `aula preview` time the cues with it, whatever the voice of the run (#1384).
//
// This module is pure: the caller passes in the model and the phonemizer (node.ts in Node, the
// narrator worker of the web app in the browser).

import type { Capabilities } from "@beff/diy";
import { DEFAULT_NARRATION_LANGUAGE, type NarrationLanguage } from "@beff/aula-core";
import type { Either } from "@beff/aula-core/errors";
import { type Lexicon, phonemizeEs, phonemizeMany, phonemizePtBr, phonemizeWithUnknowns } from "@beff/aula-core/text";

import type { PhonemeTime, WordTime } from "./align.ts";
import type { AssetFile } from "./assets.ts";
import { britishPhonemizer, portuguesePhonemizer, spanishPhonemizer } from "./phonemize.ts";
import { type SentencePace, pacedSpeech, paceSpans, sentenceRanges, type Span } from "./pace.ts";
import { type CuePhonemes, getOrCompute, type RunStorageCapability } from "./run-storage.ts";
import {
  batchesFromPhonemes,
  isSound,
  type Phonemize,
  type Speech,
  spokenWords,
  timesOfWords,
  tokenize,
} from "./tokens.ts";
import { KOKORO_VOCAB } from "./vocab.ts";

/** Diy bag for per-run storage. Top-level alias for the diy analyzer. */
type RunStorageCaps = Capabilities<RunStorageCapability>;

/** The clock of one cue with no audio: the length of its speech, in samples at `sampleRate`,
 * and the time of each of its words, or null for an estimate with no word times. */
export interface Timing {
  samples: number;
  sampleRate: number;
  words: WordTime[] | null | undefined;
  /** The number of words that the narrator speaks (`spokenWords` of the phonemes of the cue):
   * a number is its words. None for an estimate. */
  spoken?: number | null | undefined;
  /** The G2P of this cue when `tryTime` or `predict` built it: the notes of `aula check` take this value. */
  cue?: CuePhonemes | null | undefined;
  /** The aula-voice clock of the same cue, set when the voice is not aula-voice: word times only,
   * so a Phonon cue brings both its clocks back in one result (#1365). */
  reference?: Timing | null | undefined;
  /** The start of the samples of each sentence (`Speech.sentences`). Null for an estimate. */
  sentences: number[] | null | undefined;
}

/** Why `prepare` refused a cue: no phonemes, or phonemes with no sound. */
export type NoSpokenKind = "no-phonemes" | "no-spoken";

/** A file of the pinned model: its name, its size and its SHA-256. */
export type ModelFile = AssetFile;

/** The release of aula-voice with the raw model (its model card is MODEL_CARD.md there). */
export const AULA_VOICE_RELEASE = "v0.2.13";

/** The raw model of the release: the float32 weights (`model.safetensors`), and the settings.
 * The release also has an f16 file, but its audio is far from that of the float32 model (about
 * 20 dB SNR median), so aula uses the float32 file. */
export const AULA_VOICE_FILES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "5cd8dfa5950c5224dc0cf44ee6563ec51f4b82fb91460563182ef6412b7f8a5f",
  },
  config: {
    path: "config.json",
    bytes: 2319,
    sha256: "aafcc3885a3679c9c2de5530cca3af5407492bc77ef29b81e0ccf655097ce01a",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file that is made from the raw model (`studentWeightFile` of avw.ts).
 * The conversion gives the same bytes on every machine, so its SHA-256 is pinned:
 * tts-tests/test/release.test.ts makes the file from the release's `model.safetensors` and
 * `config.json` and checks it. All its tensors are float32. The CLI and the page download this
 * file from `AULA_VOICE_HOST` (#956). */
export const AULA_VOICE_WEIGHTS: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "62dc1918e2c0124c673400985ff139ae98705583cc57f2b019b0cdd62c4c042f",
};

/** The host of aula-voice's weight file: the GitHub Pages site of aula-voice. Its workflow
 * downloads the file from the release `models-avw-62dc1918` and checks it. */
export const AULA_VOICE_HOST = "https://lucasavila00.github.io/aula-voice/models/aula-voice/";

/** The URL of a raw file of the release. */
export const aulaVoiceUrl = (file: ModelFile, release: string): string =>
  `https://github.com/lucasavila00/aula-voice/releases/download/${release}/${file.path}`;

/** The release of aula-voice for Brazilian Portuguese (#1429): the v0.2.13 student with no change,
 * trained from zero on Kokoro `pf_dora` (25.37 h) at step 70,000. Its `config.json` has
 * `"language": "pt-BR"` in `student_config`, a setting the engine does not use (`NOT_USED` of
 * crates/aula-tts/src/config.rs): the weight file is already per-language. */
export const AULA_VOICE_RELEASE_PT = "v0.0.1-pt-br";

/** The raw model of the pt-BR release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_PT = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "28c5436c99b6e45f44fb8dea93e77b6d483d365d5119af1222caa54cd9d84eb0",
  },
  config: {
    path: "config.json",
    bytes: 2312,
    sha256: "86e8c156a2b0cbc7a6afaf3545e23b84f650f5f78007ea8786b9583445a3e991",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file of the pt-BR model (`studentWeightFile` of avw.ts), beside
 * `AULA_VOICE_WEIGHTS`: tts-tests/test/release.test.ts makes it from the pt-BR raw files and
 * checks it against the release's ONNX export. */
export const AULA_VOICE_WEIGHTS_PT: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "6d322126e41cbc04151633d312d9e6d16d56a98fc704ff8005f2eff59587d1ea",
};

/** The host of the pt-BR weight file: the GitHub Pages site of aula-voice. */
export const AULA_VOICE_HOST_PT = "https://lucasavila00.github.io/aula-voice/models/aula-voice-pt-br/";

/** The release of aula-voice for Latin American Spanish (#1418): the v0.2.13 student with no
 * change, trained from zero on Kokoro `ef_dora` (28.36 h) at step 10,000 (run es-419-smoke). Its
 * `config.json` has `"language": "es-419"` in `student_config`, a setting the engine does not use
 * (`NOT_USED` of crates/aula-tts/src/config.rs). */
export const AULA_VOICE_RELEASE_ES = "v0.0.1-es-419";

/** The raw model of the es-419 release, beside the English one (`AULA_VOICE_FILES`). */
export const AULA_VOICE_FILES_ES = {
  model: {
    path: "model.safetensors",
    bytes: 34_108_276,
    sha256: "47eeb5daa35961eb8fd022fa8d8d46b33398d987eabcaa977fad6f34285f4378",
  },
  config: {
    path: "config.json",
    bytes: 2313,
    sha256: "1538bcc531e148c9d9a75a9bba71f16757bb57c52b05b86e925e9efa35494715",
  },
} as const satisfies Record<string, ModelFile>;

/** The engine's weight file of the es-419 model (`studentWeightFile` of avw.ts), beside
 * `AULA_VOICE_WEIGHTS`: tts-tests/test/release.test.ts makes it from the es-419 raw files and
 * checks it against the release's ONNX export. */
export const AULA_VOICE_WEIGHTS_ES: ModelFile = {
  path: "aula-voice.avw",
  bytes: 34_099_104,
  sha256: "dd1f10372983691abb9130da8e862efe86fe6f75ea759b2ceea2698d6315fb75",
};

/** The host of the es-419 weight file: the GitHub Pages site of aula-voice. Its workflow
 * downloads the file from the release `models-avw-dd1f1037` and checks it. */
export const AULA_VOICE_HOST_ES = "https://lucasavila00.github.io/aula-voice/models/aula-voice-es-419/";

/** One narration language's pipeline data (#1429, #1418): its aula-voice weight file and host,
 * its phonemizer factory, and its cue G2P for the notes of `aula check` (#1462). Every language
 * has its own aula-voice: a video never speaks with the model of another language. Dispatch on a
 * language is a lookup in `LANGUAGE_PIPES`, never a branch on its tag: a new language is a new
 * row here (and in `NARRATION_LANGUAGES` of `@beff/aula-core`), with no new branch anywhere. */
export interface LanguagePipe {
  aulaVoice: { file: ModelFile; host: string };
  phonemizer: (vocab: ReadonlySet<string>, lexicon: Lexicon) => Phonemize;
  /** The cue phonemes of `words` with this language's pipe, beside the `spoken` text. */
  cue(words: readonly string[]): Omit<CuePhonemes, "spoken">;
}

/** The pipeline data of each narration language, by tag. */
export const LANGUAGE_PIPES: Readonly<Record<NarrationLanguage, LanguagePipe>> = {
  en: {
    aulaVoice: { file: AULA_VOICE_WEIGHTS, host: AULA_VOICE_HOST },
    phonemizer: britishPhonemizer,
    cue: (words) => {
      const { phonemes, unknowns } = phonemizeWithUnknowns(words.join(" "), {});
      return { phonemes, unknowns, alonePhonemes: phonemizeMany(words, {}) };
    },
  },
  "pt-BR": {
    aulaVoice: { file: AULA_VOICE_WEIGHTS_PT, host: AULA_VOICE_HOST_PT },
    phonemizer: portuguesePhonemizer,
    cue: (words) => ({
      phonemes: phonemizePtBr(words.join(" "), {}),
      unknowns: [],
      alonePhonemes: words.map((word) => phonemizePtBr(word, {})),
    }),
  },
  "es-419": {
    aulaVoice: { file: AULA_VOICE_WEIGHTS_ES, host: AULA_VOICE_HOST_ES },
    phonemizer: spanishPhonemizer,
    cue: (words) => ({
      phonemes: phonemizeEs(words.join(" "), {}),
      unknowns: [],
      alonePhonemes: words.map((word) => phonemizeEs(word, {})),
    }),
  },
};

/** The pipeline data of `language`: its row of `LANGUAGE_PIPES`, or the default language's row
 * for a tag the table does not declare (the terminal fallback of every registry). */
export function languagePipe(language: NarrationLanguage): LanguagePipe {
  return LANGUAGE_PIPES[language] ?? LANGUAGE_PIPES[DEFAULT_NARRATION_LANGUAGE];
}

/** The aula-voice weight file and host of `language`: its row's pin. */
export function aulaVoiceOf(language: NarrationLanguage): { file: ModelFile; host: string } {
  return languagePipe(language).aulaVoice;
}

/** The pinned weight files of the languages, each once: every file a warm-up or a server may
 * have to serve. */
export const AULA_VOICE_WEIGHT_FILES: readonly ModelFile[] = [
  ...new Map(
    Object.values(LANGUAGE_PIPES)
      .map((pipe) => pipe.aulaVoice.file)
      .map((file) => [file.sha256, file] as const),
  ).values(),
];

/** The voice of the narrator in the model's `voice` input: bf_emma, Kokoro's British female
 * voice. */
const VOICE = 0;

// The language of the narrator's speech is not a constant here (#1429): it is the `language`
// of the root's `aula.json`, resolved onto the video (`AulaVideo.language` of @beff/aula-core:
// `"en"`, `"pt-BR"` or `"es-419"`). `aula export` writes it (mapped to ISO
// 639-2) on the subtitle track of the MP4, and the narrator of a video speaks with the model
// and the phonemizer of its language (`AulaVoiceParts.language`).

/** Audio samples per second, and samples per frame of a token length (fixed by the model). */
const SAMPLE_RATE = 24_000;
const HOP = 300;
/** Tokens of one model call: about 15 s of speech, the longest training clip. */
export const MAX_TOKENS = 250;

/** The model call, for the token ids of one batch (with the pads): its audio and the length of each
 * token in frames. The model always speaks at its normal speed (speed 1, in the
 * engine): another speed adds a vowel at the end of a short cue (issue #527). `durations` is the
 * same call with no audio: the duration predictor alone gives the length of each token (#1362). */
export interface AulaVoiceModel {
  speak(ids: readonly number[], voice: number): { audio: Float32Array; durations: ArrayLike<number> };
  durations(ids: readonly number[], voice: number): ArrayLike<number>;
}

/** What the pipeline needs: the model and the phonemizer (misaki for English, eSpeak NG pt-br
 * for `"pt-BR"`, eSpeak NG es-419 for `"es-419"`), of one language. `language` is the language of the speech: the cue phonemes
 * of `aula check` are built with the phonemizer of `language`, for every language (#1462). */
export interface AulaVoiceParts {
  model: AulaVoiceModel;
  phonemize: Phonemize;
  language: NarrationLanguage;
}

/** The G2P of `words` in `language`, as one value for the notes of `aula check`: one pass for
 * the cue, one alone pass per word, with that language's own phonemes (#1462). English also
 * gives the words that went to eSpeak NG (`unknowns`); a localized pipe (pt-BR, es-419) has no
 * dictionary in it — eSpeak NG reads each word by its rules — so it gives no such parts: the
 * notes name that missing data instead of guessing it. The alone phonemes are there for every
 * language, from its own pipe. */
function cuePhonemesOf(words: readonly string[], language: NarrationLanguage): CuePhonemes {
  return { spoken: words.join(" "), ...languagePipe(language).cue(words) };
}

/** Cue G2P for `words` in `language` through diy `runStorage`. Key is the language and the cue
 * spoken text (pure input): the same text reads differently in each language. The clock of the
 * sound (`tryTime` of `narratorOf`) takes it from here too (#1365). */
export function cuePhonemesFor(
  capabilities: RunStorageCaps,
  words: readonly string[],
  language: NarrationLanguage,
): CuePhonemes {
  return getOrCompute(capabilities.runStorage.cuePhonemes, `${language}\0${words.join(" ")}`, () =>
    cuePhonemesOf(words, language),
  );
}

/** The successful layout of a cue. */
interface LaidOut {
  /** The paced audio. */
  samples: Float32Array<ArrayBuffer>;
  /** The time of each word in it. */
  words: WordTime[];
  /** The number of words of the phonemes that the model speaks (`spokenWords`). */
  spoken: number;
  /** The start of the samples of each sentence in seconds (`Speech.sentences`). */
  sentences: number[];
}

/** One sentence of a cue, phonemized: its words, its phonemes, and the token ids of each of its
 * model calls. */
interface Sentence {
  own: string[];
  phonemes: string;
  batches: { ids: number[]; known: string[] }[];
}

/** The sentences of `words` at the pace `pace`: each one (`sentenceRanges`) phonemized in its own
 * pass and cut into calls of at most `MAX_TOKENS`. The caller gives the cue phonemes when its
 * clock carries them (only `predictAulaVoice` here; the sound clock's are added by `narratorOf`,
 * #1365), already built through its diy `runStorage`. A cue with no phonemes or no spoken sound
 * is a `Left`; a batch whose phonemes are not in the token table still throws. */
async function prepare(
  parts: AulaVoiceParts,
  words: readonly string[],
  pace: SentencePace,
  cue?: CuePhonemes | null | undefined,
): Promise<Either<NoSpokenKind, { cue?: CuePhonemes | null | undefined; sentences: Sentence[] }>> {
  const text = words.join(" ");
  const ranges = words.length ? sentenceRanges(pace.sentences, words.length) : [];
  const sentences = await Promise.all(
    ranges.map(async ([first, end]) => {
      const own = words.slice(first, end);
      const phonemes = await parts.phonemize(own.join(" "));
      const batches = batchesFromPhonemes(phonemes, MAX_TOKENS).map((batch) => {
        const { ids, known } = tokenize(KOKORO_VOCAB, batch);
        if (!ids.length) {
          throw new Error(
            `No phonemes of ${JSON.stringify(text)} (${JSON.stringify(batch)}) are in the model's token table`,
          );
        }
        return { ids, known };
      });
      return { own, phonemes, batches };
    }),
  );
  if (!sentences.some(({ batches }) => batches.length)) return { _tag: "Left", left: "no-phonemes" };
  if (!sentences.some(({ batches }) => batches.some(({ known }) => known.some(isSound)))) {
    return { _tag: "Left", left: "no-spoken" };
  }
  return { _tag: "Right", right: { sentences, ...(cue == null ? {} : { cue }) } };
}

/** One phoneme of a call, with the samples of the start and of the end of its token, from the
 * start of its sentence. */
interface PhonemeEdge {
  phoneme: string;
  start: number;
  end: number;
}

/** The samples of every token of one call, from the start of its sentence (`offset` samples of the
 * calls before it): phoneme i is token i + 1 of the call (after the first pad), and it has the
 * frames of its own token. */
function phonemeEdges(known: readonly string[], durations: ArrayLike<number>, offset: number): PhonemeEdge[] {
  let edge = (durations[0] ?? 0) * HOP;
  return known.map((phoneme, i) => {
    const next = edge + (durations[i + 1] ?? 0) * HOP;
    const at = { phoneme, start: offset + edge, end: offset + next };
    edge = next;
    return at;
  });
}

/** The samples of every token of one call: the sum of its frames. */
function samplesOf(durations: ArrayLike<number>): number {
  let frames = 0;
  for (let i = 0; i < durations.length; i++) frames += Number(durations[i]);
  return frames * HOP;
}

/** The time of each phoneme of one call, in seconds from the start of its sentence. */
function phonemeTimes(edges: readonly PhonemeEdge[]): PhonemeTime[] {
  return edges.map(({ phoneme, start, end }) => ({ phoneme, start: start / SAMPLE_RATE, end: end / SAMPLE_RATE }));
}

/** The speech of `words` at the pace `pace`: each sentence is phonemized in its own pass and spoken
 * in its own calls (batches of at most `MAX_TOKENS`, whole, one after the other), its words are
 * timed from its token lengths, and `pacedSpeech` joins the sentences. A cue with no phonemes or
 * no spoken sound is a `Left`. */
async function layout(
  parts: AulaVoiceParts,
  words: readonly string[],
  pace: SentencePace,
): Promise<Either<NoSpokenKind, LaidOut>> {
  const prepared = await prepare(parts, words, pace);
  if (prepared._tag === "Left") return prepared;
  const { sentences } = prepared.right;
  const sounds: Float32Array[] = [];
  const times: WordTime[][] = [];
  for (const { own, batches } of sentences) {
    const calls: Float32Array[] = [];
    const timings: PhonemeTime[] = [];
    let offset = 0;
    for (const { ids, known } of batches) {
      const spoken = parts.model.speak([0, ...ids, 0], VOICE);
      timings.push(...phonemeTimes(phonemeEdges(known, spoken.durations, offset)));
      calls.push(spoken.audio);
      offset += spoken.audio.length;
    }
    const sound = new Float32Array(offset);
    let at = 0;
    for (const call of calls) {
      sound.set(call, at);
      at += call.length;
    }
    sounds.push(sound);
    times.push(await timesOfWords(parts.phonemize, own, timings));
  }
  const paced = pacedSpeech(
    sounds,
    SAMPLE_RATE,
    pace.sentencePause,
    sentences.map(({ own }) => own.join(" ")),
    times,
  );
  return {
    _tag: "Right",
    right: {
      samples: paced.samples,
      words: paced.words ?? [],
      sentences: paced.begins.map((begin) => begin / SAMPLE_RATE),
      spoken: sentences.reduce((sum, { phonemes }) => sum + spokenWords(phonemes), 0),
    },
  };
}

/** The speech of `words` (the words of a cue) at the pace `pace`, as an Either: `Left` when the
 * cue has no phonemes or no spoken sound, and each of its words timed. This is the `make` of
 * `narratorOf`: its `speak` / `time` throw the `Left`, its `tryTime` returns it. */
export async function speakAulaVoice(
  parts: AulaVoiceParts,
  given: readonly string[],
  pace: SentencePace,
): Promise<Either<NoSpokenKind, Speech>> {
  const laid = await layout(parts, given, pace);
  if (laid._tag === "Left") return laid;
  const { samples, words, spoken, sentences } = laid.right;
  return { _tag: "Right", right: { samples, sampleRate: SAMPLE_RATE, words, spoken, sentences } };
}

/** The predicted clock of `words` as an Either (#1362): `Left` when the cue has no phonemes or no
 * spoken sound. It makes no sound: each sentence is phonemized and cut into calls as `layout`
 * does, and the duration predictor alone gives the frames of its tokens (`AulaVoiceModel.durations`).
 * The sound of a sentence is from the start of its first sound token to the end of its last one,
 * and `paceSpans` puts the margins and the pauses around it, as `pacedSpeech` does with the
 * measured sound. `aula check`, `aula timeline` and `aula preview` time every cue with it,
 * whatever the voice of the run (#1384). It builds
 * the cue phonemes once for the notes of `aula check`. Pass diy `runStorage` so the
 * same cue text can reuse pure G2P. */
export async function predictAulaVoice(
  capabilities: RunStorageCaps,
  parts: AulaVoiceParts,
  given: readonly string[],
  pace: SentencePace,
): Promise<Either<NoSpokenKind, Timing>> {
  const prepared = await prepare(parts, given, pace, cuePhonemesFor(capabilities, given, parts.language));
  if (prepared._tag === "Left") return prepared;
  const { sentences, cue } = prepared.right;
  const spans: Span[] = [];
  const times: WordTime[][] = [];
  for (const { own, batches } of sentences) {
    const edges: PhonemeEdge[] = [];
    let offset = 0;
    for (const { ids, known } of batches) {
      const durations = parts.model.durations([0, ...ids, 0], VOICE);
      edges.push(...phonemeEdges(known, durations, offset));
      offset += samplesOf(durations);
    }
    const sounds = edges.filter(({ phoneme }) => isSound(phoneme));
    const first = sounds[0];
    const last = sounds.at(-1);
    if (first == null || last == null) {
      throw new Error(`the voice gave no sound for the sentence ${JSON.stringify(own.join(" "))}`);
    }
    spans.push({ start: first.start, end: last.end });
    times.push(await timesOfWords(parts.phonemize, own, phonemeTimes(edges)));
  }
  const paced = paceSpans(spans, SAMPLE_RATE, pace.sentencePause, times);
  return {
    _tag: "Right",
    right: {
      samples: paced.length,
      sampleRate: SAMPLE_RATE,
      words: paced.words ?? [],
      spoken: sentences.reduce((sum, { phonemes }) => sum + spokenWords(phonemes), 0),
      sentences: paced.begins.map((begin) => begin / SAMPLE_RATE),
      ...(cue == null ? {} : { cue }),
    },
  };
}
