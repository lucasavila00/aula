import { m } from "@beff/aula";

import { comeOut, earth, magnifier, mark, moon, page, panel, plan, robot, sun } from "./assets.ts";

/** The moves of the chapter "Objects before words", in order. The note of each `show` says what its move shows. */
export function objectsBeforeWords() {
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

  return {
    openPlan: (s: m.Scene) => {
      s.play(m.FadeIn(agent), { runTime: 0.6 });
      s.play(comeOut(list.board, agent), { runTime: 1.1 });
    },
    listObjects: (s: m.Scene) => {
      s.play(m.LaggedStart(...list.things.map((thing) => m.FadeIn(thing)), { lagRatio: 0.8 }));
    },
    drawObjects: (s: m.Scene) => {
      s.play(list.animate.scale(0.62).moveTo([-3.9, 0.4]), { runTime: 0.7 });
      s.play(
        m.LaggedStart(...drawings.map((drawing, i) => comeOut(drawing, list.things[i] ?? list)), { lagRatio: 0.6 }),
        { runTime: 2 },
      );
    },
    shrinkObjects: (s: m.Scene) => {
      s.play(...drawings.map((drawing) => drawing.animate.scale(0.3)));
    },
    compare: (s: m.Scene) => {
      s.play(m.FadeOut(list), { runTime: 0.5 });
      s.play(m.FadeIn(source), ...drawings.map((drawing) => drawing.animate.scale(1 / 0.3)), { runTime: 0.8 });
      s.play(comeOut(glass, agent), { runTime: 0.6 });
      s.play(m.Wait(0.5));
      s.play(glass.animate.moveTo([4.9, 0.4]), { runTime: 2.2 });
    },
    findMistake: (s: m.Scene) => {
      s.play(m.FadeOut(glass), { runTime: 0.5 });
      s.play(
        theSun.animate.scale(0.9),
        theEarth.animate({ pathArc: 2 }).scale(0.7).moveTo([5.3, 0.6]),
        wrong.animate.scale(1.5).moveTo([1.9, 0.6]),
        { runTime: 1.2 },
      );
      s.play(m.GrowFromCenter(cross), { runTime: 0.5 });
    },
    drawAgain: (s: m.Scene) => {
      s.play(m.FadeOut(wrong), m.FadeIn(right), m.FadeOut(cross), { runTime: 0.8 });
      s.play(m.GrowFromCenter(tick), { runTime: 0.5 });
    },
    openPanels: (s: m.Scene) => {
      s.play(m.FadeOut(source), m.FadeOut(agent), m.FadeOut(theSun), m.FadeOut(theEarth), m.FadeOut(tick), {
        runTime: 0.5,
      });
      s.play(right.animate.scale(0.55).moveTo([0, 2.1]), ...frames.map((frame) => m.FadeIn(frame)), { runTime: 1 });
    },
    useTheMoon: (s: m.Scene) => {
      s.play(m.LaggedStart(...copies.map((copy) => comeOut(copy, right)), { lagRatio: 0.4 }));
    },
  };
}
