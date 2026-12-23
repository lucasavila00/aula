import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

const { CODE, ERROR, GREY, HOST, INK, box, label, timelineColumn, segment, tick, timeLine } = kit.aula;

const RUN = "../../packages/aula-engine/src/run.ts";
const ENGINE = "../../packages/aula/src/engine.ts";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLI = "../../packages/aula-method/reference/cli.md";
const COMMANDS = "../../packages/aula-video/src/check.ts";
const RENDER = "from-chapter-module-to-video/render.ts.txt";
const RENDER_TASK = "from-chapter-module-to-video/render-task.ts.txt";
const CLOCK = "../../crates/aula-stage/src/chapter.rs";
const SCENE = "../../crates/aula-scene/src/lib.rs";
const STILLS = "../../crates/aula-engine/src/plan/stills.rs";
const PREVIEW = "../../crates/aula-engine/src/plan/preview.rs";

/** The height of the time line. */
const LINE_Y = -1.15;
/** The height of the play bars, under the time line. */
const BAR_Y = -1.3;
/** The height of the scene file block, under the play bars. Its name sits above it, over the caption band. */
const SCENE_Y = -2.2;
/** The two says of the time line: the start and the end of their audio, and their word ticks. */
const SAYS = [
  { x0: -6.0, x1: -0.6, words: [-6.0, -5.0, -4.0, -3.1, -2.2, -1.3] },
  { x0: -0.2, x1: 5.0, words: [-0.2, 0.8, 1.7, 2.6, 3.5, 4.3] },
] as const;
/** The end of the narration audio. */
const AUDIO_END = 5.0;
/** A small gap between two play bars, so that each part reads as one bar. */
const BAR_GAP = 0.06;
/** Each move takes a quarter of its say: the first has two plays of the same run time, two equal parts. */
const QUARTER_END = SAYS[0].x0 + (SAYS[1].x0 - SAYS[0].x0) / 4;
const PART_END = (SAYS[0].x0 + QUARTER_END - BAR_GAP) / 2;
/** The second move ends a quarter of the way to the end of the audio. */
const LAST_END = SAYS[1].x0 + (AUDIO_END - SAYS[1].x0) / 4;
/** How much longer than its say the first move is, when it sets its own length (schematic). */
const LONGER = 1.0;

/** A grey file block from `x0` to `x1`, centered at height `y`. */
const fileBlock = (x0: number, x1: number, y: number, height: number): m.Mobject =>
  m
    .Rectangle({ width: x1 - x0, height })
    .setStroke(GREY, { width: 2.5 })
    .setFill(INK, { opacity: 0.14 })
    .moveTo([(x0 + x1) / 2, y]);

/** An amber play bar from `x0` to `x1` under the time line. */
const playBar = (x0: number, x1: number, color: m.Color = CODE): m.Mobject =>
  m
    .Rectangle({ width: x1 - x0, height: 0.14 })
    .setStroke(color, { width: 0 })
    .setFill(color, { opacity: 1 })
    .moveTo([(x0 + x1) / 2, BAR_Y]);

/** A thin grey hold line from `x0` to `x1` under the time line: the picture holds. */
const holdLine = (x0: number, x1: number): m.Mobject =>
  m.Line([x0, BAR_Y], [x1, BAR_Y]).setStroke(GREY, { width: 2.5 });

/** A box with its name above it, its frame centered at `at`. */
const placed = (name: string, at: m.Point, width: number): ReturnType<typeof box> => {
  const b = box(name, GREY, { width, height: 0.7 });
  b.group.shift(m.sub(at, b.frame.getCenter()));
  return b;
};

/** One frame: a small white square. */
const frame = (x: number, y: number): m.Mobject =>
  m.Square({ sideLength: 0.22 }).setStroke(INK, { width: 1.5 }).setFill(INK, { opacity: 0.35 }).moveTo([x, y]);

/** One chapter process lane: its renderer box, its PNG files box and its frames, at height `y`. */
const lane = (y: number): { renderer: ReturnType<typeof box>; png: ReturnType<typeof box>; frames: m.Mobject[] } => ({
  renderer: placed("renderer", [-3.3, y], 2.0),
  png: placed("PNG files", [3.5, y], 1.6),
  // One faint outline for each frame of one second of the scene: none is drawn yet.
  frames: Array.from({ length: 15 }, (_, i) => frame(-1.99 + i * 0.3, y).setFill(INK, { opacity: 0 })),
});

/** The height of the frames of the middle lane, and the distance between the lanes. */
const LANE_Y = -0.2;
const LANE_GAP = 1.75;

export default AulaChapter({
  id: "drawing-on-the-clock",
  heading: say`Drawing on the clock`,
  metaphor:
    "the time line with its word ticks: move plugs drop onto the ticks, their play bars run along the line, and the engine writes one scene file block from it.",
  camera: "breathe",
  timeline: () => {
    const column = timelineColumn(["paragraph", "say", "show", "say", "show"], {
      width: 1.8,
      top: [-4.8, 2.5],
    });
    const tileGroups = column.tiles.map((t) =>
      m.VGroup(...[t.body, t.words, t.socket, t.plug].filter((x): x is m.Mobject => x !== undefined)),
    );
    const plugs = column.tiles.flatMap((t) => (t.plug === undefined ? [] : [t.plug]));
    const line = timeLine(-6.3, 6.3, LINE_Y);
    const audio = SAYS.map((w) => segment(w.x0, w.x1, LINE_Y));
    const ticks = SAYS.flatMap((w) => w.words.map((x) => tick(x, LINE_Y)));
    /** The two parts of the first move, then the one part of the second move. */
    const parts = [playBar(SAYS[0].x0, PART_END), playBar(PART_END + BAR_GAP, QUARTER_END)] as const;
    const last = playBar(SAYS[1].x0, LAST_END);
    /** The holds after each move, to the next say or to the end of the audio. */
    const holds = [
      holdLine(QUARTER_END + BAR_GAP, SAYS[1].x0 - BAR_GAP),
      holdLine(LAST_END + BAR_GAP, AUDIO_END - BAR_GAP),
    ];
    const [plug0, plug1] = plugs;
    if (plug0 === undefined || plug1 === undefined) throw new Error("two show tiles");
    const scene = fileBlock(-6.0, -5.95, SCENE_Y, 0.6);
    const sceneName = label("scene").moveTo([-0.5, SCENE_Y + 0.3 + 0.27]);
    const checkName = label("check");
    // Above the gap in the green audio, where no plug and no tick stands.
    const gap = m.Line([SAYS[1].x0, LINE_Y + 0.4], [SAYS[1].x0 + LONGER - 0.05, LINE_Y + 0.4]);
    const bracket = m.Brace(gap, m.UP).setColor(ERROR);
    const waitName = label("wait", ERROR).nextTo(bracket, m.UP, { buff: 0.06 });
    const lanes = [lane(LANE_Y + LANE_GAP), lane(LANE_Y), lane(LANE_Y - LANE_GAP)] as const;
    const [top, mid, bottom] = lanes;
    const laneGroup = (l: (typeof lanes)[number]): m.Mobject => m.VGroup(l.renderer.group, l.png.group, ...l.frames);
    const outlines = [1, 0, -1].map((k) =>
      m
        .RoundedRectangle({ width: 9.2, height: 1.5, cornerRadius: 0.14 })
        .setStroke(HOST, { width: 2.5 })
        .setFill(HOST, { opacity: 0 })
        .moveTo([0, LANE_Y + 0.25 + k * LANE_GAP]),
    );
    // The frames that a review needs, of the 15 of one second: frames 0 and 7 are the half
    // seconds (floor(k × 15 / 2)), and frame 4 is a move.
    const KEPT = new Set([0, 4, 7]);
    const kept = lanes.flatMap((l) => l.frames.filter((_, i) => KEPT.has(i)));
    const dropped = lanes.flatMap((l) => l.frames.filter((_, i) => !KEPT.has(i)));
    const midKept = mid.frames.filter((_, i) => KEPT.has(i));
    const keptName = label("moves, every 0.5s").nextTo(outlines[0] ?? line, m.UP, { buff: 0.15 });
    /** A contact sheet: a grid of `cols` × `rows` frames in a file block, centered at `x`. */
    const sheetAt = (x: number, cols: number, rows: number): m.Mobject =>
      m.VGroup(
        fileBlock(x - 1.5, x + 1.5, 0, 2.4),
        ...Array.from({ length: cols * rows }, (_, i) =>
          frame(
            x - ((cols - 1) * 0.6) / 2 + (i % cols) * 0.6,
            ((rows - 1) * 0.5) / 2 - Math.floor(i / cols) * 0.5,
          ).scale(2),
        ),
      );
    const sheets = [sheetAt(-2.2, 3, 3), sheetAt(2.2, 4, 4)] as const;
    const sheetNames = [
      label("stills").nextTo(sheets[0], m.DOWN, { buff: 0.15 }),
      label("motion").nextTo(sheets[1], m.DOWN, { buff: 0.15 }),
    ];
    const reviewName = label("review", HOST).nextTo(m.VGroup(...sheets), m.UP, { buff: 0.3 });

    return [
      paragraph`the render pass runs each move from the first word of the say above it.`({
        sources: [RUN, ENGINE, CHAPTERS, CLOCK],
      }),
      say`aula reads the timeline again to make the picture, now with the word times.`,
      show`the timeline column stands above the time line of one chapter, with its word ticks``50%`((s) => {
        s.play(
          m.LaggedStart(...tileGroups.map((g) => m.FadeIn(g)), { lagRatio: 0.15 }),
          m.LaggedStart(m.Create(line), ...audio.map((a) => m.FadeIn(a)), ...ticks.map((t) => m.FadeIn(t)), {
            lagRatio: 0.08,
          }),
        );
      }),
      say`This time each move runs from the first word of its say.`,
      show`each amber plug drops from its show tile onto the tick of the first word of the say above it``25%`((s) => {
        s.play(
          m.LaggedStart(...[plug0, plug1].map((p, i) => p.animate.moveTo([(SAYS[i]?.x0 ?? 0) + 0.22, LINE_Y + 0.45])), {
            lagRatio: 0.35,
          }),
        );
      }),

      paragraph`a move takes a share of its say, usually a quarter: its plays share that time in proportion to their run times, and the picture holds until the next say.`(
        {
          sources: [ENGINE, CLOCK, "../../crates/aula-stage/README.md"],
        },
      ),
      say`A move takes a share of its say, usually a quarter. Each call to play in it gets a slice of that time, in proportion to its run time. Then the picture holds until the next say.`,
      show`from the first dropped plug, an amber bar grows along the time line in two equal parts, one for each play, a quarter of the way to the next say; then a thin grey hold line runs on to the tick of the next say``25%`(
        (s) => {
          s.play(m.GrowFromEdge(parts[0], m.LEFT, { rateFunc: m.linear }));
          s.play(m.GrowFromEdge(parts[1], m.LEFT, { rateFunc: m.linear }));
          s.play(m.Create(holds[0]));
        },
      ),

      paragraph`the engine records the whole chapter as one scene: its layers and their keys, in one binary file.`({
        sources: [ENGINE, CLOCK, SCENE, "../../crates/aula-stage/README.md"],
      }),
      say`The engine records the whole chapter as one scene, in one binary file.`,
      show`one file block labelled scene grows out of the time line, from left to right, as the line is played, while the second move's bar grows a quarter of its say and its grey hold line runs to the end of the audio``50%`(
        (s) => {
          s.add(scene);
          s.play(m.Transform(scene, fileBlock(-6.0, SAYS[1].x0, SCENE_Y, 0.6), { rateFunc: m.linear }));
          s.play(
            m.Transform(scene, fileBlock(-6.0, LAST_END, SCENE_Y, 0.6), { rateFunc: m.linear }),
            m.GrowFromEdge(last, m.LEFT, { rateFunc: m.linear }),
          );
          s.play(
            m.Transform(scene, fileBlock(-6.0, AUDIO_END, SCENE_Y, 0.6), { rateFunc: m.linear }),
            m.Create(holds[1]),
            m.FadeIn(sceneName),
          );
        },
      ),

      paragraph`check runs the moves in order with every rule, with no clock and no frames.`({
        sources: [COMMANDS, RUN, ENGINE, CLOCK],
      }),
      say`aula check runs the moves in order with every rule. It needs no word times, and it draws no frames.`,
      show`the scene block shrinks to a thin outline; no frames come out of it``25%`((s) => {
        const outline = m
          .Rectangle({ width: AUDIO_END + 6.0, height: 0.4 })
          .setStroke(GREY, { width: 1.5 })
          .setFill(INK, { opacity: 0 })
          .moveTo([(AUDIO_END - 6.0) / 2, SCENE_Y]);
        checkName.nextTo(outline, m.UP, { buff: 0.1 }).alignTo(outline, m.RIGHT);
        s.play(m.Transform(scene, outline), m.FadeIn(checkName));
      }),

      paragraph`a move can give its length in seconds; when it is longer than its say, the narration waits, and preview warns at a wait of one second or more.`(
        { sources: [COMMANDS, RUN, ENGINE, CLOCK] },
      ),
      say`A move can also give its length in seconds. A move longer than its say makes the narration wait.`,
      show`the first move's grey hold line leaves and its two amber parts stretch, in two equal parts, past the tick of the second say; the second say, with its green audio, its ticks, its plug, its bar and its hold line, slides right to the end of the bar, a gap with no audio opens, and the check outline stretches with the line``25%`(
        (s) => {
          // The move in seconds: its two parts still split its length equally.
          const end = SAYS[1].x0 - BAR_GAP + LONGER;
          const split = (SAYS[0].x0 + end - BAR_GAP) / 2;
          s.play(
            m.FadeOut(holds[0]),
            m.Transform(parts[0], playBar(SAYS[0].x0, split)),
            m.Transform(parts[1], playBar(split + BAR_GAP, end)),
          );
          const later = [audio[1], ...ticks.slice(SAYS[0].words.length), plug1, last, holds[1], checkName].filter(
            (x): x is m.Mobject => x !== undefined,
          );
          const longer = m
            .Rectangle({ width: AUDIO_END + LONGER + 6.0, height: 0.4 })
            .setStroke(GREY, { width: 1.5 })
            .setFill(INK, { opacity: 0 })
            .moveTo([(AUDIO_END + LONGER - 6.0) / 2, SCENE_Y]);
          s.play(...later.map((x) => x.animate.shift([LONGER, 0])), m.Transform(scene, longer));
        },
      ),
      say`Preview warns when the narration waits for one second or more.`,
      show`a red bracket marks the gap with no audio, with the name wait``25%`((s) => {
        s.play(m.GrowFromEdge(bracket, m.LEFT), m.FadeIn(waitName));
      }),

      paragraph`a second WebAssembly component, the renderer, draws the frames of the scene as PNG images.`({
        sources: [RENDER, RENDER_TASK, SCENE, COMMANDS, STILLS],
      }),
      say`Preview draws the frames with a second WebAssembly component, the renderer. The renderer makes each frame a PNG image.`,
      show`the red marks, the timeline and the time line leave; the scene file block enters a grey renderer box, and a row of faint frame outlines, one for each frame of the scene, appears beside it toward a grey PNG files box``25%`(
        (s) => {
          s.play(m.FadeOut(m.VGroup(bracket, waitName)));
          s.play(
            m.FadeOut(m.VGroup(...tileGroups, line, ...audio, ...ticks, ...plugs, ...parts, last, holds[1], checkName)),
          );
          s.play(m.Transform(scene, fileBlock(-6.3, -5.0, LANE_Y, 0.7)), sceneName.animate.moveTo([-5.65, LANE_Y]));
          s.play(m.FadeIn(mid.renderer.group), m.FadeIn(mid.png.group));
          s.play(m.FadeOut(m.VGroup(scene, sceneName), { targetPosition: mid.renderer.frame.getCenter(), scale: 0.3 }));
          s.play(
            m.LaggedStart(...mid.frames.map((f) => m.FadeIn(f)), {
              lagRatio: 0.12,
            }),
          );
        },
      ),
      paragraph`each chapter draws in its own Node child process, which saves each image as a file.`({
        sources: [RENDER, RENDER_TASK, SCENE, COMMANDS, STILLS],
      }),
      say`Each chapter draws in its own Node child process. That process saves each image as a file.`,
      show`the renderer and PNG files pair copies into three parallel lanes, one for each chapter, inside three blue process outlines``25%`(
        (s) => {
          const up = laneGroup(top).shift([0, -LANE_GAP]);
          const down = laneGroup(bottom).shift([0, LANE_GAP]);
          s.add(up, down);
          s.play(up.animate.shift([0, LANE_GAP]), down.animate.shift([0, -LANE_GAP]));
          s.play(...outlines.map((o) => m.Create(o)));
        },
      ),

      paragraph`preview draws only the frames that a review needs: one at each move, and one each half second.`({
        sources: [RENDER, RENDER_TASK, COMMANDS, STILLS, PREVIEW],
      }),
      say`Preview draws only the frames that a review needs, one at each move and one each half second.`,
      show`in each lane only the frame at a move and the frames each half second fill white; the other outlines fade, never drawn``40%`(
        (s) => {
          s.play(
            ...kept.map((f) => f.animate.setFill(INK, { opacity: 0.35 })),
            m.FadeOut(m.VGroup(...dropped)),
            m.FadeIn(keptName),
          );
        },
      ),

      paragraph`the renderer tiles the stills and the motion frames into contact sheets for the review.`({
        sources: [RENDER_TASK, CLI, "../../packages/aula-method/REVIEW.md"],
      }),
      say`The renderer then tiles these pictures into contact sheets for the reviewer.`,
      show`the other lanes leave; the kept frames of the middle chapter gather into that chapter's own two grid sheets, stills and motion, under a blue review label``25%`(
        (s) => {
          const others = kept.filter((f) => !midKept.includes(f));
          s.play(
            m.FadeOut(
              m.VGroup(...lanes.flatMap((l) => [l.renderer.group, l.png.group]), ...outlines, keptName, ...others),
            ),
          );
          s.play(m.FadeTransform(m.VGroup(...midKept), m.VGroup(...sheets)));
          s.play(m.FadeIn(m.VGroup(...sheetNames)), m.FadeIn(reviewName));
        },
      ),
    ];
  },
});
