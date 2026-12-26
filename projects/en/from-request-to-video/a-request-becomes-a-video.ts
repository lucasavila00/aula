import { AulaChapter, m, say, show } from "@beff/aula";
import { paragraph } from "@beff/aula-method";

import {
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

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const MOON = "notes/from-request-to-video/nasa-moon-phases.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`A request becomes a video`,
  metaphor:
    "a row of five things between the request and the laptop: the result of each step, from the page to the picture that moves.",
  camera: "drift",
  timeline: () => {
    const asker = person(2.6).moveTo([-5, 0.3]);
    const agent = robot(2.6).moveTo([5, 0.3]);
    const request = bubble(moon(0.9)).moveTo([-2.7, 1.3]);
    const computer = laptop(4.2).moveTo([0.6, 0.6]);
    const requestAtTheEdge = bubble(moon(0.9)).moveTo([-5.4, 0.5]);
    // The five steps, their arrows (arrow i goes to step i + 1), and the agent above them.
    const row = steps().shift([0, -0.2]);
    const worker = robot(1.4).moveTo([0, 2.2]);
    const glass = magnifier(1).moveTo([-6.3, 0.6]);
    const markX = [-5.05, -2.5, 0.65, 3.2, 6.2];
    const cross = mark(false, 0.6).moveTo([-2.5, 0.6]);
    const ticks = markX.map((x) => mark(true, 0.6).moveTo([x, 0.6]));
    const step = (i: number) =>
      m.VGroup(...row.items.slice(i, i + 1), ...row.names.slice(i, i + 1), ...row.arrows.slice(i - 1, i));
    const nextStep = (s: m.Scene, i: number) =>
      s.play(
        ...row.arrows.slice(i - 1, i).map((arrow) => m.GrowArrow(arrow)),
        ...row.items.slice(i, i + 1).map((item) => comeOut(item, row.items[i - 1] ?? worker)),
        ...row.names.slice(i, i + 1).map((name) => m.FadeIn(name)),
      );

    return [
      paragraph`a person asks an agent for a video in plain words, and watches the result.`({
        sources: [README, START, MOON],
      }),
      say`A person asks an AI agent for a video, in plain words.`,
      show`the person fades in at the left and the robot at the right; a bubble with the Moon in it comes out of the person and goes to the robot``70%`(
        (s) => {
          s.play(m.FadeIn(asker), m.FadeIn(agent), { runTime: 0.7 });
          s.play(comeOut(request, asker), { runTime: 0.7 });
          s.play(request.animate.moveTo([2.2, 1.1]), { runTime: 1.2 });
        },
      ),
      say`This one is about the Moon.`,
      show`the Moon in the bubble grows, and the bubble grows with it``40%`((s) => {
        s.play(request.animate.scale(1.45));
      }),
      say`The agent makes it with aula, a tool for narrated videos.`,
      show`the bubble goes into the robot, and a laptop with the Moon video on its screen comes out of the robot and stops between the two``70%`(
        (s) => {
          s.play(goInto(request, agent), { runTime: 0.8 });
          s.play(comeOut(computer, agent), { runTime: 1.2 });
        },
      ),
      say`The person watches it, and writes no code.`,
      show`the laptop moves nearer to the person, and on its screen the Moon goes half of the way around the Earth, its lit half always to the Sun``100%`(
        (s) => {
          s.play(computer.animate.moveTo([-0.6, 0.6]), { runTime: 0.8 });
          s.play(goAround(computer.screen, 0.9, m.PI), { runTime: 2.6 });
        },
      ),

      paragraph`between the request and the screen, the agent works in five steps, and each one has its own result.`({
        sources: [METHOD],
      }),
      say`This video follows the work between the request and the screen.`,
      show`the person and the robot fade out; the laptop shrinks and goes to the right edge, and the bubble with the Moon comes out of the place of the person at the left edge; the space between them is empty``50%`(
        (s) => {
          s.play(m.FadeOut(asker), m.FadeOut(agent), { runTime: 0.6 });
          s.play(computer.animate.scale(0.6).moveTo([4.9, 0.5]), comeOut(requestAtTheEdge, [-6.4, -0.3]), {
            runTime: 1.2,
          });
        },
      ),
      say`The agent works in five steps:`,
      show`the bubble and the laptop leave through the two edges, and the robot comes up small at the top centre``60%`(
        (s) => {
          s.play(m.FadeOut(requestAtTheEdge, { shift: [-2.5, 0] }), m.FadeOut(computer, { shift: [3, 0] }), {
            runTime: 0.8,
          });
          s.play(m.FadeIn(worker, { shift: m.UP }), { runTime: 0.8 });
        },
      ),
      say`the sources,`,
      show`a page comes out of the robot to the first place of the row, with its name Sources under it``80%`((s) => {
        s.play(
          ...row.items.slice(0, 1).map((item) => comeOut(item, worker)),
          ...row.names.slice(0, 1).map((name) => m.FadeIn(name)),
        );
      }),
      say`the plan,`,
      show`an arrow grows from the page, and the plan comes out of the page to the second place, with its name Plan``80%`(
        (s) => {
          nextStep(s, 1);
        },
      ),
      say`the objects,`,
      show`an arrow grows from the plan, and the finished Sun, Earth and Moon come out of its sketches to the third place, with their name Objects``80%`(
        (s) => {
          nextStep(s, 2);
        },
      ),
      say`the script with its storyboard,`,
      show`an arrow grows from the objects, and a storyboard comes out of them to the fourth place, with its name Script``60%`(
        (s) => {
          nextStep(s, 3);
        },
      ),
      say`and the animation.`,
      show`an arrow grows from the storyboard, and the finished panel comes out of its sketch to the fifth place, with its name Animation``80%`(
        (s) => {
          nextStep(s, 4);
        },
      ),

      paragraph`a mistake that is found late deletes the work after it, so each step is checked before the next one starts.`(
        { sources: [METHOD] },
      ),
      say`A mistake that stays hidden costs the work of every step after it.`,
      show`a red cross comes up on the plan; then the objects, the storyboard and the panel fade out, one after the other, with their arrows``70%`(
        (s) => {
          s.play(m.GrowFromCenter(cross), { runTime: 0.6 });
          s.play(m.LaggedStart(...[2, 3, 4].map((i) => m.FadeOut(step(i), { runTime: 0.8 })), { lagRatio: 0.6 }));
        },
      ),
      say`So the agent checks each step before it starts the next one.`,
      show`the robot comes down with a magnifier and passes along the row from left to right: a white tick takes the place of the cross on the plan, each step gets its tick, and the next step comes back after the tick before it; the robot moves at one speed and does not stop``100%`(
        (s) => {
          s.play(worker.animate.moveTo([-6.1, 2.2]), { runTime: 0.8 });
          s.play(m.FadeIn(glass), { runTime: 0.5 });
          // The agent passes along the row in 4.6 seconds. Each thing happens when the magnifier is there.
          const seconds = 4.6;
          const way = 11.8;
          const at = (x: number) => (seconds * (x + 5.7)) / way;
          s.play(
            m.VGroup(worker, glass).animate({ rateFunc: m.linear, runTime: seconds }).shift([way, 0]),
            after(at(-2.7), m.FadeOut(cross, { runTime: 0.3 })),
            ...ticks.map((tick, i) => after(at(markX[i] ?? 0) - 0.1, m.GrowFromCenter(tick, { runTime: 0.4 }))),
            ...[2, 3, 4].map((i) => after(at(markX[i - 1] ?? 0) + 0.2, m.FadeIn(step(i), { runTime: 0.6 }))),
          );
          s.play(m.FadeOut(glass), { runTime: 0.5 });
        },
      ),
    ];
  },
});
