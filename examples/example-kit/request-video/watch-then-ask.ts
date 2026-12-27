import { m } from "@beff/aula";

import {
  type StepNames,
  bubble,
  comeOut,
  goAround,
  laptop,
  magnifier,
  mark,
  moon,
  person,
  robot,
  speaker,
  steps,
  sun,
  time,
  voice,
} from "./assets.ts";

/** The moves of the chapter "Watch, then ask", in order. The note of each `show` says what its move shows. */
export function watchThenAsk(stepNames: StepNames) {
  const watcher = person(2.6).moveTo([-5, 0.3]);
  const computer = laptop(5).moveTo([2.3, 0.6]);
  const yellow = sun(1.1);
  const ask = bubble(yellow).moveTo([-2.5, 1.5]);
  const orange = sun(1.1, "orange").moveTo(yellow.getCenter());
  const row = steps(stepNames).shift([0, -0.2]);
  const markX = [-5.05, -2.5, 0.65, 3.2, 6.2];
  const marks = (y: number) => markX.map((x) => mark(true, 0.6).moveTo([x, y]));
  const ticks = marks(0.6);
  const [objectsTick, animationTick] = [ticks.slice(2, 3), ticks.slice(4)];
  // The step that the change goes to, with its name and its tick.
  const objects = [row.items, row.names, ticks].flatMap((parts) => parts.slice(2, 3));
  const objectsSun = sun(row.drawnSun.height, "orange").moveTo(row.drawnSun.getCenter());
  const screen = row.screen;
  const screenSun = sun(screen.sun.height, "orange").moveTo(screen.sun.getCenter());
  // What a change of the Sun does not touch: the page, the plan and the storyboard, each with its name and its tick.
  const kept = [row.items, row.names, ticks].flatMap((parts) => [...parts.slice(0, 2), ...parts.slice(3, 4)]);
  const glass = magnifier(1).moveTo([4.2, 0]);
  const recapTicks = marks(1);
  const y = -1.15;
  const loud = speaker(0.9).moveTo([-5, y]);
  const bars = voice(8, 0.95, true).moveTo([0.3, y]);
  const line = time(1.3).moveTo([-3.7, y]);
  const asker = person(2.6).moveTo([-5, 0.3]);
  const agent = robot(2.6).moveTo([5, 0.3]);
  const request = bubble(moon(0.9)).moveTo([-2.7, 1.3]);

  return {
    askForChange: (s: m.Scene) => {
      s.play(m.FadeIn(computer), m.FadeIn(watcher), { runTime: 0.7 });
      s.play(goAround(computer.screen, 0.9, m.PI), { runTime: 1.8 });
      s.play(comeOut(ask, watcher), { runTime: 0.8 });
    },
    askForOrange: (s: m.Scene) => {
      s.play(m.FadeOut(yellow), m.FadeIn(orange));
      ask.remove(yellow).add(orange);
    },
    goBackToStep: (s: m.Scene) => {
      s.play(m.FadeOut(watcher), { runTime: 0.5 });
      s.play(computer.animate.scale(0.36).moveTo([5.6, 2.2]), ask.animate.scale(0.75).moveTo([-0.2, 2.1]), {
        runTime: 1,
      });
      s.play(comeOut(row, computer), { runTime: 0.8 });
      s.play(...ticks.map((tick) => m.FadeIn(tick)), { runTime: 0.5 });
      s.play(ask.animate.shift([0, -0.25]), m.FadeOut(...objectsTick), s.camera.autoFocus([ask, ...objects]), {
        runTime: 0.6,
      });
    },
    drawSunAgain: (s: m.Scene) => {
      s.play(m.FadeOut(row.drawnSun), m.FadeIn(objectsSun), { runTime: 0.8 });
      // The orange Sun is now a part of the row: it moves with it, and the yellow one does not come back.
      row.items[2]?.remove(row.drawnSun).add(objectsSun);
      s.play(m.FadeIn(...objectsTick), { runTime: 0.4 });
      s.play(m.Restore(s.camera.focus), m.FadeOut(...animationTick), { runTime: 0.5 });
      s.play(m.FadeOut(screen.sun), m.FadeIn(screenSun), { runTime: 0.8 });
      screen.picture.remove(screen.sun).add(screenSun);
      s.play(m.FadeIn(glass), { runTime: 0.4 });
      s.play(glass.animate.moveTo([6, 0]), { runTime: 0.9 });
      s.play(m.FadeOut(glass), m.FadeIn(...animationTick), { runTime: 0.5 });
      const laptopSun = sun(computer.screen.sun.height, "orange").moveTo(computer.screen.sun.getCenter());
      s.play(m.FadeOut(computer.screen.sun), m.FadeIn(laptopSun), { runTime: 0.6 });
      computer.screen.picture.remove(computer.screen.sun).add(laptopSun);
    },
    lightKeptSteps: (s: m.Scene) => {
      s.play(s.camera.autoLight(kept));
    },
    showSteps: (s: m.Scene) => {
      s.play(m.Restore(s.camera.light), { runTime: 0.5 });
      s.play(m.FadeOut(computer), m.FadeOut(ask), ...ticks.map((tick) => m.FadeOut(tick)), { runTime: 0.6 });
      s.play(row.animate.shift([0, 0.4]), { runTime: 0.8 });
    },
    checkSteps: (s: m.Scene) => {
      s.play(m.LaggedStart(...recapTicks.map((tick) => m.GrowFromCenter(tick)), { lagRatio: 0.4 }));
    },
    showVoice: (s: m.Scene) => {
      s.play(m.FadeOut(...row.items.slice(0, 4), ...row.names, ...row.arrows, ...recapTicks), { runTime: 0.5 });
      s.play(screen.animate.scale(2.55).moveTo([0.3, 1.15]), m.FadeIn(loud), comeOut(bars, [-5, y]), {
        runTime: 1.1,
      });
    },
    startWithWords: (s: m.Scene) => {
      s.play(m.FadeIn(line), { runTime: 0.4 });
      s.play(
        line.animate({ rateFunc: m.linear }).moveTo([4.3, y]),
        goAround(screen, 0.9, m.TAU, { rateFunc: m.linear }),
        { runTime: 2.4 },
      );
    },
    askAgain: (s: m.Scene) => {
      s.play(m.FadeOut(screen, loud, bars, line), { runTime: 0.6 });
      s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
      s.play(comeOut(request, asker), { runTime: 0.8 });
      s.play(request.animate.moveTo([2.2, 1.1]), { runTime: 1.4 });
    },
  };
}
