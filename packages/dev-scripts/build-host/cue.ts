// The cue that the build host and Node both speak.

/** The default voice of English. */
export const VOICE = "aula/george";
/** The name of its weight file in the files of the build. */
export const WEIGHTS = "voice.avw";
const WORDS = ["Now", "double", "the", "length", "of", "each", "side."];
export const CUE = { plain: WORDS, sentences: [0], sentencePause: 1 };
