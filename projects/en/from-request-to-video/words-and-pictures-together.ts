import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";
import { wordsAndPicturesTogether } from "example-kit/request-video";

import { SENTENCE } from "./texts.ts";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "words-and-pictures-together",
  heading: say`Words and pictures together`,
  metaphor:
    "the storyboard: one frame with a sketch in it and its sentence under it, which then becomes a row of three.",
  ambientMotion: "drift",
  timeline: () => {
    const moves = wordsAndPicturesTogether(SENTENCE);
    return [
      paragraph`the script is what the narrator says.`({ sources: [CHAPTERS, MOON] }),
      say`Now the agent writes the script, the words that the narrator speaks.`,
      show`the robot fades in at the left, and a row of teal dashes comes out of it to the centre``50%`(
        moves.writeWords,
      ),
      say`One sentence says that the Moon goes around the Earth.`,
      show`the teal dashes become one readable sentence: The Moon goes around the Earth.``50%`(moves.readSentence),

      paragraph`the storyboard is a text note for each picture; this video draws the note as a sketch.`({
        sources: [CHAPTERS, METHOD, RULES],
      }),
      say`The storyboard has a note for each picture.`,
      show`the robot fades out; the sentence goes down, and the empty frame of a panel opens above it``50%`(
        moves.openFrame,
      ),
      say`A note describes the picture in words, and here it is drawn as a sketch.`,
      show`in the frame, the white sketch appears: the Sun, the Earth, the orbit and the Moon on it``60%`(
        moves.sketchNote,
      ),

      paragraph`each spoken idea gets one change on the screen, and the pictures work with the sound off.`({
        sources: [RULES],
      }),
      say`The agent writes the words and the notes together, with one change on the screen for each idea.`,
      show`the storyboard shrinks and goes to the left, and its sentence becomes teal dashes; two more storyboards come out of it to the right, with dashes too, and with the Moon farther on its orbit``70%`(
        moves.addPieces,
      ),
      say`With the sound off, the pictures must still show what happens.`,
      show`the teal words fade out; in the three sketches, one after the other, the Moon moves a part of its way``60%`(
        moves.playWithNoWords,
      ),

      paragraph`a second agent that did not write the text compares it with the sources, before any picture moves.`({
        sources: [METHOD, REVIEW],
      }),
      say`A second agent, which did not write the text, reads all of it.`,
      show`the teal words come back under the sketches; the three storyboards shrink and move to the left to make room, and a second robot comes in at the right with a page``60%`(
        moves.bringReviewer,
      ),
      say`It compares each sentence with the sources,`,
      show`the magnifier comes out of the second robot and passes from the page along the three rows of words``100%`(
        moves.compareWords,
      ),
      say`and only then can the pictures move.`,
      show`each storyboard gets a white tick, from left to right``60%`(moves.passCheck),
    ];
  },
});
