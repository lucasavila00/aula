// The table of the voices (#934): one entry for each voice that a project can pick (`voices` of
// @beff/aula-core). An entry names the family of narrator code that runs it, the language of its
// speech, its pinned files and its card. The rest of aula does not know the family.
//
// Each voice must meet these rules (voices.test.ts checks each entry): 24,000 samples a second,
// mono; `time` is `speak` with no samples; one start for each word of the cue; the same samples
// on each run, in Node and in the browser.

import type { Voice } from "@beff/aula-core";

import { AULA_VOICE_FILES, AULA_VOICE_RELEASE, aulaVoiceUrl } from "./aula-voice.ts";
import { PHONON_MODEL, PHONON_VOICE_FILES } from "./phonon-files.ts";

/** A file of a voice: its path in the models folder, its URL, its size and its SHA-256. */
export interface PinnedFile {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
}

/** The family of narrator code that runs a voice. */
export type VoiceFamily = "aula-voice" | "phonon";

/** One voice of the table. */
export interface VoiceEntry {
  id: Voice;
  family: VoiceFamily;
  /** The language of its speech, as a BCP 47 tag: the subtitle track of `aula export`. */
  language: "en-GB" | "en-US";
  /** The samples a second of its speech: 24,000 for each voice (the rate of the mixer). */
  sampleRate: number;
  files: readonly PinnedFile[];
  card: { name: string; source: string; license: string; licenseFile?: PinnedFile };
}

/** The entry of each Phonon voice (#934): Phonon 31M of Gradium on the runtime `phonon-tts`, with
 * the files of the model and the file of the voice. */
const phonon = Object.fromEntries(
  Object.entries(PHONON_VOICE_FILES).map(([id, voice]): [string, VoiceEntry] => [
    id,
    {
      id: id as Voice,
      family: "phonon",
      language: voice.locale === "en-gb" ? "en-GB" : "en-US",
      sampleRate: 24_000,
      files: [PHONON_MODEL.weights, PHONON_MODEL.tokenizer, PHONON_MODEL.config, voice.file],
      card: {
        name: `Phonon 31M, voice ${voice.name}`,
        source: "https://huggingface.co/gradium/phonon-31m-en",
        license: "Apache-2.0",
        licenseFile: PHONON_MODEL.license,
      },
    },
  ]),
) as { readonly [V in Exclude<Voice, "aula-voice">]: VoiceEntry & { id: V } };

/** The table of the voices, by id. */
export const VOICES: { readonly [V in Voice]: VoiceEntry & { id: V } } = {
  ...phonon,
  "aula-voice": {
    id: "aula-voice",
    family: "aula-voice",
    language: "en-GB",
    sampleRate: 24_000,
    files: [AULA_VOICE_FILES.model, AULA_VOICE_FILES.config].map((file) => ({
      ...file,
      path: `aula-voice/${AULA_VOICE_RELEASE}/${file.path}`,
      url: aulaVoiceUrl(file),
    })),
    card: {
      name: "aula-voice",
      source: `https://github.com/lucasavila00/aula-voice/releases/tag/${AULA_VOICE_RELEASE}`,
      license: "Apache-2.0",
    },
  },
};

/** The key of a voice in the key of a kept clock or speech: its id and the first 12 hex digits
 * of the SHA-256 of each file. A new pin never uses an old sound. */
export function voiceKey(voice: Voice): string {
  const entry = VOICES[voice];
  return [entry.id, ...entry.files.map((file) => file.sha256.slice(0, 12))].join(":");
}

/** The most words of one sentence (#934, ADR 03). A voice that reads text speaks each sentence of
 * a cue in its own call (the `sentences` of the script cue), and aula never cuts inside a
 * sentence: a longer one is the error `sentence-too-long` of `aula check`. Phonon's runtime cuts a
 * sentence only above 200 tokens, and its longest words are 9 tokens: 200 / 9, rounded down. The
 * engine has the same constant. */
export const CHUNK_WORDS = 22;
