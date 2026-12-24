import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

import { NAMES } from "./names.ts";

const { agent, browser, chain, chapterTimeLine, person, request } = kit.request;
const { GREY, TEXT } = kit.aula;

const SITE = "../../packages/aula-method/reference/site.md";
const SHARE = "../../packages/aula-homepage/docs/share.html";
const START = "../../packages/aula-homepage/docs/index.html";
const METHOD = "../../packages/aula-method/METHOD.md";
const SKILL = "../../packages/aula-method/skills/aula-video/SKILL.md";
const NARRATION = "../../packages/aula-method/reference/narration.md";

/** The lane under the chain, above the browser, where the agent and the request travel. */
const LANE_Y = 1.02;
/** The height of the chain at the top: its lifted checks stay under the docked heading. */
const TOP_Y = 1.9;
/** The height of the person and the agent. */
const ACTORS_Y = -0.5;
const PERSON_X = -6.0;
const AGENT_X = -3.9;
/** The height of the request while it rests between the person and the agent. */
const REQUEST_Y = 0.2;
/** The x of the end of the chain, where the file starts. */
const END_X = 5.4;

export default AulaChapter({
  id: "watch-then-ask",
  heading: say`Watch, then ask`,
  metaphor:
    "the chain of four tiles at the top and the browser window below it: a change request travels back along the chain to the tile that it rejects, and the tiles after it fill again.",
  camera: "breathe",
  timeline: () => {
    const top = chain({ names: NAMES, center: [0, TOP_Y], scale: 0.65, made: 4, lifted: 4 });
    const [, , storyboard, animation] = top.tiles;
    const [, , check2, check3] = top.checks;
    if (storyboard == null || animation == null || check2 == null || check3 == null) throw new Error("four tiles");
    const user = person([PERSON_X, ACTORS_Y], 1.2);
    const helper = agent([AGENT_X, ACTORS_Y], 0.6);
    const link = m.Line([AGENT_X - 0.55, ACTORS_Y], [AGENT_X - 0.95, ACTORS_Y]).setStroke(GREY, { width: 5 });
    const win = browser([1.2, -0.65], 3.2);
    const [wx0, wy] = win.bar.getStart();
    const [wx1] = win.bar.getEnd();
    /** The play bar from fraction `a` to fraction `b`, in a color. */
    const part = (a: number, b: number, color: m.Color): m.Mobject =>
      m.Line([wx0 + a * (wx1 - wx0), wy], [wx0 + b * (wx1 - wx0), wy]).setStroke(color, { width: 4 });
    const watched = part(0, 0.4, kit.aula.INK);
    const through = part(0, 0.85, kit.aula.INK);
    const rest = part(0.85, 1, kit.aula.INK);
    /** The new section: a short teal line at the Animation tile, then a thick section of the play bar. */
    const newSection = part(0.5, 0.8, TEXT).setStroke(TEXT, { width: 14 });
    const rebuilt = m
      .Line([animation.center[0] - 0.35, TOP_Y], [animation.center[0] + 0.35, TOP_Y])
      .setStroke(TEXT, { width: 8 });
    const words = request([-5.1, REQUEST_Y], 0.8);
    const file = m
      .RoundedRectangle({ width: 0.45, height: 0.58, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.3 })
      .moveTo([END_X, TOP_Y]);
    // The recap: the chain on the left half, the time line on the right half.
    const left = chain({ names: NAMES, center: [-2.75, 0.9], scale: 0.65 });
    const clock = chapterTimeLine(2.4, 6.4, 0.9, {
      spoken: [
        [2.5, 4.2],
        [4.5, 6.2],
      ],
      ticks: [2.5, 3.0, 3.5, 3.9, 4.5, 5.0, 5.5, 5.9],
      moves: [
        [2.4, 3.2],
        [4.4, 5.2],
      ],
    });
    const request2 = request([-5.1, REQUEST_Y], 0.8);

    return [
      paragraph`when the checks pass, the agent builds a site with aula build, and the person watches it and asks for changes in plain words.`(
        {
          sources: [METHOD],
        },
      ),
      say`When the checks pass, the agent builds a web site with aula build, and gives the person its link.`,
      show`the chain sits at the top with every check bar lifted; the person figure at the left and the agent beside it; the agent hands a short grey link line to the person``40%`(
        (s) => {
          s.play(m.FadeIn(top.group, ...top.checks.map((k) => k.bar), user.group, helper.group));
          s.add(link);
          s.play(helper.group.animate.shift([-0.9, 0]), link.animate.shift([-0.9, 0]), { rateFunc: m.linear });
          s.play(helper.group.animate.shift([0.9, 0]), { rateFunc: m.linear });
        },
      ),
      say`The person watches the video there, and asks for changes in plain words.`,
      show`the blue browser window grows in the center and its playhead runs; then a teal line of words travels from the person to the agent``60%`(
        (s) => {
          s.play(m.FadeOut(link));
          s.play(m.GrowFromCenter(win.group, { runTime: 0.5 }));
          s.add(words);
          s.play(
            win.progress(0.4),
            m.Create(watched, { rateFunc: m.linear }),
            words.animate.moveTo([AGENT_X, REQUEST_Y]),
            { rateFunc: m.linear, runTime: 3 },
          );
        },
      ),

      paragraph`a change goes back to the latest asset that is wrong, and the agent makes that asset and the ones after it again.`(
        {
          sources: [SKILL, METHOD],
        },
      ),
      say`A request for a change goes back to the latest asset that is wrong.`,
      show`the teal line of words leaves the agent and runs along the chain from the right, and stops at the Storyboard tile``60%`(
        (s) => {
          const path: m.Point[] = [[AGENT_X, LANE_Y], [END_X, LANE_Y], [END_X, TOP_Y], storyboard.center];
          for (const p of path) s.play(words.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(words));
        },
      ),
      say`For new pictures, the agent makes the storyboard and the animation again, and keeps the script.`,
      show`the agent steps under the Storyboard tile; the Storyboard and Animation tiles empty to outlines, and the agent fills them again one at a time; the Sources and Script tiles stay filled``100%`(
        (s) => {
          s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), { rateFunc: m.linear });
          s.play(helper.group.animate.moveTo([storyboard.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...storyboard.empty(), ...animation.empty(), check2.drop(), check3.drop());
          s.play(...storyboard.fill(), check2.lift());
          s.play(helper.group.animate.moveTo([animation.center[0], LANE_Y]), { rateFunc: m.linear });
          s.play(...animation.fill(), check3.lift());
        },
      ),

      paragraph`the site changes only when the agent builds it again, and the person then reloads the page.`({
        sources: [METHOD, SITE],
      }),
      say`The agent then builds the site again.`,
      show`a short teal line comes out of the Animation tile, drops past the agent into the browser, and becomes one section of the play bar``60%`(
        (s) => {
          s.play(m.Create(rebuilt));
          s.play(rebuilt.animate.moveTo([animation.center[0] - 0.8, LANE_Y]), { rateFunc: m.linear });
          s.play(m.Transform(rebuilt, newSection));
        },
      ),
      say`The person reloads the page, and sees the change.`,
      show`the play bar empties and the playhead jumps back to its start; then the playhead runs through the new section``80%`(
        (s) => {
          s.play(m.FadeOut(watched), win.progress(0), { runTime: 0.4 });
          s.add(through);
          s.play(m.Create(through, { rateFunc: m.linear }), win.progress(0.85), { rateFunc: m.linear });
        },
      ),

      paragraph`when the person likes the video the work is done, and the agent exports one MP4 file to send it.`({
        sources: [SHARE, METHOD],
      }),
      say`When the person likes the video, the work is done.`,
      show`the playhead runs to the end of the play bar``40%`((s) => {
        s.add(rest);
        s.play(m.Create(rest, { rateFunc: m.linear }), win.progress(1), { rateFunc: m.linear });
      }),
      say`To send it to other people, the agent exports one MP4 file.`,
      show`the agent carries a small grey file tile from the end of the chain to the person``40%`((s) => {
        s.play(m.FadeIn(file));
        s.play(helper.group.animate.moveTo([END_X, LANE_Y]), { rateFunc: m.linear });
        s.play(file.animate.moveTo([END_X - 0.55, LANE_Y]));
        s.play(helper.group.animate.moveTo([AGENT_X, LANE_Y]), file.animate.moveTo([AGENT_X - 0.55, LANE_Y]), {
          rateFunc: m.linear,
        });
        s.play(helper.group.animate.moveTo([AGENT_X, ACTORS_Y]), file.animate.moveTo([PERSON_X + 0.9, ACTORS_Y]));
      }),

      paragraph`recap: a request becomes four checked assets in a chain, the voice keeps the clock, and a change goes back only as far as it must.`(
        {
          sources: [METHOD, START, NARRATION],
        },
      ),
      say`A request becomes four assets in a chain, and each one passes its check.`,
      show`the browser and the file leave; the chain moves to the left half and fills again tile by tile, each check bar lifting``100%`(
        (s) => {
          s.play(
            m.FadeOut(win.group, through, rest, rebuilt, file, helper.group),
            ...top.tiles.flatMap((t) => t.empty()),
            ...top.checks.map((k) => k.drop()),
          );
          s.play(
            m.ReplacementTransform(top.group, left.group),
            m.ReplacementTransform(
              m.VGroup(...top.checks.map((k) => k.bar)),
              m.VGroup(...left.checks.map((k) => k.bar)),
            ),
          );
          for (const [i, t] of left.tiles.entries()) {
            s.play(...t.fill(), left.checks[i]?.lift() ?? m.Wait());
          }
        },
      ),
      say`The voice keeps the clock, so each picture moves on its words.`,
      show`at the right half, a small time line returns with its green bars and white ticks, and its amber bars drop in under their first ticks``60%`(
        (s) => {
          s.play(m.FadeIn(clock.line, ...clock.bars, ...clock.ticks));
          s.play(m.LaggedStart(...clock.moves.map((x) => m.FadeIn(x, { shift: [0, 0.3] })), { lagRatio: 0.5 }));
        },
      ),
      say`The person watches, and a change goes back only as far as it must.`,
      show`a teal line runs from the person back along the chain to the Storyboard tile, and the last two tiles empty and fill again``60%`(
        (s) => {
          s.add(request2);
          const path: m.Point[] = [[1.85, REQUEST_Y], [1.85, 0.9], left.tiles[2]?.center ?? [0, 0]];
          for (const p of path) s.play(request2.animate.moveTo(p), { rateFunc: m.linear });
          s.play(m.FadeOut(request2));
          const [, , storyboard2, animation2] = left.tiles;
          const [, , c2, c3] = left.checks;
          if (storyboard2 == null || animation2 == null || c2 == null || c3 == null) throw new Error("four tiles");
          s.play(...storyboard2.empty(), ...animation2.empty(), c2.drop(), c3.drop());
          s.play(...storyboard2.fill(), c2.lift());
          s.play(...animation2.fill(), c3.lift());
        },
      ),
    ];
  },
});
