import { AulaIntro, pronounce, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { intro } from "example-kit/request-video";

const README = "../../README.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaIntro({
  metaphor: "the laptop with the Moon video: what the words of a person become.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = intro();
    return [
      paragraph`a person gets a video from plain words, with no code.`({ sources: [README, METHOD, MOON] }),
      say`The Moon goes around the Earth on this screen, with its bright half to the ${pronounce("Sun", { ipa: "ˈsʌn" })}.`,
      show`a laptop fades in at the centre; on its screen, the Moon goes more than half of the way around the Earth, its lit half always to the Sun``20%`(
        moves.theMoonGoesAround,
      ),
      say`A person asked for it in plain words, and wrote no code.`,
      show`the laptop becomes smaller and goes to the right; the person comes in at the left, and a bubble with the Moon in it comes out of the person``30%`(
        moves.aPersonAsked,
      ),
      say`This video follows that request, from the words to the screen.`,
      show`the person fades out; the bubble goes to the left edge and the laptop to the right edge, and an arrow grows from the bubble to the laptop``30%`(
        moves.fromTheWordsToTheScreen,
      ),
    ];
  },
});
