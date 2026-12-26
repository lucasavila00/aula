import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CH = "../../packages/aula-method/reference/chapters.md";
const NARR = "../../packages/aula-method/reference/narration.md";
const G2P = "../../crates/aula-voice-g2p/src/lib.rs";
const TTS = "../../crates/aula-voice-tts/src/model.rs";
const ALIGN = "../../crates/aula-voice-tts/src/align.rs";
const RULES = "../../packages/aula-method/RULES.md";

export default AulaChapter({
  id: "words-become-times",
  heading: say`Words become times`,
  metaphor:
    "the speech: a row of green bars that grows from the sounds of the words, with a white mark where each word starts.",
  camera: "drift",
  timeline: () => [
    paragraph`a picture can follow a word only when the time of the word is known.`({ sources: [CH, NARR] }),
    say`A picture can follow a word only when aula knows its time.`,
    show`the sentence The Moon goes around the Earth. fades in at the centre, and a finished panel fades in above it, with the Moon at rest``50%`,
    say`That time comes from the voice.`,
    show`the panel fades out; a green speaker comes in at the left of the sentence``60%`,

    paragraph`the words are first written as sounds.`({ sources: [G2P, NARR] }),
    say`First, aula turns each word into its sounds.`,
    show`the speaker fades out; the word Moon comes out of the sentence and grows below it, and the sentence goes up``60%`,
    say`The word Moon has three.`,
    show`three teal tiles of the same width come out of the word, one after the other, with the signs of its sounds``80%`,

    paragraph`the voice gives each sound a length, and the lengths together give the start of each word.`({
      sources: [TTS, ALIGN, NARR],
    }),
    say`Then the voice gives each sound its own length.`,
    show`each of the three tiles changes to the width of the length that the voice gives it, from left to right``70%`,
    say`aula adds up the lengths of all the sounds before a word.`,
    show`the tiles shrink into their place in a row of green bars, which grows to the left and to the right into the speech of the whole sentence, below the words``70%`,
    say`The sum is the moment when that word starts.`,
    show`a white tick comes down from each word of the sentence to its start in the bars, from left to right``90%`,

    paragraph`aula speaks each sentence alone and puts one second of silence between two sentences.`({
      sources: [NARR, RULES],
    }),
    say`The voice speaks each sentence alone.`,
    show`the sentence fades out, and the bars with their ticks shrink and go to the left; the bars of a second sentence come in at the right``60%`,
    say`aula puts one second of silence between two of them, so the viewer has time to look.`,
    show`the second group moves until the gap between the two groups is one second wide, and a dashed green line fills the gap``50%`,
  ],
});
