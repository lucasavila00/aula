import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const CHECK = "../../packages/aula-video/src/check.ts";
const CH = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const CLI = "../../packages/aula-method/reference/cli.md";

export default AulaChapter({
  id: "the-words-come-first",
  heading: say`The words come first`,
  metaphor: "the chapter file with dim code tiles: a white frame reads only the rows of words.",
  camera: "breathe",
  timeline: () => [
    paragraph`aula reads the words and runs no code of a picture.`({ sources: [CHECK, CH] }),
    say`aula can read the words and leave the code alone.`,
    show`the chapter file fades in at the centre with bright code tiles; the three tiles become dim``50%`,
    say`The white frame shows the line that it reads.`,
    show`a white frame comes in from the left around the first row of words, jumps over the dim tile to the second row, and then to the third``100%`,

    paragraph`the script can be complete, and a person can hear it, before a picture moves.`({
      sources: [METHOD, CLI],
    }),
    say`So the script can be complete before any picture moves.`,
    show`the white frame fades out; the three rows of words come out of the file to the right and stand one below the other``60%`,
    say`A person can already read it, and listen to it.`,
    show`the person comes in at the right edge; a speaker comes out of the rows and stops next to the person``50%`,

    paragraph`a mistake in the text is cheap before the pictures exist.`({ sources: [METHOD] }),
    say`At this point, a wrong sentence costs only a few words.`,
    show`the speaker fades out; a red cross comes up at the second row, a new row takes the place of that row, and the cross becomes a white tick``80%`,
    say`Later, its picture must be made again too.`,
    show`the person fades out; a finished panel comes out of each row to its right; the cross comes back at the second row, and that row and its panel both fade out``80%`,
  ],
});
