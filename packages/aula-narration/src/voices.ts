// The table of the voices (#934): one entry for each voice that a project can pick (`voices` of
// @beff/aula-core). An entry names the provider of the voice (the narrator code that runs it), the
// language of its speech, its pinned files and its card. The rest of aula does not know the provider.
//
// Each voice must meet these rules (voices.test.ts checks each entry): 24,000 samples a second,
// mono; `time` is `speak` with no samples; one start for each word of the cue; the same samples
// on each run, in Node and in the browser.

import { type NarrationLanguage, type Provider, type Voice } from "@beff/aula-core";

import { assetPath, assetUrl } from "./assets.ts";
import {
  AULA_VOICE_HOST,
  AULA_VOICE_HOST_PT,
  AULA_VOICE_RELEASE,
  AULA_VOICE_WEIGHTS,
  AULA_VOICE_WEIGHTS_PT,
} from "./aula-voice.ts";
import { PHONON_VOICES } from "./phonon-files.ts";

/** A file of a voice: its path in the asset cache (`<sha256>/<file>`), its URL on the voice's host
 * (`assetUrl`), its size and its SHA-256. Each voice has its own host (#956). */
export interface PinnedFile {
  path: string;
  url: string;
  bytes: number;
  sha256: string;
}

/** One voice of the table. */
export interface VoiceEntry {
  id: Voice;
  /** The provider of the voice: the narrator code that runs it, the first part of its id. */
  provider: Provider;
  /** The language of its speech, as a BCP 47 tag: the subtitle track of `aula export`. */
  language: "en-GB" | "en-US" | "pt-BR";
  /** The samples a second of its speech: 24,000 for each voice (the rate of the mixer). */
  sampleRate: number;
  files: readonly PinnedFile[];
  card: { name: string; source: string; license: string; licenseFile?: PinnedFile | null | undefined };
}

/** The table of the voices, by id. */
export const VOICES: { readonly [V in Voice]: VoiceEntry & { id: V } } = {
  ...PHONON_VOICES,
  "aula/aula": {
    id: "aula/aula",
    provider: "aula",
    language: "en-GB",
    sampleRate: 24_000,
    files: [
      {
        ...AULA_VOICE_WEIGHTS,
        path: assetPath(AULA_VOICE_WEIGHTS),
        url: assetUrl(AULA_VOICE_HOST, AULA_VOICE_WEIGHTS),
      },
    ],
    card: {
      name: "aula-voice",
      source: `https://github.com/lucasavila00/aula-voice/releases/tag/${AULA_VOICE_RELEASE}`,
      license: "Apache-2.0",
    },
  },
};

/** The pinned files of `voice` speaking `language` (#1429, #1418): `aula/aula` is a voice of every
 * language with the same id, and the language of the video gives its files — the English
 * aula-voice weights for `"en"`, the pt-BR ones for `"pt-BR"`. Each Phonon voice speaks one
 * language (`speaks`), so its files do not depend on the language. `"es-419"` has no pin yet
 * (#1418, section 4 gives it one), so it falls back to the voice's default files until then. */
export function voiceFiles(voice: Voice, language: NarrationLanguage): readonly PinnedFile[] {
  if (voice === "aula/aula" && language === "pt-BR") {
    return [
      {
        ...AULA_VOICE_WEIGHTS_PT,
        path: assetPath(AULA_VOICE_WEIGHTS_PT),
        url: assetUrl(AULA_VOICE_HOST_PT, AULA_VOICE_WEIGHTS_PT),
      },
    ];
  }
  return VOICES[voice].files;
}

/** The key of a voice in the key of a kept clock or speech: its id and the first 12 hex digits
 * of the SHA-256 of each file, for the language it speaks. A new pin never uses an old sound. */
export function voiceKey(voice: Voice, language: NarrationLanguage): string {
  return [voice, ...voiceFiles(voice, language).map((file) => file.sha256.slice(0, 12))].join(":");
}

/** The most words of one sentence (#934, ADR 03). A voice that reads text speaks each sentence of
 * a cue in its own call (the `sentences` of the script cue), and aula never cuts inside a
 * sentence: a longer one is the error `sentence-too-long` of `aula check`. Phonon's runtime cuts a
 * sentence only above 200 tokens, and its longest words are 9 tokens: 200 / 9, rounded down. The
 * engine has the same constant. Phonon 40M pt (#1438) has the same cut, and its tokenizer gives a
 * pt-BR word no more tokens than the English one gives an English word (8 at the 99th percentile
 * of the training words in both, 10 against 12 at the 99.9th), so the constant holds for it. */
export const CHUNK_WORDS = 22;
