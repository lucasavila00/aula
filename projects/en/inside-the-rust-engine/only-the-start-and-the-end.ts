import { AulaChapter, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

const ANIM = "../../crates/aula-mobject/src/anim.rs";
const DECLARE = "../../crates/aula-mobject/src/declare.rs";
const RATE = "../../crates/aula-mobject/src/rate.rs";

export default AulaChapter({
  id: "only-the-start-and-the-end",
  heading: say`Only the start and the end`,
  metaphor: "the outline of the Moon between two forms: a full circle at the left, and a crescent at the right.",
  camera: "breathe",
  timeline: () => [
    paragraph`the code gives the two ends of a movement, and the engine makes each picture between them.`({
      sources: [ANIM],
    }),
    say`Now the code asks the engine to turn a full Moon into a crescent.`,
    show`the leaf of the Moon fades in at the left and opens into a white round outline; a code tile comes in from above and goes into it, and a crescent outline comes out of the circle to the right``90%`,
    say`A movement like this has only a start and an end.`,
    show`the round outline and the crescent become bright, one after the other, and the space between them stays empty``60%`,
    say`The engine makes every picture between them.`,
    show`three pale outlines come up between the two, each one nearer to the crescent``70%`,

    paragraph`each point of the start has its place in the end, so the outline can change.`({
      sources: [ANIM, DECLARE],
    }),
    say`First, it puts the same number of points on both outlines.`,
    show`the pale outlines fade out; twelve amber points come up on the circle, and twelve on the crescent, in the same order``80%`,
    say`Each point at the start now has its own point at the end.`,
    show`a thin grey line goes from each point of the circle to its point of the crescent``80%`,
    say`The points travel along these lines, and the outline goes with them.`,
    show`a copy of the circle with its points leaves the circle and goes to the crescent; each point stays on its line, and the outline changes with the points``100%`,

    paragraph`a curve says how far a movement is at each moment.`({ sources: [RATE, ANIM] }),
    say`A curve says how far the movement is at each moment.`,
    show`the lines and the points fade out; the two outlines go up, and the curve grows below them from left to right``70%`,
    say`The usual curve starts slowly and ends slowly.`,
    show`a white dot goes along the curve at an even speed in time, and above it the outline goes from the circle to the crescent: slow, fast, and slow again``100%`,
  ],
});
