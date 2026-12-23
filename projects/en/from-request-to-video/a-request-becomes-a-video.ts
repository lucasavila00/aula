import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { NAMES } from "./names.ts";

const { agent, browser, chain, finding, person, request } = kit.request;
const { arrow } = kit.aula;

const README = "../../README.md";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";

export default AulaChapter({
  id: "a-request-becomes-a-video",
  heading: say`A request becomes a video`,
  metaphor:
    "the chain: a person at the left, a browser window at the right, and four asset tiles in a row between them, each made from the one before and held by a check.",
  camera: "push-in",
  timeline: () => {
    const Y = 0.65;
    const who = person([-6.2, Y]);
    const helper = agent([-2, Y]);
    const words = request([-4.9, Y]);
    const screen = browser([5.7, Y], 2.1);
    /** The left edge of the browser window, where the arrows end. */
    const SCREEN_X = 4.65;
    const c = chain({ names: NAMES, center: [-0.35, Y], scale: 0.66, lifted: 4, named: true });
    const [t0, t1, t2, t3] = c.tiles;
    if (t0 == null || t1 == null || t2 == null || t3 == null) throw new Error("four tiles");
    const toScreen = arrow([-1.5, Y], [SCREEN_X, Y], kit.aula.GREY);
    const fromCheck = arrow([(c.checks[3]?.bar.getCenter()[0] ?? 0) + 0.12, Y], [SCREEN_X, Y], kit.aula.GREY);
    const dot = finding([c.checks[1]?.bar.getCenter()[0] ?? 0, Y + 0.385]);
    // The checks start lifted and hidden: each is added and dropped by a move.
    for (const k of c.checks) k.bar.setOpacity(0);
    const helperX = -5.2;
    return [
      paragraph`a person asks a coding agent for a video in plain words, and watches the result in a browser.`({
        sources: [README, START],
      }),
      say`A person asks a coding agent for a video, in plain words.`,
      show`the white person figure appears at the left and the white agent figure at the center; a short teal line of words travels from the person to the agent``40%`(
        (s) => {
          s.play(m.FadeIn(who.group), m.FadeIn(helper.group));
          s.add(words);
          s.play(words.animate.shift([1.6, 0]));
          s.play(m.FadeOut(words));
        },
      ),
      say`The agent makes the video with aula, and the person watches it in a browser.`,
      show`a blue browser window with an empty video frame appears at the right, and a grey arrow grows from the agent to it``60%`(
        (s) => {
          s.play(m.FadeIn(screen.group));
          s.play(m.GrowArrow(toScreen));
        },
      ),

      paragraph`between the request and the screen, the agent makes four assets in a chain, each from the one before.`({
        sources: [METHOD, SKILL],
      }),
      say`This video follows the work between the request and the screen.`,
      show`the grey arrow shrinks back into the agent, and the agent moves left, so the gap between it and the browser widens``70%`(
        (s) => {
          s.play(
            m.Transform(toScreen, arrow([-1.5, Y], [-1.3, Y], kit.aula.GREY), { runTime: 2.5, rateFunc: m.linear }),
          );
          s.play(m.FadeOut(toScreen, { runTime: 0.05 }));
          s.play(helper.group.animate.shift([helperX + 2, 0]), { runTime: 0.8 });
        },
      ),
      say`There the agent makes four assets in a chain:`,
      say`the sources, the script, the storyboard and the animation.`,
      show`four outline tiles grow out of the agent and slide right into a row in the gap, each with its name under it as it is spoken, joined by grey arrows``100%`(
        (s) => {
          // Each tile slides out of the agent in a lane over the row, then drops into place,
          // so it never crosses a tile or a name that is already there. Its name and arrow come when it stops.
          const lane = 1.1;
          const from: m.Point = [helperX, Y + lane];
          for (const t of c.tiles) t.group.shift([0, lane]);
          c.tiles.forEach((t, i) => {
            const arrowIn = c.arrows[i - 1];
            s.play(m.FadeIn(t.group, { targetPosition: from, scale: 0.1, runTime: 0.3 }));
            s.play(
              t.group.animate.shift([0, -lane]),
              m.FadeIn(t.name, { rateFunc: m.smooth }),
              ...(arrowIn == null ? [] : [m.GrowArrow(arrowIn)]),
              { runTime: 0.4 },
            );
          });
        },
      ),
      say`The agent makes each one from the one before it.`,
      show`the tiles fill one at a time from left to right, each fill starting when the tile before it is full``60%`(
        (s) => {
          for (const t of c.tiles) s.play(...t.fill());
        },
      ),

      paragraph`each asset passes a check before the next one is built on it, and a problem goes back to the asset that holds it.`(
        {
          sources: [METHOD, START],
        },
      ),
      say`Each asset passes a check before the agent builds on it.`,
      show`a grey check bar drops after each tile: across each of the three arrows, and one at the right end of the Animation tile; the four tiles go back to outlines and fill again from the left, each check bar lifting as its tile fills``100%`(
        (s) => {
          for (const k of c.checks) s.add(k.bar);
          s.play(m.LaggedStart(...c.checks.map((k) => k.drop()), { lagRatio: 0.3 }));
          s.play(...c.tiles.flatMap((t) => t.empty()));
          c.tiles.forEach((t, i) => {
            const k = c.checks[i];
            s.play(...t.fill(), ...(k == null ? [] : [k.lift()]));
          });
        },
      ),
      say`A problem goes back to the asset that holds it, and the agent fixes it there.`,
      show`a red dot appears at the check bar after the Script tile and rolls back into the Script tile; the tile empties to an outline, fills again, and the bar lifts``60%`(
        (s) => {
          const k = c.checks[1];
          if (k == null) throw new Error("check");
          s.add(dot);
          s.play(k.drop(), m.FadeIn(dot, { scale: 0.1 }));
          s.play(dot.animate.moveTo(t1.center));
          s.play(m.FadeOut(dot), ...t1.empty());
          s.play(...t1.fill(), k.lift());
        },
      ),
      say`The video reaches the person only after the last check.`,
      show`a grey arrow grows from the last check bar to the browser, and the play bar of the video frame fills``50%`(
        (s) => {
          s.play(m.GrowArrow(fromCheck));
          s.play(m.Create(screen.played, { rateFunc: m.linear }), screen.progress(1));
        },
      ),
    ];
  },
});
