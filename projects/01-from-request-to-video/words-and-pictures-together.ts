import { AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const CHAPTERS = "docs/agents/chapters.md";
const METHOD = "packages/aula-method/METHOD.md";
const RULES = "packages/aula-method/RULES.md";
const REVIEW = "packages/aula-method/REVIEW.md";

export default AulaChapter({
  id: "words-and-pictures-together",
  heading: say`Words and pictures together`,
  metaphor:
    "the timeline column: one chapter as a stack of tiles, teal say tiles for the words and amber show tiles for the notes, each show tile with an empty socket that waits for its picture.",
  camera: "breathe",
  timeline: () => {
    return [
      paragraph`the script is a set of chapters, each a file of items in time order, and a paragraph holds one mechanism.`({
        sources: [METHOD, RULES, CHAPTERS],
      }),
      say`Next the agent writes the script, as a set of chapters with one idea each.`,
      show`the Script tile of the small chain at the top drops down and opens into a grey folder with a row of five chapter tiles``40%`,
      say`Each chapter is a TypeScript file that lists its items in time order.`,
      show`the other chapter tiles leave; the one that is left opens into a vertical column of grey paragraph bars, each followed by teal say tiles``90%`,
      say`A paragraph holds one mechanism, in two to four sentences.`,
      show`a grey bracket closes around the first paragraph bar and its three say tiles``40%`,

      paragraph`a say item holds the next spoken words, and the says of a paragraph are spoken in one run.`({
        sources: [CHAPTERS],
      }),
      say`A say item holds the next words of the narration.`,
      show`the bracket leaves; the first teal say tile widens, and short teal word lines fill it from the left``40%`,
      say`The narrator speaks the says of a paragraph in one run, with no pause.`,

      paragraph`a show item under a say holds a note of what the picture does.`({
        sources: [CHAPTERS, METHOD],
      }),
      say`Under a say, a show item holds the storyboard: a note of what the picture does.`,
      show`an amber show tile with an empty socket at its right slides in under the say tile, and a teal note line fills it``50%`,
      say`Its socket stays empty until the animation.`,
      show`an amber show tile with an empty socket slides in under each other say tile of the column``40%`,

      paragraph`the agent writes the words and the notes together, so each spoken idea gets one visible change, and the picture works with the sound off.`({
        sources: [RULES],
      }),
      say`The agent writes the words and the notes together, one change on screen for each spoken idea.`,
      show`a grey line joins each say tile to the show tile under it, from the top of the column to the bottom``100%`,
      say`The picture shows the mechanism, so a viewer with the sound off still sees what happens.`,
      show`a small video frame appears at the right of the column; inside it a grey square grows, and four small tiles fill it, with no text``60%`,

      paragraph`a second agent with no memory of the writing checks the text against the sources, before any animation.`({
        sources: [METHOD, REVIEW],
      }),
      say`A second agent then reviews the text, with no memory of writing it.`,
      show`the small frame leaves; a second white agent figure appears at the right, and thin grey lines run from it to the column and to a small stack of source pages``60%`,
      say`It checks each claim against the sources, and the animation waits for its pass.`,
      show`in the small chain at the top, the check bar after the Storyboard tile lifts``40%`,
    ];
  },
});
