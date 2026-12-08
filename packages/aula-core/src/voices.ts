// The voices that a run can pick (`--voice` of the CLI, the player's settings; a project gives
// only a default, `defineProject({ recommendedNarrator })`): their ids. The table of each
// voice (its files, its language and its card) is `VOICES` of @beff/aula-narration, which has an
// entry for each id here. aula-voice is the default, and it always ships: it is the fallback of a
// page that cannot run the voice of the run.

import { PHONON_VOICE_INFO, PHONON_VOICES } from "./phonon-voices.ts";

/** The ids of the voices, in the order of the docs: aula-voice, then the Phonon voices. */
export const voices = ["aula-voice", ...PHONON_VOICES] as const;

/** A voice: one of `voices`. */
export type Voice = (typeof voices)[number];

/** The voice of a run that gives none, for a project with no `recommendedNarrator`. */
export const DEFAULT_VOICE: Voice = "aula-voice";

/** True when `value` is the id of a voice. */
export const isVoice = (value: unknown): value is Voice => voices.some((voice) => voice === value);

/** What the player's menu shows of a voice (#987): its name, its gender, its accent (the group of
 * the menu) and a description of one line. */
export interface VoiceInfo {
  name: string;
  gender: "female" | "male";
  accent: "British English" | "American English";
  description: string;
}

/** The name, the gender, the accent and the description of each voice: aula-voice first, then the
 * Phonon voices with the ones of their catalogue. aula-voice learns from Kokoro's British voice
 * bf_emma. */
export const VOICE_INFO: { readonly [V in Voice]: VoiceInfo } = {
  "aula-voice": {
    name: "aula-voice",
    gender: "female",
    accent: "British English",
    description: "Fast, and loaded by default. aula's own voice.",
  },
  ...PHONON_VOICE_INFO,
};
