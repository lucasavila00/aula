import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const AUDIT = "crates/aula-engine/src/audit.rs";
const CHAPTER = "crates/aula-engine/src/chapter.rs";
const SCREEN = "crates/aula-engine/src/screen.rs";
const STORYBOARD = "crates/aula-project/src/storyboard.rs";
const ESTIMATE = "crates/aula-project/src/narration.rs";
const DIAGNOSTIC = "crates/aula-diagnostic/src/lib.rs";

export default defineChapter({
  heading: "Checks on every play",
  metaphor:
    "a frame under inspection: each text on it gets a grey measuring box, and a box that breaks a rule turns red and points a red line at its chapter line.",
  rows: () => {
    return [
      paragraph`after every play, the engine measures each visible text on the frame.`({ sources: [AUDIT, CHAPTER] }),
      say`After every play, the engine looks at the frame that the play left.`,
      show`a frame outline appears with three short labels and an arrow on it`,
      say`It measures each text that you can see, and puts a box around it.`,
      show`a thin grey measuring box appears around each of the three labels`,

      paragraph`a text that is too small, outside the frame, too near another text, under an arrow, or on screen for less than one and a half seconds is a finding.`({
        sources: [AUDIT],
      }),
      say`A text smaller than size fourteen is a finding.`,
      show`one label shrinks, and its measuring box turns red`,
      say`So is a text that leaves the frame.`,
      show`the first label grows back to its size with a grey box; a second label slides past the frame edge, and its box turns red`,
      say`So are two texts nearer than six hundredths of a unit.`,
      show`the second label slides back into the frame with a grey box; then the first two labels slide together until their boxes almost touch, and both boxes turn red`,
      say`So is an arrow that crosses a text.`,
      show`the two labels move apart with grey boxes; the arrow swings across the third label, and that box turns red`,
      say`A text that leaves the screen in less than one and a half seconds is too brief to read.`,
      show`the labels go back to grey; one label fades out early, and a short red bar under it marks the time it was on screen`,

      paragraph`each finding points at the chapter line of the call that caused it.`({ sources: [AUDIT, DIAGNOSTIC] }),
      say`Each finding carries the file and line of the call that played it, so it points at your chapter.`,
      show`a grey file and line tag appears at the left, and a red line runs from the red bar to the tag`,

      paragraph`the timing checks run on the text alone, with times estimated from its length.`({
        sources: [STORYBOARD, ESTIMATE, CHAPTER],
      }),
      say`The timing checks need no voice. aula estimates the times from the text alone, at seventeen point four characters each second.`,
      show`the frame leaves; a grey time line appears with three move ticks on it, spaced by the length of their sentences`,
      say`Two moves of one paragraph that start less than one point two seconds apart are a finding.`,
      show`the second and third move ticks are close together, and the short gap between them turns red`,

      paragraph`the engine records the texts and dashed shapes of each paragraph, and a framework's check gives them a meaning.`({
        sources: [SCREEN],
      }),
      say`The engine also records which texts and dashed shapes were on screen during each paragraph.`,
      show`the time line leaves; under each paragraph of a short row, a small stack of grey text boxes and one dashed shape collects`,
      say`It does not judge them. A framework's paragraph check gives them a meaning.`,
      show`one stack passes into a grey check box at the right, which marks a dashed shape red`,
    ];
  },
});
