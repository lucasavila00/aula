import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import { after, code, comeOut, goAround, magnifier, mark, panel, robot } from "./assets.ts";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`Code draws each note`,
  metaphor: "the panel: code turns the white sketch in it into a finished picture that moves.",
  camera: "drift",
  timeline: () => {
    // The Moon starts at this angle of its orbit, and is on the other side after half of the way.
    const start = 0.9;
    const half = start + m.PI;
    const place: m.Point = [-1.1, 0.6];
    const drawn = panel(6, "sketch", start).moveTo(place);
    const picture = panel(6, "finished", start).moveTo(place);
    const agent = robot(2).moveTo([5.6, 0.6]);
    const tile = code(1.2).moveTo([3.3, 0.6]);
    const sunCross = mark(false).moveTo([-3.4, 1.4]);
    const sunTick = mark(true).moveTo([-2.35, 1.3]);
    // Later: the note at the left, the picture at the right, and the reviewer between them.
    const note = panel(4.8, "sketch", half).moveTo([-4.2, 0.6]);
    const reviewer = robot(2).moveTo([-0.4, 0.4]);
    const glass = magnifier(1.1).moveTo([-3.4, 0.4]);
    const sunAt: m.Point = [2.664, 0.6];
    const wrongPlace = mark(false).moveTo([3.72, 1.2]);
    const rightPlace = mark(true).moveTo([6.25, 1.3]);

    return [
      paragraph`one piece of code draws the picture of each note, and moves it.`({ sources: [METHOD, CHAPTERS] }),
      say`The agent now writes code, one piece for each note.`,
      show`a sketch panel fades in at the centre and the robot at the right; an amber code tile comes out of the robot and stops at the side of the panel``50%`(
        (s) => {
          s.play(m.FadeIn(drawn), m.FadeIn(agent), { runTime: 0.8 });
          s.play(comeOut(tile, agent), { runTime: 0.9 });
        },
      ),
      say`The code draws the picture that the note describes,`,
      show`the code tile pushes against the panel; the white sketch becomes the finished Sun, Earth and Moon, from left to right``70%`(
        (s) => {
          s.play(tile.animate.shift([-0.25, 0]), { runTime: 0.4 });
          s.play(
            m.LaggedStart(
              m.AnimationGroup(m.FadeOut(drawn.sun), m.FadeIn(picture.sun)),
              m.AnimationGroup(
                m.FadeOut(drawn.orbit),
                m.FadeOut(drawn.earth),
                m.FadeIn(picture.orbit),
                m.FadeIn(picture.earth),
              ),
              m.AnimationGroup(m.FadeOut(drawn.moon), m.FadeIn(picture.moon)),
              { lagRatio: 0.45 },
            ),
            { runTime: 1.6 },
          );
        },
      ),
      say`and moves the Moon around the Earth.`,
      show`the Moon goes half of the way around the Earth, its lit half always to the Sun``100%`((s) => {
        s.play(goAround(picture, start, m.PI));
      }),

      paragraph`aula finds the mistakes that a program can measure, such as a thing too near the edge.`({
        sources: [METHOD, RULES],
      }),
      say`aula finds the mistakes that a program can measure.`,
      show`the code tile moves the Sun to the left, until the Sun lies on the edge of the panel``60%`((s) => {
        s.play(tile.animate.shift([-0.2, 0]), picture.sun.animate.moveTo([-4.1, 0.6]), { runTime: 1.2 });
      }),
      say`This Sun is too near the edge, so the agent moves it back.`,
      show`a red cross comes up on the Sun; the code tile moves the Sun back to its place, and the cross becomes a white tick``80%`(
        (s) => {
          s.play(m.GrowFromCenter(sunCross), { runTime: 0.5 });
          s.play(m.Wait(0.5));
          s.play(
            tile.animate.shift([0.2, 0]),
            picture.sun.animate.moveTo([-3.02, 0.6]),
            m.FadeOut(sunCross, { shift: [1.08, 0] }),
            { runTime: 1.2 },
          );
          s.play(m.GrowFromCenter(sunTick), { runTime: 0.5 });
        },
      ),

      paragraph`a second agent compares each picture with its note, and a wrong picture goes back to the code.`({
        sources: [METHOD, REVIEW],
      }),
      say`A second agent then compares each picture with its note.`,
      show`the tick, the code tile and the robot fade out; the finished panel goes to the right, and the sketch of the note comes out of it to the left; the second robot comes in between them, and its magnifier passes under it, from the sketch to the picture``100%`(
        (s) => {
          s.play(m.FadeOut(sunTick), m.FadeOut(tile), m.FadeOut(agent), { runTime: 0.5 });
          s.play(m.VGroup(drawn.frame, picture.picture).animate.scale(0.8).moveTo([4.2, 0.6]), comeOut(note, place), {
            runTime: 1.1,
          });
          s.play(m.FadeIn(reviewer), comeOut(glass, reviewer), { runTime: 0.8 });
          s.play(m.MoveAlongPath(glass, m.ArcBetweenPoints([-3.4, 0.4], [4, 0.4], { angle: 1.7 })), { runTime: 1.6 });
          s.play(glass.animate.moveTo([1.1, -0.3]), { runTime: 0.7 });
        },
      ),
      say`In the note, the Moon goes around the Earth.`,
      show`in the sketch, the Moon moves a part of its way around the Earth``90%`((s) => {
        s.play(goAround(note, half, 2.4, { runTime: 3 }));
      }),
      say`In this picture, it goes around the Sun.`,
      show`in the finished panel, the Moon leaves its orbit and swings around the right side of the Sun, its lit half always to the Sun; a red cross comes up on it``90%`(
        (s) => {
          s.play(picture.moon.animate.moveTo([sunAt[0] + 0.95, sunAt[1]]), { runTime: 0.6 });
          s.play(
            m.Rotate(picture.moon, 1.2, { aboutPoint: sunAt, rateFunc: (t) => -Math.sin(m.TAU * t), runTime: 2.2 }),
            after(1.7, m.GrowFromCenter(wrongPlace, { runTime: 0.5 })),
          );
        },
      ),
      say`The agent corrects the code, and the words stay.`,
      show`the magnifier leaves, and the code tile comes back beside the finished panel; the Moon goes back to its orbit and along it, around the Earth, and the cross becomes a white tick``70%`(
        (s) => {
          tile.scale(0.6).moveTo([1.05, 0.5]);
          s.play(m.FadeOut(glass), { runTime: 0.5 });
          s.play(comeOut(tile, reviewer), { runTime: 0.6 });
          s.play(tile.animate.shift([0.12, 0]), m.FadeOut(wrongPlace), picture.moon.animate.moveTo([4.145, 1.095]), {
            runTime: 0.6,
          });
          s.play(goAround(picture, 2.6, half + 2.4 - m.TAU - 2.6), { runTime: 1 });
          s.play(m.GrowFromCenter(rightPlace), { runTime: 0.5 });
        },
      ),
    ];
  },
});
