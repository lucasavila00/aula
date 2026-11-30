import { defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

const CHAPTER = "crates/aula-engine/src/chapter.rs";
const NARRATION = "crates/aula-engine/src/narration.rs";
const LOTTIE = "crates/aula-lottie/src/lib.rs";

export default defineChapter({
  heading: "Whole frames",
  metaphor:
    "the frame grid: a ruler of grey ticks, one tick for each frame, under the green narration strip with its white word ticks.",
  rows: () => {
    return [
      paragraph`the clock counts whole frames, and each word time from the narration snaps to the nearest frame.`({
        sources: [CHAPTER, NARRATION, LOTTIE],
      }),
      say`The engine's clock does not count seconds. It counts whole frames, fifteen each second in the video.`,
      show`a frame grid of grey ticks grows from left to right across the frame`,
      say`The narration gives each word its start as an audio sample.`,
      show`a green narration strip appears above the grid, with white word ticks that fall between the frame ticks`,
      say`The engine divides by the sample rate, multiplies by the frames per second, and rounds to the nearest frame.`,
      show`each white word tick slides down onto its nearest grey frame tick`,

      paragraph`each chapter starts on the global frame grid, so the joined video never drifts from the audio.`({
        sources: [CHAPTER],
      }),
      say`Each chapter starts on its narration boundary, snapped to the same grid.`,
      show`the grid splits into two chapters at a grey boundary line; the second chapter's first tick sits on a tick of the shared grid`,
      say`So when the chapters are joined, the picture never drifts from the audio.`,
      show`the two chapters join end to end; the word ticks of the second chapter still sit on frame ticks`,

      paragraph`a play gives each animation a whole number of frames, and lasts as long as the longest.`({
        sources: [CHAPTER],
      }),
      say`When a move plays animations together, each gets its run time in whole frames, at least one.`,
      show`the narration strip leaves; two amber bars start on the same tick, a short one and a long one`,
      say`The play lasts as long as the longest. The short one holds its end state, and finish runs for all of them on the last frame.`,
      show`the short bar ends and stays full while the long bar keeps growing, then both get a finish tick on the last frame`,
      say`If a word comes later than the clock, the engine draws still frames until that word.`,
      show`an amber clock marker on the grid steps across the gap to the next word tick, one still frame at a time`,
    ];
  },
});
