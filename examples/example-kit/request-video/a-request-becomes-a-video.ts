import { m } from "@beff/aula";

import {
  type StepNames,
  after,
  bubble,
  comeOut,
  goAround,
  goInto,
  laptop,
  magnifier,
  mark,
  moon,
  person,
  robot,
  steps,
} from "./assets.ts";

/** The moves of the chapter "A request becomes a video", in order. The note of each `show` says what its move shows. */
export function aRequestBecomesAVideo(stepNames: StepNames) {
  const asker = person(2.6).moveTo([-5, 0.3]);
  const agent = robot(2.6).moveTo([5, 0.3]);
  const request = bubble(moon(0.9)).moveTo([-2.7, 1.3]);
  const computer = laptop(4.2).moveTo([0.6, 0.6]);
  const requestAtTheEdge = bubble(moon(0.9)).moveTo([-5.4, 0.5]);
  // The five steps, their arrows (arrow i goes to step i + 1).
  const row = steps(stepNames).shift([0, -0.2]);
  const glass = magnifier(1).moveTo([-6.3, 0.6]);
  const markX = [-5.05, -2.5, 0.65, 3.2, 6.2];
  const cross = mark(false, 0.6).moveTo([-2.5, 0.6]);
  const ticks = markX.map((x) => mark(true, 0.6).moveTo([x, 0.6]));
  const step = (i: number) =>
    m.VGroup(...row.items.slice(i, i + 1), ...row.names.slice(i, i + 1), ...row.arrows.slice(i - 1, i));
  const nextStep = (s: m.Scene, i: number) =>
    s.play(
      ...row.arrows.slice(i - 1, i).map((arrow) => m.GrowArrow(arrow)),
      ...row.items.slice(i, i + 1).map((item) => comeOut(item, row.items[i - 1] ?? agent)),
      ...row.names.slice(i, i + 1).map((name) => m.FadeIn(name)),
    );

  return {
    ask: (s: m.Scene) => {
      s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
      s.play(comeOut(request, asker), { runTime: 0.7 });
      s.play(request.animate.moveTo([2.2, 1.1]), { runTime: 1.2 });
    },
    aboutTheMoon: (s: m.Scene) => {
      s.play(request.animate.scale(1.45));
    },
    make: (s: m.Scene) => {
      s.play(goInto(request, agent), { runTime: 0.8 });
      s.play(comeOut(computer, agent), { runTime: 1.2 });
    },
    watch: (s: m.Scene) => {
      s.play(computer.animate.moveTo([-0.6, 0.6]), { runTime: 0.8 });
      s.play(goAround(computer.screen, 0.9, m.PI), { runTime: 2.6 });
    },
    openTheGap: (s: m.Scene) => {
      s.play(m.FadeOut(asker), { runTime: 0.5 });
      s.play(
        agent.animate.scale(1.4 / 2.6).moveTo([0, 2.2]),
        computer.animate.scale(0.6).moveTo([4.9, 0.5]),
        comeOut(requestAtTheEdge, [-6.4, -0.3]),
        { runTime: 1.2 },
      );
    },
    clearTheRow: (s: m.Scene) => {
      s.play(m.FadeOut(requestAtTheEdge, { shift: [-2.5, 0] }), m.FadeOut(computer, { shift: [3, 0] }), {
        runTime: 0.8,
      });
    },
    sources: (s: m.Scene) => {
      s.play(
        ...row.items.slice(0, 1).map((item) => comeOut(item, agent)),
        ...row.names.slice(0, 1).map((name) => m.FadeIn(name)),
      );
    },
    plan: (s: m.Scene) => {
      nextStep(s, 1);
    },
    objects: (s: m.Scene) => {
      nextStep(s, 2);
    },
    script: (s: m.Scene) => {
      nextStep(s, 3);
    },
    animation: (s: m.Scene) => {
      nextStep(s, 4);
    },
    mistake: (s: m.Scene) => {
      s.play(m.GrowFromCenter(cross), { runTime: 0.6 });
      s.play(m.LaggedStart(...[2, 3, 4].map((i) => m.FadeOut(step(i), { runTime: 0.8 })), { lagRatio: 0.6 }));
    },
    check: (s: m.Scene) => {
      s.play(agent.animate.moveTo([-6.1, 2.2]), { runTime: 0.8 });
      s.play(m.FadeIn(glass), { runTime: 0.5 });
      // The agent passes along the row in 4.6 seconds. Each thing happens when the magnifier is there.
      const seconds = 4.6;
      const way = 11.8;
      const at = (x: number) => (seconds * (x + 5.7)) / way;
      s.play(
        m.VGroup(agent, glass).animate({ rateFunc: m.linear, runTime: seconds }).shift([way, 0]),
        after(at(-2.7), m.FadeOut(cross, { runTime: 0.3 })),
        ...ticks.map((tick, i) => after(at(markX[i] ?? 0) - 0.1, m.GrowFromCenter(tick, { runTime: 0.4 }))),
        ...[2, 3, 4].map((i) => after(at(markX[i - 1] ?? 0) + 0.2, m.FadeIn(step(i), { runTime: 0.6 }))),
      );
      s.play(m.FadeOut(glass), { runTime: 0.5 });
    },
  };
}
