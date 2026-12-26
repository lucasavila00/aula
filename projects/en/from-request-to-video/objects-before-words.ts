import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import { comeOut, earth, magnifier, mark, moon, page, panel, plan, robot, sun } from "./assets.ts";

const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "objects-before-words",
  heading: say`Objects before words`,
  metaphor: "the Moon: a sketch on the plan becomes a finished drawing, and the page shows if the drawing is true.",
  camera: "drift",
  timeline: () => {
    const agent = robot(1.9).moveTo([-6, 0.4]);
    const list = plan(4.2).moveTo([0, 0.6]);
    const source = page(2.6).moveTo([-3.9, 0.4]);
    const theSun = sun(2).moveTo([-1.1, 0.6]);
    const theEarth = earth(1.9).moveTo([1.9, 0.6]);
    const wrong = moon(1.6, "wrong").moveTo([4.9, 0.6]);
    const drawings = [theSun, theEarth, wrong];
    const glass = magnifier(1.2).moveTo([-3.8, 0.2]);
    const right = moon(2.4).moveTo([1.9, 0.6]);
    const cross = mark(false, 0.6).moveTo([3, 1.6]);
    const tick = mark(true, 0.6).moveTo([3, 1.6]);
    const places = [-4.4, 0, 4.4];
    const frames = places.map((x) => panel(3.7).frame.moveTo([x, -0.5]));
    const copies = places.map((x) => moon(1.2).moveTo([x, -0.5]));

    return [
      paragraph`the plan lists the chapters and the objects: the things that the video shows more than one time.`({
        sources: [METHOD],
      }),
      say`The plan lists the chapters, and the objects that the video shows more than once.`,
      show`the robot fades in at the left edge, and the plan, an empty clipboard, comes out of it and grows in the centre``50%`(
        (s) => {
          s.play(m.FadeIn(agent), { runTime: 0.6 });
          s.play(comeOut(list.board, agent), { runTime: 1.1 });
        },
      ),
      say`For the Moon video, they are the Sun, the Earth and the Moon.`,
      show`the sketches of the Sun, the Earth and the Moon appear on the clipboard, one after the other, from top to bottom``80%`(
        (s) => {
          s.play(m.LaggedStart(...list.things.map((thing) => m.FadeIn(thing)), { lagRatio: 0.8 }));
        },
      ),

      paragraph`the agent draws the objects before it writes the script.`({ sources: [METHOD] }),
      say`The agent draws them before it writes the script.`,
      show`the clipboard goes to the left, beside the robot; each sketch leaves a copy that goes to the right and becomes a large finished drawing: the Sun, then the Earth, then the Moon with its RIGHT half lit``90%`(
        (s) => {
          s.play(list.animate.scale(0.62).moveTo([-3.9, 0.4]), { runTime: 0.7 });
          s.play(
            m.LaggedStart(...drawings.map((drawing, i) => comeOut(drawing, list.things[i] ?? list)), { lagRatio: 0.6 }),
            { runTime: 2 },
          );
        },
      ),
      say`A viewer must recognize each one, even when it is small.`,
      show`the three drawings shrink to their smallest size, and stay clear``50%`((s) => {
        s.play(...drawings.map((drawing) => drawing.animate.scale(0.3)));
      }),

      paragraph`the agent compares each drawing with the sources, and corrects what is false.`({
        sources: [METHOD, MOON],
      }),
      say`The agent then compares each drawing with the sources.`,
      show`the page takes the place of the clipboard while the drawings grow again; the magnifier goes from the page over the Sun and the Earth to the Moon, and stops there``100%`(
        (s) => {
          s.play(m.FadeOut(list), { runTime: 0.5 });
          s.play(m.FadeIn(source), ...drawings.map((drawing) => drawing.animate.scale(1 / 0.3)), { runTime: 0.8 });
          s.play(comeOut(glass, agent), { runTime: 0.6 });
          s.play(m.Wait(0.5));
          s.play(glass.animate.moveTo([4.9, 0.4]), { runTime: 2.2 });
        },
      ),
      say`The Sun is on the left, and this Moon is bright on the right.`,
      show`the magnifier leaves; the Sun and the Earth become a little smaller, and the Moon grows between them, so that its dark half faces the Sun; a red cross comes up on it``60%`(
        (s) => {
          s.play(m.FadeOut(glass), { runTime: 0.5 });
          s.play(
            theSun.animate.scale(0.9),
            theEarth.animate({ pathArc: 2 }).scale(0.7).moveTo([5.3, 0.6]),
            wrong.animate.scale(1.5).moveTo([1.9, 0.6]),
            { runTime: 1.2 },
          );
          s.play(m.GrowFromCenter(cross), { runTime: 0.5 });
        },
      ),
      say`The agent draws the Moon again, with its bright half facing the Sun.`,
      show`the Moon with its left half lit takes the place of the wrong one; the cross becomes a white tick``40%`(
        (s) => {
          s.play(m.FadeOut(wrong), m.FadeIn(right), m.FadeOut(cross), { runTime: 0.8 });
          s.play(m.GrowFromCenter(tick), { runTime: 0.5 });
        },
      ),

      paragraph`each object is drawn one time, and every chapter uses the same drawing.`({ sources: [METHOD, RULES] }),
      say`No chapter draws its own Moon.`,
      show`the page, the robot, the Sun and the Earth fade out with the tick; the Moon goes up, and three empty panels open in a row under it``60%`(
        (s) => {
          s.play(m.FadeOut(source), m.FadeOut(agent), m.FadeOut(theSun), m.FadeOut(theEarth), m.FadeOut(tick), {
            runTime: 0.5,
          });
          s.play(right.animate.scale(0.55).moveTo([0, 2.1]), ...frames.map((frame) => m.FadeIn(frame)), { runTime: 1 });
        },
      ),
      say`Each one uses this same drawing.`,
      show`a copy of the Moon goes from the large Moon into each panel``70%`((s) => {
        s.play(m.LaggedStart(...copies.map((copy) => comeOut(copy, right)), { lagRatio: 0.4 }));
      }),
    ];
  },
});
