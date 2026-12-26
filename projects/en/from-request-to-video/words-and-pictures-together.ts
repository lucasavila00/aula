import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import { comeOut, goAround, magnifier, mark, page, panel, robot, sentence, words } from "./assets.ts";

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
  camera: "drift",
  timeline: () => {
    const agent = robot(2.2).moveTo([-5.4, 0.5]);
    const dashes = words(6, 0.22).moveTo([0.8, 0.5]);
    const spoken = sentence(44).moveTo([0.8, 0.5]);
    // Three pieces of the storyboard. The first one is large before the two others come.
    const places = [-4.5, 0, 4.5];
    const angles = [0.9, 2, 3.1];
    const first = panel(5, "sketch", angles[0]).moveTo([0, 0.85]);
    const others = [1, 2].map((i) => panel(3.9, "sketch", angles[i]).moveTo([places[i] ?? 0, 0.8]));
    const sketches = [first, ...others];
    const rowAt = (x: number) => words(3, 0.16).moveTo([x, -0.75]);
    const firstRow = rowAt(-4.5);
    const otherRows = [rowAt(0), rowAt(4.5)];
    const rows = [firstRow, ...otherRows];
    // The second robot and its page wait at the right of the frame.
    const reviewer = robot(2).moveTo([10.8, 0.5]);
    const source = page(2).moveTo([8.75, 0.4]);
    const glass = magnifier(0.9).moveTo([3.85, 0.2]);
    const tickX = [-5.05, -1.85, 1.35];
    const ticks = tickX.map((x) => mark(true, 0.55).moveTo([x + 1, 1.4]));

    return [
      paragraph`the script is what the narrator says.`({ sources: [CHAPTERS, MOON] }),
      say`Now the agent writes the script, the words that the narrator speaks.`,
      show`the robot fades in at the left, and a row of teal dashes comes out of it to the centre``50%`((s) => {
        s.play(m.FadeIn(agent), { runTime: 0.7 });
        s.play(comeOut(dashes, agent), { runTime: 1.1 });
      }),
      say`One sentence says that the Moon goes around the Earth.`,
      show`the teal dashes become one readable sentence: The Moon goes around the Earth.``50%`((s) => {
        s.play(m.FadeOut(dashes), { runTime: 0.5 });
        s.play(m.FadeIn(spoken), { runTime: 0.6 });
      }),

      paragraph`the storyboard is a text note for each picture; this video draws the note as a sketch.`({
        sources: [CHAPTERS, METHOD, RULES],
      }),
      say`The storyboard has a note for each picture.`,
      show`the robot fades out; the sentence goes down, and the empty frame of a panel opens above it``50%`((s) => {
        s.play(m.FadeOut(agent), { runTime: 0.5 });
        s.play(spoken.animate.scale(0.9).moveTo([0, -1.35]), m.FadeIn(first.frame, { shift: m.DOWN }), { runTime: 1 });
      }),
      say`A note describes the picture in words, and here it is drawn as a sketch.`,
      show`in the frame, the white sketch appears: the Sun, the Earth, the orbit and the Moon on it``60%`((s) => {
        s.play(
          m.LaggedStart(m.FadeIn(first.sun), m.FadeIn(first.earth), m.FadeIn(first.orbit), m.FadeIn(first.moon), {
            lagRatio: 0.5,
          }),
        );
      }),

      paragraph`each spoken idea gets one change on the screen, and the pictures work with the sound off.`({
        sources: [RULES],
      }),
      say`The agent writes the words and the notes together, with one change on the screen for each idea.`,
      show`the storyboard shrinks and goes to the left, and its sentence becomes teal dashes; two more storyboards come out of it to the right, with dashes too, and with the Moon farther on its orbit``70%`(
        (s) => {
          s.play(m.FadeOut(spoken), { runTime: 0.5 });
          s.play(first.animate.scale(0.78).moveTo([-4.5, 0.8]), comeOut(firstRow, spoken), { runTime: 1.1 });
          s.play(...others.map((sketch) => comeOut(sketch, first)), ...otherRows.map((row) => comeOut(row, firstRow)), {
            runTime: 1.2,
          });
        },
      ),
      say`With the sound off, the pictures must still show what happens.`,
      show`the teal words fade out; in the three sketches, one after the other, the Moon moves a part of its way``60%`(
        (s) => {
          s.play(...rows.map((row) => m.FadeOut(row)), { runTime: 0.6 });
          s.play(
            m.LaggedStart(...sketches.map((sketch, i) => goAround(sketch, angles[i] ?? 0, 1.1)), { lagRatio: 0.7 }),
          );
        },
      ),

      paragraph`a second agent that did not write the text compares it with the sources, before any picture moves.`({
        sources: [METHOD, REVIEW],
      }),
      say`A second agent, which did not write the text, reads all of it.`,
      show`the teal words come back under the sketches; the three storyboards shrink and move to the left to make room, and a second robot comes in at the right with a page``60%`(
        (s) => {
          s.play(...rows.map((row) => m.FadeIn(row)), { runTime: 0.6 });
          s.play(
            m
              .VGroup(...sketches, ...rows)
              .animate.scale(0.71)
              .moveTo([-2.2, 0.5]),
            { runTime: 0.9 },
          );
          s.play(m.VGroup(reviewer, source).animate.shift([-5, 0]), { runTime: 0.9 });
        },
      ),
      say`It compares each sentence with the sources,`,
      show`the magnifier comes out of the second robot and passes from the page along the three rows of words``100%`(
        (s) => {
          const over = (row: m.Mobject) => row.getCenter();
          s.play(comeOut(glass, reviewer), { runTime: 0.5 });
          s.play(m.Wait(0.5));
          s.play(glass.animate.moveTo(over(rows[2] ?? source)), { runTime: 0.7 });
          s.play(glass.animate.moveTo(over(firstRow)), { runTime: 1.1 });
        },
      ),
      say`and only then can the pictures move.`,
      show`each storyboard gets a white tick, from left to right``60%`((s) => {
        s.play(m.FadeOut(glass), { runTime: 0.5 });
        s.play(m.LaggedStart(...ticks.map((tick) => m.GrowFromCenter(tick)), { lagRatio: 0.5 }), { runTime: 1.2 });
      }),
    ];
  },
});
