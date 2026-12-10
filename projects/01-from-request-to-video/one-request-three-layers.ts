import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, ENGINE, ERROR, GREY, HOST, INK, arrow, box, label } = kit.aula;

/** The height of the picture rows of the request: person, agent, path and browser. */
const ROW = 0.5;
/** The left and right edges of the three slabs. */
const SLAB_X0 = -3.2;
const SLAB_X1 = 3.45;
/** The height of one slab, and the centre heights of core, framework and project. */
const SLAB_H = 1.15;
const CORE_Y = -2.65;
const FRAMEWORK_Y = -0.95;
const PROJECT_Y = 0.75;

/** The blue browser window: a frame, a title strip, a play mark and a play bar of five green
 * chapter blocks (built chapters). */
function browserWindow(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 2.8;
  const h = 2.0;
  const frame = m
    .RoundedRectangle({ width: w, height: h, cornerRadius: 0.12 })
    .setStroke(HOST, { width: 3 })
    .setFill(HOST, { opacity: 0.1 })
    .moveTo([x, y]);
  const strip = m.Line([x - w / 2, y + h / 2 - 0.3], [x + w / 2, y + h / 2 - 0.3]).setStroke(HOST, { width: 2 });
  const dots = [0, 1, 2].map((i) =>
    m.Dot([x - w / 2 + 0.2 + i * 0.16, y + h / 2 - 0.15], { radius: 0.045 }).setColor(HOST),
  );
  const play = m
    .Triangle()
    .scale(0.16)
    .rotate(-m.PI / 2)
    .setStroke(INK, { width: 0 })
    .setFill(INK, { opacity: 1 })
    .moveTo([x, y + 0.05]);
  const blocks = [0, 1, 2, 3, 4].map((i) =>
    m
      .Rectangle({ width: 0.42, height: 0.16 })
      .setStroke(AUDIO, { width: 1.5 })
      .setFill(AUDIO, { opacity: 0.7 })
      .moveTo([x - 1.0 + i * 0.5, y - h / 2 + 0.3]),
  );
  return m.VGroup(frame, strip, ...dots, play, ...blocks);
}

/** A grey slab of the layer stack, centred at height `y`. */
function slab(y: number): m.Mobject {
  return m
    .RoundedRectangle({ width: SLAB_X1 - SLAB_X0, height: SLAB_H, cornerRadius: 0.1 })
    .setStroke(GREY, { width: 2.5 })
    .setFill(GREY, { opacity: 0.18 })
    .moveTo([(SLAB_X0 + SLAB_X1) / 2, y]);
}

/** The name of a slab, at its left. */
const slabName = (text: string, y: number): m.Mobject =>
  label(text, INK, 24)
    .moveTo([SLAB_X0 + 0.25, y])
    .alignTo([SLAB_X0 + 0.25, y], m.LEFT);

/** A small grey page with its name under it. */
function namedPage(name: string, center: m.Point): m.Mobject {
  const page = kit.document(GREY, 0.4, 0.5).moveTo(center);
  return m.VGroup(page, label(name, INK, 18).nextTo(page, m.DOWN, { buff: 0.07 }));
}

/** A small filled triangle that points along `direction`, with its tip at `tip`. */
function arrowTip(tip: m.Point, direction: m.Point, color: m.Color): m.Mobject {
  const angle = Math.atan2(direction[1], direction[0]);
  const len = Math.hypot(direction[0], direction[1]);
  const t = m
    .Triangle()
    .scale(0.13)
    .rotate(angle - m.PI / 2)
    .setStroke(color, { width: 0 })
    .setFill(color, { opacity: 1 });
  return t.moveTo([tip[0] - (direction[0] / len) * 0.1, tip[1] - (direction[1] / len) * 0.1]);
}

export default AulaChapter({
  id: "one-request-three-layers",
  heading: say`One request, three layers`,
  metaphor:
    "the layer stack: three grey slabs, core at the bottom, framework in the middle, project on top, with the person on the left and the browser window on the right.",
  camera: "push-in",
  rows: () => {
    // Paragraph 1: the person, the agent, the browser window and the path between them.
    const person = kit.figure({ color: INK, scale: 1.5 }).moveTo([-6.2, ROW]);
    const agent = kit.figure({ color: INK, scale: 1.5, label: "agent", size: 20 }).moveTo([-4.4, ROW - 0.12]);
    const agentName = agent.submobjects[1] ?? agent;
    const request = arrow([-5.75, ROW], [-4.85, ROW], INK);
    const browser = browserWindow([5.3, ROW]);
    const backStart: m.Point = [4.6, ROW + 1.08];
    const backHandle: m.Point = [-4.6, 2.6];
    const backEnd: m.Point = [-6.2, ROW + 0.62];
    const back = m.VGroup(
      m.CubicBezier(backStart, [2.0, 2.6], backHandle, backEnd).setStroke(GREY, { width: 4 }),
      arrowTip(backEnd, [backEnd[0] - backHandle[0], backEnd[1] - backHandle[1]], GREY),
    );
    const path = m.Line([-3.85, ROW], [3.85, ROW]).setStroke(GREY, { width: 4 });

    // Paragraph 2: the skill document and the ten steps on the path.
    const skill = m.VGroup(kit.document(GREY, 0.4, 0.5), label("skill", INK, 18));
    skill.submobjects[1]?.nextTo(skill.submobjects[0] ?? skill, m.DOWN, { buff: 0.07 });
    skill.moveTo([-7.7, ROW + 0.58]);
    const steps = m.VGroup(
      ...Array.from({ length: 10 }, (_, i) =>
        m
          .RoundedRectangle({ width: 0.44, height: 0.44, cornerRadius: 0.06 })
          .setStroke(GREY, { width: 2.5 })
          .setFill(GREY, { opacity: 0.35 })
          .moveTo([-3.15 + i * 0.7, ROW]),
      ),
    );

    // Paragraph 3: the layer stack and what each layer holds.
    const slabs = [slab(CORE_Y), slab(FRAMEWORK_Y), slab(PROJECT_Y)];
    const coreName = slabName("core", CORE_Y);
    const engineFrame = box("", ENGINE, { width: 1.5, height: 0.62, fill: 0.3 }).frame.moveTo([-0.7, CORE_Y]);
    const engine = m.VGroup(engineFrame, label("engine", INK, 18).moveTo([-0.7, CORE_Y]));
    const cliFrame = box("", HOST, { width: 2.05, height: 0.62, fill: 0.3 }).frame.moveTo([1.2, CORE_Y]);
    const cli = m.VGroup(cliFrame, label("command line", INK, 18).moveTo([1.2, CORE_Y]));
    const frameworkName = slabName("framework", FRAMEWORK_Y);
    const docs = [
      ["skill", -0.6],
      ["rules", 0.2],
      ["rubric", 1.0],
    ].map(([name, x]) => namedPage(String(name), [Number(x), FRAMEWORK_Y + 0.13]));
    const projectName = slabName("project", PROJECT_Y);
    const sources = m.VGroup(
      ...[2, 1, 0].map((k) => kit.document(GREY, 0.4, 0.5).moveTo([0.0 + k * 0.12, PROJECT_Y - 0.1 + k * 0.1])),
    );
    // A kit of pictures: three small shapes in a box, not the word, so the labels on screen stay few.
    const kitBox = m.VGroup(
      box("", GREY, { width: 1.0, height: 0.8, fill: 0.1 }).frame.moveTo([1.6, PROJECT_Y - 0.05]),
      m
        .Circle({ radius: 0.08 })
        .setStroke(INK, { width: 2 })
        .moveTo([1.33, PROJECT_Y + 0.17]),
      m
        .Square({ sideLength: 0.16 })
        .setStroke(INK, { width: 2 })
        .moveTo([1.6, PROJECT_Y + 0.17]),
      m
        .Triangle()
        .scale(0.1)
        .setStroke(INK, { width: 2 })
        .moveTo([1.87, PROJECT_Y + 0.17]),
    );

    // Paragraph 4: the dependency arrows and the project's check.
    const downs = [
      arrow([2.45, PROJECT_Y - 0.2], [2.45, FRAMEWORK_Y + 0.2]),
      arrow([2.45, FRAMEWORK_Y - 0.2], [2.45, CORE_Y + 0.2]),
    ];
    // The red arrow up from core to framework, in two pieces that break apart in the gap.
    const UP_X = 3.0;
    const upLow = m.Line([UP_X, CORE_Y - 0.1], [UP_X, CORE_Y + 0.8]).setStroke(ERROR, { width: 8 });
    const upHigh = m.VGroup(
      m.Line([UP_X, CORE_Y + 0.8], [UP_X, FRAMEWORK_Y - 0.2]).setStroke(ERROR, { width: 8 }),
      arrowTip([UP_X, FRAMEWORK_Y - 0.05], [0, 1], ERROR).scale(1.5),
    );
    const check = m
      .RoundedRectangle({ width: 0.4, height: 0.3, cornerRadius: 0.04 })
      .setStroke(CODE, { width: 0 })
      .setFill(CODE, { opacity: 1 })
      .moveTo([1.6, PROJECT_Y - 0.22]);
    const prong = m
      .Rectangle({ width: 0.12, height: PROJECT_Y - 0.3 - (FRAMEWORK_Y + 0.3) })
      .setStroke(CODE, { width: 0 })
      .setFill(CODE, { opacity: 1 })
      .moveTo([1.6, (PROJECT_Y - 0.3 + FRAMEWORK_Y + 0.3) / 2]);
    const socket = m
      .RoundedRectangle({ width: 0.34, height: 0.2, cornerRadius: 0.04 })
      .setStroke(CODE, { width: 2 })
      .setFill(CODE, { opacity: 0.3 })
      .moveTo([1.6, FRAMEWORK_Y + 0.3]);

    return [
      paragraph`a person asks an agent for a video and later watches it in the browser; aula does the work in between.`(
        {
          sources: ["docs/humans/what-is-aula.md", "docs/humans/ask-for-a-video.md", "docs/humans/watch.md"],
        },
      ),
      say`A person asks a coding agent for a video. They give it a subject and sources.`,
      show`a white person figure on the left sends a short arrow to a second white figure, the agent``25%`((s) => {
        s.play(m.FadeIn(person), m.FadeIn(agent));
        s.play(m.GrowArrow(request));
      }),
      say`Later, the person watches the video in a browser. They ask for changes in plain words.`,
      show`a blue browser window with a play bar opens on the right, and an arrow goes from it back to the person``40%`(
        (s) => {
          s.play(m.FadeIn(browser, { scale: 0.6 }));
          s.play(m.Create(back));
        },
      ),
      say`This video follows one video through every step in between.`,
      show`a grey path draws from the agent to the browser window``25%`((s) => {
        s.play(m.Create(path));
      }),

      paragraph`the agent gets the method from the aula skill: ten steps, with their rules and reviews.`({
        sources: ["docs/humans/set-up.md", "packages/aula-method/METHOD.md"],
      }),
      say`The person tells the agent to install the aula skill.`,
      show`a small grey document marked skill slides in from the left edge, over the person``90%`((s) => {
        // In from the left edge, over the person, to a hold between the request arrow and the arrow back.
        s.add(skill);
        s.play(skill.animate.moveTo([-5.3, ROW + 0.58]));
      }),
      say`The skill tells the agent how to make a video.`,
      show`the skill document goes into the agent figure``25%`((s) => {
        s.play(m.FadeOut(skill, { targetPosition: [-4.4, ROW + 0.05], scale: 0.2 }));
      }),
      say`It has ten steps from the start to the watch, each with its rules and reviews.`,
      show`ten small grey step boxes, with no numbers, line up along the path from the agent to the browser``25%`(
        (s) => {
          s.play(m.LaggedStart(...steps.submobjects.map((b) => m.GrowFromCenter(b)), { lagRatio: 0.25 }));
        },
      ),

      paragraph`aula has three layers; the core, at the bottom, runs a video: the engine and the command line tool.`({
        sources: ["README.md", "docs/agents/development.md"],
      }),
      say`Under the skill, aula has three layers.`,
      show`the path, the step boxes and the agent's name leave, and three grey slabs stack up in the middle of the screen``25%`(
        (s) => {
          // The agent's name has done its job: it leaves with the path, so the layers get the labels.
          s.play(m.FadeOut(path, steps), m.FadeOut(back), m.FadeOut(agentName));
          s.play(m.LaggedStart(...slabs.map((b) => m.FadeIn(b, { shift: m.mul(m.DOWN, 0.4) })), { lagRatio: 0.4 }));
        },
      ),
      say`The bottom layer is the core, with the engine and the command line tool. It knows rows, word times and pictures.`,
      show`the bottom slab gets the name core, and a violet engine box and a blue command line box appear in it``25%`(
        (s) => {
          s.play(m.FadeIn(coreName));
          s.play(m.FadeIn(engine), m.FadeIn(cli));
        },
      ),

      paragraph`the framework, aula method, in the middle, says how to make a good video: the skill, the rules and the review rubric.`(
        {
          sources: ["README.md", "docs/agents/development.md"],
        },
      ),
      say`The middle layer is the framework, aula method. It adds one way to make a video: the skill, the rules for scripts and pictures, and the review rubric.`,
      show`the middle slab gets the name framework, and three small grey documents, skill, rules and rubric, drop into it``25%`(
        (s) => {
          s.play(m.FadeIn(frameworkName));
          s.play(m.LaggedStart(...docs.map((d) => m.FadeIn(d, { shift: m.mul(m.DOWN, 0.6) })), { lagRatio: 0.3 }));
        },
      ),

      paragraph`the project, on top, belongs to the person and holds the subject: the sources, a kit of pictures and its own rules.`(
        {
          sources: ["README.md", "docs/agents/development.md"],
        },
      ),
      say`The top layer is the project, which belongs to the person. It holds the sources, a kit of pictures, and its own rules.`,
      show`the top slab gets the name project, and a stack of source pages and a small kit box of three shapes appear in it``40%`(
        (s) => {
          s.play(m.FadeIn(projectName));
          s.play(m.FadeIn(sources, { shift: m.mul(m.DOWN, 0.3) }), m.FadeIn(kitBox));
        },
      ),

      paragraph`dependencies go down only, so the core stays free of any subject.`({
        sources: ["README.md", "docs/agents/development.md", "AGENTS.md", "packages/aula-method/METHOD.md"],
      }),
      say`Each layer imports only from the layers below. The core never imports the framework, and such an import fails a lint rule.`,
      show`grey arrows point down from project to framework and from framework to core; a red arrow starts up from core to framework and breaks``40%`(
        (s) => {
          // Fade the arrows in whole, and draw the red one at a constant rate, so no arrow shows as a dot.
          s.play(m.LaggedStart(...downs.map((a) => m.FadeIn(a, { shift: m.mul(m.DOWN, 0.25) })), { lagRatio: 0.5 }));
          s.wait();
          s.play(m.Create(upLow), { rateFunc: m.linear });
          s.play(m.Create(upHigh), { rateFunc: m.linear });
          s.play(upHigh.animate.shift([-0.12, 0.2]).rotate(0.15));
          s.wait();
          s.play(m.FadeOut(upLow, upHigh));
        },
      ),
      say`So the core stays free of any subject.`,

      paragraph`a project adds its own checks in its kit, without a change to aula.`({
        sources: ["README.md", "docs/agents/development.md", "AGENTS.md", "packages/aula-method/METHOD.md"],
      }),
      say`A project adds its own checks in its kit. aula does not change.`,
      show`an amber check block grows in the kit box of the project slab and plugs down into the framework slab, and the framework and core slabs stay as they are``25%`(
        (s) => {
          s.play(m.GrowFromCenter(check));
          s.play(m.GrowFromEdge(prong, m.UP), m.FadeIn(socket));
        },
      ),
    ];
  },
});
