import { m } from "@beff/aula";

import { after, code, comeOut, goAround, magnifier, mark, panel, robot } from "./assets.ts";

/** The moves of the chapter "Code draws each note", in order. The note of each `show` says what its move shows. */
export function codeDrawsEachNote() {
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

  return {
    writeCode: (s: m.Scene) => {
      s.play(m.FadeIn(drawn), m.FadeIn(agent), { runTime: 0.8 });
      s.play(comeOut(tile, agent), { runTime: 0.9 });
    },
    drawPicture: (s: m.Scene) => {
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
    moveMoon: (s: m.Scene) => {
      s.play(goAround(picture, start, m.PI));
    },
    moveSunToEdge: (s: m.Scene) => {
      s.play(tile.animate.shift([-0.2, 0]), picture.sun.animate.moveTo([-4.1, 0.6]), { runTime: 1.2 });
    },
    moveSunBack: (s: m.Scene) => {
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
    compare: (s: m.Scene) => {
      s.play(m.FadeOut(sunTick), m.FadeOut(tile), m.FadeOut(agent), { runTime: 0.5 });
      s.play(m.VGroup(drawn.frame, picture.picture).animate.scale(0.8).moveTo([4.2, 0.6]), comeOut(note, place), {
        runTime: 1.1,
      });
      s.play(m.FadeIn(reviewer), comeOut(glass, reviewer), { runTime: 0.8 });
      s.play(m.MoveAlongPath(glass, m.ArcBetweenPoints([-3.4, 0.4], [4, 0.4], { angle: 1.7 })), { runTime: 1.6 });
      s.play(glass.animate.moveTo([1.1, -0.3]), { runTime: 0.7 });
    },
    playNote: (s: m.Scene) => {
      s.play(goAround(note, half, 2.4, { runTime: 3 }));
    },
    playMistake: (s: m.Scene) => {
      s.play(picture.moon.animate.moveTo([sunAt[0] + 0.95, sunAt[1]]), { runTime: 0.6 });
      s.play(
        m.Rotate(picture.moon, 1.2, { aboutPoint: sunAt, rateFunc: (t) => -Math.sin(m.TAU * t), runTime: 2.2 }),
        after(1.7, m.GrowFromCenter(wrongPlace, { runTime: 0.5 })),
      );
    },
    correctPicture: (s: m.Scene) => {
      tile.scale(0.6).moveTo([1.05, 0.5]);
      s.play(m.FadeOut(glass), { runTime: 0.5 });
      s.play(comeOut(tile, reviewer), { runTime: 0.6 });
      s.play(tile.animate.shift([0.12, 0]), m.FadeOut(wrongPlace), picture.moon.animate.moveTo([4.145, 1.095]), {
        runTime: 0.6,
      });
      s.play(goAround(picture, 2.6, half + 2.4 - m.TAU - 2.6), { runTime: 1 });
      s.play(m.GrowFromCenter(rightPlace), { runTime: 0.5 });
    },
  };
}
