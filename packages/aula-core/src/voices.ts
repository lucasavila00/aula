// The voices that a run can pick (`--voice` of the CLI, the player's settings; a project gives
// only a default, `defineProject({ recommendedNarrator })`): their ids. The table of each
// voice (its files, its language and its card) is `VOICES` of @beff/aula-narration, which has an
// entry for each id here. aula-voice is the default, and it always ships: it is the fallback of a
// page that cannot run the voice of the run.

import { PHONON_VOICES } from "./phonon-voices.ts";

/** The ids of the voices, in the order of the docs: aula-voice, then the Phonon voices. */
export const voices = ["aula-voice", ...PHONON_VOICES] as const;

/** A voice: one of `voices`. */
export type Voice = (typeof voices)[number];

/** The voice of a run that gives none, for a project with no `recommendedNarrator`. */
export const DEFAULT_VOICE: Voice = "aula-voice";

/** True when `value` is the id of a voice. */
export const isVoice = (value: unknown): value is Voice => voices.some((voice) => voice === value);
