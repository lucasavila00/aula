import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import {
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

const START = "../../packages/aula-homepage/docs/index.html";
const WATCH = "../../packages/aula-homepage/docs/watch.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCKS = "../../docs/adr/59-speech-is-one-sentence.md";

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Watch, then ask`,
  metaphor: "the laptop, and the row of the five steps: a request for a change goes to one step, and the rest stays.",
  camera: "drift",
  timeline: () => {
    const watcher = person(2.6).moveTo([-5, 0.3]);
    const computer = laptop(5).moveTo([2.3, 0.6]);
    const yellow = sun(1.1);
    const ask = bubble(yellow).moveTo([-2.5, 1.5]);
    const orange = sun(1.1, "orange").moveTo(yellow.getCenter());
    const row = steps().shift([0, -0.2]);
    const markX = [-5.05, -2.5, 0.65, 3.2, 6.2];
    const marks = (y: number) => markX.map((x) => mark(true, 0.6).moveTo([x, y]));
    const ticks = marks(0.6);
    const [objectsTick, animationTick] = [ticks.slice(2, 3), ticks.slice(4)];
    const objectsSun = sun(row.drawnSun.height, "orange").moveTo(row.drawnSun.getCenter());
    const screen = row.screen;
    const screenSun = sun(screen.sun.height, "orange").moveTo(screen.sun.getCenter());
    const glass = magnifier(1).moveTo([4.2, 0]);
    const recapTicks = marks(1);
    const y = -1.15;
    const loud = speaker(0.9).moveTo([-5, y]);
    const bars = voice(8, 0.95, true).moveTo([0.3, y]);
    const line = time(1.3).moveTo([-3.7, y]);
    const asker = person(2.6).moveTo([-5, 0.3]);
    const agent = robot(2.6).moveTo([5, 0.3]);
    const request = bubble(moon(0.9)).moveTo([-2.7, 1.3]);

    return [
      paragraph`the person watches the video, and asks for a change in plain words.`({ sources: [WATCH, METHOD] }),
      say`The person watches the video, and asks for a change in plain words.`,
      show`the laptop fades in at the centre with the Moon on its way, and the person at the left; a bubble comes out of the person``70%`(
        (s) => {
          s.play(m.FadeIn(computer), m.FadeIn(watcher), { runTime: 0.7 });
          s.play(goAround(computer.screen, 0.9, m.PI), { runTime: 1.8 });
          s.play(comeOut(ask, watcher), { runTime: 0.8 });
        },
      ),
      say`This person wants an orange Sun.`,
      show`in the bubble, a yellow Sun becomes orange``50%`((s) => {
        s.play(m.FadeOut(yellow), m.FadeIn(orange));
        ask.remove(yellow).add(orange);
      }),

      paragraph`a change goes back to the step that it rejects, and the rest stays.`({ sources: [METHOD, WATCH] }),
      say`The change goes back to the step that made the Sun.`,
      show`the person fades out; the laptop shrinks and goes up to the right; the five steps come out of it, each with its tick; the bubble goes to the third step, Objects, and the tick of that step goes away``100%`(
        (s) => {
          s.play(m.FadeOut(watcher), { runTime: 0.5 });
          s.play(computer.animate.scale(0.36).moveTo([5.6, 2.2]), ask.animate.scale(0.75).moveTo([-0.2, 2.1]), {
            runTime: 1,
          });
          s.play(comeOut(row, computer), { runTime: 0.8 });
          s.play(...ticks.map((tick) => m.FadeIn(tick)), { runTime: 0.5 });
          s.play(ask.animate.shift([0, -0.25]), m.FadeOut(...objectsTick), { runTime: 0.6 });
        },
      ),
      say`The agent draws that Sun again, and checks the pictures that show it.`,
      show`the Sun of the third step becomes orange and its tick comes back; the tick of the fifth step goes away, its Sun becomes orange, the magnifier passes over the panel, and the tick comes back``100%`(
        (s) => {
          s.play(m.FadeOut(row.drawnSun), m.FadeIn(objectsSun), { runTime: 0.8 });
          // The orange Sun is now a part of the row: it moves with it, and the yellow one does not come back.
          row.items[2]?.remove(row.drawnSun).add(objectsSun);
          s.play(m.FadeIn(...objectsTick), m.FadeOut(...animationTick), { runTime: 0.6 });
          s.play(m.FadeOut(screen.sun), m.FadeIn(screenSun), { runTime: 0.8 });
          screen.picture.remove(screen.sun).add(screenSun);
          s.play(m.FadeIn(glass), { runTime: 0.4 });
          s.play(glass.animate.moveTo([6, 0]), { runTime: 0.9 });
          s.play(m.FadeOut(glass), m.FadeIn(...animationTick), { runTime: 0.5 });
        },
      ),
      say`The facts, the plan and the words stay.`,
      show`on the laptop, the Sun becomes orange, and nothing else in the frame moves``60%`((s) => {
        const laptopSun = sun(computer.screen.sun.height, "orange").moveTo(computer.screen.sun.getCenter());
        s.play(m.FadeOut(computer.screen.sun), m.FadeIn(laptopSun), { runTime: 1 });
        computer.screen.picture.remove(computer.screen.sun).add(laptopSun);
      }),

      paragraph`recap: five checked steps, pictures that follow the voice, and a request that starts it all.`({
        sources: [METHOD, CHAPTERS, CLOCKS, START],
      }),
      say`A request becomes a video in five steps,`,
      show`the laptop, the bubble and the ticks fade out, and the row of the five steps goes to the middle of the frame``80%`(
        (s) => {
          s.play(m.FadeOut(computer), m.FadeOut(ask), ...ticks.map((tick) => m.FadeOut(tick)), { runTime: 0.6 });
          s.play(row.animate.shift([0, 0.4]), { runTime: 0.8 });
        },
      ),
      say`and each one has its own check.`,
      show`each step gets its tick, from left to right``80%`((s) => {
        s.play(m.LaggedStart(...recapTicks.map((tick) => m.GrowFromCenter(tick)), { lagRatio: 0.4 }));
      }),
      say`The pictures move with the voice,`,
      show`the first four steps leave; the panel grows in the centre, and the green bars come up under it, above the caption band``80%`(
        (s) => {
          s.play(m.FadeOut(...row.items.slice(0, 4), ...row.names, ...row.arrows, ...recapTicks), { runTime: 0.5 });
          s.play(screen.animate.scale(2.55).moveTo([0.3, 1.15]), m.FadeIn(loud), comeOut(bars, [-5, y]), {
            runTime: 1.1,
          });
        },
      ),
      say`and each one starts with its words.`,
      show`the white line runs over the bars, and the Moon goes around the Earth``100%`((s) => {
        s.play(m.FadeIn(line), { runTime: 0.4 });
        s.play(
          line.animate({ rateFunc: m.linear }).moveTo([4.3, y]),
          goAround(screen, 0.9, m.TAU, { rateFunc: m.linear }),
          { runTime: 2.4 },
        );
      }),
      say`Your own video starts when you ask an AI agent, in plain words.`,
      show`the panel and the bars fade out, and the person and the robot of the first chapter come in; the bubble with the Moon comes out of the person and goes to the robot``80%`(
        (s) => {
          s.play(m.FadeOut(screen, loud, bars, line), { runTime: 0.6 });
          s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
          s.play(comeOut(request, asker), { runTime: 0.8 });
          s.play(request.animate.moveTo([2.2, 1.1]), { runTime: 1.4 });
        },
      ),
    ];
  },
});
