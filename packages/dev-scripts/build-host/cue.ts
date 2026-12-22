// The cue that the build host and Node both speak.

/** The voices, by the name of their output files: the default voice of English and a Phonon voice. */
export const VOICES = { aula: "aula/george", phonon: "phonon/maeve" };
const WORDS = ["Now", "double", "the", "length", "of", "each", "side."];
export const CUE = { plain: WORDS, sentences: [0], sentencePause: 1 };
