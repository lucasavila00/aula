import { m, defineChapter, say, show } from "@beff/aula";

import { kit } from "example-kit";

import {
  AUDIO,
  CODE,
  ERROR,
  FAINT,
  GREY,
  HOST,
  INK,
  TEXT,
  box,
  label,
  rowColumn,
  segment,
  tick,
  timeLine,
} from "./parts.ts";

const RUN = "packages/aula/src/run.ts";
const ENGINE = "packages/aula/src/engine.ts";
const CHAPTERS = "docs/agents/chapters.md";
const CLI = "docs/agents/cli.md";
const COMMANDS = "packages/aula-cli/src/commands.ts";
const RENDER = "packages/aula-cli/src/render.ts";
const CHILD = "packages/aula-cli/src/render-child.ts";

/** The height of the time line. */
const LINE_Y = -1.8;
/** The height of the play bars, under the time line. */
const BAR_Y = -1.95;
/** The three says of the time line: the start and the end of their audio, and their word ticks. */
const SAYS = [
  { x0: -6.0, x1: -2.4, words: [-6.0, -5.2, -4.5, -3.7, -3.0] },
  { x0: -2.0, x1: 1.4, words: [-2.0, -1.3, -0.5, 0.2, 0.8] },
  { x0: 1.8, x1: 5.0, words: [1.8, 2.5, 3.3, 4.0, 4.5] },
] as const;
/** The schematic run time of the play of each move, as a length on the time line. */
const RUNS = [1.4, 1.2, 2.0] as const;
/** The end of the narration audio. */
const AUDIO_END = 5.0;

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

/** A box with its name above it, its frame centered at `at`. */
const placed = (name: string, at: m.Point, width: number): ReturnType<typeof box> => {
  const b = box(name, GREY, { width, height: 0.7 });
  b.group.shift(m.sub(at, b.frame.getCenter()));
  return b;
};

/** One frame: a small white square. */
const frame = (x: number, y: number): m.Mobject =>
  m.Square({ sideLength: 0.22 }).setStroke(INK, { width: 1.5 }).setFill(INK, { opacity: 0.35 }).moveTo([x, y]);

/** One chapter process lane: its renderer box, its ffmpeg box and its frames, at height `y`. */
const lane = (
  y: number,
): { renderer: ReturnType<typeof box>; ffmpeg: ReturnType<typeof box>; frames: m.Mobject[] } => ({
  renderer: placed("renderer", [-3.3, y], 2.0),
  ffmpeg: placed("ffmpeg", [3.5, y], 1.6),
  frames: Array.from({ length: 15 }, (_, i) => frame(-1.99 + i * 0.3, y)),
});

/** The height of the frames of the middle lane, and the distance between the lanes. */
const LANE_Y = -0.2;
const LANE_GAP = 1.75;

export default defineChapter({
  heading: "Drawing on the clock",
  metaphor:
    "the time line with its word ticks: move plugs drop onto the ticks, their play bars run along the line, and the engine writes one Lottie file block from it.",
  rows: () => {
    const column = rowColumn(["paragraph", "say", "show", "say", "show", "say", "show"], {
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
    const bars = [
      playBar(SAYS[0].x0, SAYS[0].x0 + RUNS[0]),
      playBar(SAYS[1].x0, SAYS[1].x0 + RUNS[1]),
      playBar(SAYS[2].x0, SAYS[2].x0 + RUNS[2]),
    ] as const;
    const [plug0, plug1, plug2] = plugs;
    if (plug0 === undefined || plug1 === undefined || plug2 === undefined) throw new Error("three show tiles");
    const lottie = fileBlock(-6.0, -5.95, -3.0, 0.6);
    const lottieName = label("Lottie").moveTo([-0.5, -3.0]);
    const checkName = label("check");
    const gap = m.Line([SAYS[1].x0, BAR_Y - 0.1], [SAYS[1].x0 + 0.8, BAR_Y - 0.1]);
    const bracket = m.Brace(gap, m.DOWN).setColor(ERROR);
    const gapName = label("0.6 s", ERROR, 20).nextTo(bracket, m.DOWN, { buff: 0.06 });
    const over = playBar(AUDIO_END, 6.0, ERROR);
    const lanes = [lane(LANE_Y + LANE_GAP), lane(LANE_Y), lane(LANE_Y - LANE_GAP)] as const;
    const [top, mid, bottom] = lanes;
    const laneGroup = (l: (typeof lanes)[number]): m.Mobject => m.VGroup(l.renderer.group, l.ffmpeg.group, ...l.frames);
    const outlines = [1, 0, -1].map((k) =>
      m
        .RoundedRectangle({ width: 9.2, height: 1.5, cornerRadius: 0.14 })
        .setStroke(HOST, { width: 2.5 })
        .setFill(HOST, { opacity: 0 })
        .moveTo([0, LANE_Y + 0.25 + k * LANE_GAP]),
    );
    const fps5 = label("5 fps").nextTo(outlines[1] ?? line, m.RIGHT, { buff: 0.15 });
    const fps15 = label("15 fps").nextTo(outlines[1] ?? line, m.RIGHT, { buff: 0.15 });
    const thin = lanes.flatMap((l) => l.frames.filter((_, i) => i % 3 !== 0));
    const strips = lanes.map((l) =>
      m
        .Rectangle({ width: 3.0, height: 0.5 })
        .setStroke(GREY, { width: 2 })
        .setFill(INK, { opacity: 0.3 })
        .moveTo([0.25, l.frames[0]?.getY() ?? 0]),
    );
    const waveform = m.VGroup(
      ...Array.from({ length: 70 }, (_, i) => {
        const h = 0.12 + 0.55 * Math.abs(Math.sin(i * 0.7) * Math.cos(i * 0.23));
        return m
          .Rectangle({ width: 0.06, height: h })
          .setStroke(AUDIO, { width: 0 })
          .setFill(AUDIO, { opacity: 1 })
          .moveTo([-4.45 + i * 0.129, -0.5]);
      }),
    );
    const video = fileBlock(-5.4, 3.4, 0.1, 1.9);
    const mp4 = label("MP4").moveTo(video.getCenter());
    const subtitleFile = m
      .Rectangle({ width: 0.5, height: 1.9 })
      .setStroke(TEXT, { width: 2.5 })
      .setFill(TEXT, { opacity: 0.12 })
      .moveTo([4.2, 0.1]);
    const subtitleLines = m.VGroup(
      ...[0, 1, 2, 3, 4].map((i) =>
        m.Line([4.05, 0.7 - i * 0.3], [4.35, 0.7 - i * 0.3]).setStroke(TEXT, { width: 2.5 }),
      ),
    );
    const subtitles = label("subtitles").nextTo(subtitleFile, m.DOWN, { buff: 0.15 });

    return [
      kit.paragraph({
        sources: [RUN, ENGINE, CHAPTERS],
        mechanism: "the render pass runs each move at the first word of the say above it.",
        labels: ["move", "first word"],
      }),
      say("To make the picture, aula reads the rows again, with the word times."),
      show("the row column stands above the time line of one chapter, with its word ticks", (s) => {
        s.play(
          m.LaggedStart(...tileGroups.map((g) => m.FadeIn(g)), { lagRatio: 0.15 }),
          m.LaggedStart(m.Create(line), ...audio.map((a) => m.FadeIn(a)), ...ticks.map((t) => m.FadeIn(t)), {
            lagRatio: 0.08,
          }),
          { runTime: 1.8 },
        );
      }),
      say("This time each move runs, on the first word of the say above it."),
      show("each amber plug drops from its show tile onto the tick of the first word of the say above it", (s) => {
        s.play(
          m.LaggedStart(
            ...[plug0, plug1, plug2].map((p, i) => p.animate.moveTo([(SAYS[i]?.x0 ?? 0) + 0.22, LINE_Y + 0.45])),
            { lagRatio: 0.35 },
          ),
          { runTime: 2.2 },
        );
      }),

      kit.paragraph({
        sources: [ENGINE, CHAPTERS, "docs/agents/development.md"],
        mechanism:
          "each play advances the clock by its run time, and the engine records the chapter as one Lottie file.",
        labels: ["run time", "Lottie"],
      }),
      say("Inside a move, each call to play runs for its run time, and moves the clock forward."),
      show("from one dropped plug, an amber bar grows along the time line, as long as its run time", (s) => {
        s.play(m.GrowFromEdge(bars[0], m.LEFT, { rateFunc: m.linear }), { runTime: 1.4 });
      }),
      say("The engine records the whole chapter as one Lottie file."),
      show(
        "one file block labelled Lottie grows out of the time line, from left to right, as the line is played",
        (s) => {
          s.add(lottie);
          s.play(m.Transform(lottie, fileBlock(-6.0, SAYS[1].x0, -3.0, 0.6), { rateFunc: m.linear }), { runTime: 0.9 });
          s.play(
            m.Transform(lottie, fileBlock(-6.0, SAYS[2].x0, -3.0, 0.6), { rateFunc: m.linear }),
            m.GrowFromEdge(bars[1], m.LEFT, { rateFunc: m.linear }),
            { runTime: 0.9 },
          );
          s.play(
            m.Transform(lottie, fileBlock(-6.0, AUDIO_END, -3.0, 0.6), { rateFunc: m.linear }),
            m.GrowFromEdge(bars[2], m.LEFT, { rateFunc: m.linear }),
            m.FadeIn(lottieName),
            { runTime: 0.8 },
          );
        },
      ),

      kit.paragraph({
        sources: [COMMANDS, CHAPTERS, CLI],
        mechanism: "check runs the same pass with every rule, without drawing frames, and flags timing faults.",
        labels: ["check", "0.6 s"],
      }),
      say("aula check runs this same pass with every rule, and draws no frames."),
      show("the Lottie block shrinks to a thin outline; no frames come out of it", (s) => {
        const outline = m
          .Rectangle({ width: AUDIO_END + 6.0, height: 0.4 })
          .setStroke(GREY, { width: 1.5 })
          .setFill(INK, { opacity: 0 })
          .moveTo([(AUDIO_END - 6.0) / 2, -3.0]);
        checkName.nextTo(outline, m.RIGHT, { buff: 0.2 });
        s.play(m.Transform(lottie, outline), m.FadeIn(checkName), { runTime: 1.0 });
      }),
      say("It flags a move that starts more than six tenths of a second after its word."),
      show(
        "one amber bar slides right, away from its tick; a red bracket marks the gap between the tick and the bar",
        (s) => {
          s.play(bars[1].animate.shift([0.8, 0]), plug1.animate.shift([0.8, 0]), { runTime: 1.0 });
          s.play(m.GrowFromEdge(bracket, m.LEFT), m.FadeIn(gapName), { runTime: 0.8 });
        },
      ),
      say("And a chapter that plays longer than its narration is an error."),
      show("the last amber bar grows past the end of the green audio, and its part beyond the end turns red", (s) => {
        s.play(m.Transform(bars[2], playBar(SAYS[2].x0, 6.0), { rateFunc: m.linear }), { runTime: 1.2 });
        s.play(m.FadeIn(over), { runTime: 0.6 });
      }),

      kit.paragraph({
        sources: [RENDER, CHILD, "packages/aula-cli/src/stills.ts"],
        mechanism:
          "a second WebAssembly component draws the Lottie frames, one Node child process per job, and ffmpeg encodes them.",
        labels: ["renderer", "ffmpeg", "5 fps", "15 fps"],
      }),
      say("Preview and render draw the frames with a second WebAssembly component, the renderer."),
      show(
        "the red marks leave; the Lottie file block enters a grey renderer box, and frames come out of it into a grey ffmpeg box",
        (s) => {
          s.play(m.FadeOut(m.VGroup(bracket, gapName, over)), { runTime: 0.5 });
          s.play(m.FadeOut(m.VGroup(...tileGroups, line, ...audio, ...ticks, ...plugs, ...bars, checkName)), {
            runTime: 0.6,
          });
          s.play(
            m.Transform(lottie, fileBlock(-6.3, -5.0, LANE_Y, 0.7)),
            lottieName.animate.moveTo([-5.65, LANE_Y]),
            m.FadeIn(mid.renderer.group),
            m.FadeIn(mid.ffmpeg.group),
            { runTime: 0.8 },
          );
          s.play(
            m.FadeOut(m.VGroup(lottie, lottieName), { targetPosition: mid.renderer.frame.getCenter(), scale: 0.3 }),
            { runTime: 0.7 },
          );
          s.play(
            m.LaggedStart(...mid.frames.map((f) => m.GrowFromPoint(f, mid.renderer.frame.getCenter())), {
              lagRatio: 0.12,
            }),
            { runTime: 1.3 },
          );
        },
      ),
      say("Each chapter draws in its own Node child process, and ffmpeg encodes its frames."),
      show(
        "the renderer and ffmpeg pair copies into three parallel lanes, one for each chapter, inside three blue process outlines",
        (s) => {
          const up = laneGroup(top).shift([0, -LANE_GAP]);
          const down = laneGroup(bottom).shift([0, LANE_GAP]);
          s.add(up, down);
          s.play(up.animate.shift([0, LANE_GAP]), down.animate.shift([0, -LANE_GAP]), { runTime: 1.0 });
          s.play(...outlines.map((o) => m.Create(o)), { runTime: 0.8 });
        },
      ),
      say("Preview draws five frames a second, for review. Render draws fifteen."),
      show("the frames in the lanes thin out to five per second, then fill in to fifteen per second", (s) => {
        s.play(m.FadeOut(m.VGroup(...thin)), m.FadeIn(fps5), { runTime: 0.8 });
        s.wait(2.2);
        s.play(m.FadeIn(m.VGroup(...thin)), m.FadeTransform(fps5, fps15), { runTime: 0.8 });
      }),

      kit.paragraph({
        sources: [COMMANDS, CLI, "packages/aula-cli/src/media.ts"],
        mechanism: "render joins the chapter videos and the narration into one MP4 file with subtitles.",
        labels: ["MP4", "subtitles"],
      }),
      say("Last, render joins the chapters, end to end, with the narration, into one MP4 file and its subtitles."),
      show(
        "the three chapter strips join end to end over one long green waveform, and the whole becomes one video block with a thin subtitle file beside it",
        (s) => {
          s.play(
            ...lanes.map((l, i) => m.ReplacementTransform(m.VGroup(...l.frames), strips[i] ?? line)),
            m.FadeOut(m.VGroup(...lanes.flatMap((l) => [l.renderer.group, l.ffmpeg.group]), ...outlines, fps15)),
            { runTime: 1.0 },
          );
          s.play(
            ...strips.map((st, i) => st.animate.moveTo([-3.0 + i * 3.0, 0.5])),
            m.LaggedStart(...waveform.submobjects.map((b) => m.GrowFromEdge(b, m.DOWN)), { lagRatio: 0.02 }),
            { runTime: 1.2 },
          );
          s.wait(0.4);
          s.play(
            m.FadeTransform(m.VGroup(...strips, waveform), video),
            m.FadeIn(mp4),
            m.FadeIn(m.VGroup(subtitleFile, subtitleLines)),
            m.FadeIn(subtitles),
            { runTime: 1.2 },
          );
        },
      ),
    ];
  },
});
