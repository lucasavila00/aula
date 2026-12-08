// The voices that a project can pick (`defineProject({ voice })`): their ids. The table of each
// voice (its files, its language and its card) is `VOICES` of @beff/aula-narration, which has an
// entry for each id here. aula-voice is the default, and it always ships: it is the fallback of a
// page that cannot run the project's voice.

/** The ids of the voices, in the order of the docs. */
export const voices = ["aula-voice"] as const;

/** A voice of a project: one of `voices`. */
export type Voice = (typeof voices)[number];

/** The voice of a project with no `voice` field. */
export const DEFAULT_VOICE: Voice = "aula-voice";

/** True when `value` is the id of a voice. */
export const isVoice = (value: unknown): value is Voice => voices.some((voice) => voice === value);
