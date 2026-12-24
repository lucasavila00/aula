import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { CODE, ERROR, GREY, INK, label, timelineColumn, segment, tick, timeLine } = kit.aula;

const RUN = "../../packages/aula-engine/src/run.ts";
const ENGINE = "../../packages/aula/src/engine.ts";
const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const CLOCK = "../../crates/aula-stage/src/chapter.rs";
const SCENE = "../../crates/aula-scene/src/lib.rs";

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
    // Above the gap in the green audio, where no plug and no tick stands.
    const gap = m.Line([SAYS[1].x0, LINE_Y + 0.4], [SAYS[1].x0 + LONGER - 0.05, LINE_Y + 0.4]);
    const bracket = m.Brace(gap, m.UP).setColor(ERROR);
    const waitName = label("wait", ERROR).nextTo(bracket, m.UP, { buff: 0.06 });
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
      say`This time each move runs, and it starts with the first word of its say.`,
      show`each amber plug drops from its show tile onto the tick of the first word of the say above it``25%`((s) => {
        s.play(
          m.LaggedStart(...[plug0, plug1].map((p, i) => p.animate.moveTo([(SAYS[i]?.x0 ?? 0) + 0.22, LINE_Y + 0.45])), {
            lagRatio: 0.35,
          }),
        );
      }),

      paragraph`a move takes the share of its say that its show gives: its plays share that time in proportion to their run times, and the picture holds until the next say.`(
        {
          sources: [ENGINE, CLOCK, "../../crates/aula-stage/README.md"],
        },
      ),
      say`The show gives the move a share of the say, here a quarter. Each call to play in it gets a slice of that time, in proportion to its run time. Then the picture holds until the next say.`,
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

      paragraph`a move can give its length in seconds; when it is longer than its say, the narration waits.`({
        sources: [CHAPTERS, ENGINE, CLOCK],
      }),
      say`A move can also give its length in seconds. A move longer than its say makes the narration wait.`,
      show`the first move's grey hold line leaves and its two amber parts stretch, in two equal parts, past the tick of the second say; the second say, with its green audio, its ticks, its plug, its bar and its hold line, slides right to the end of the bar, a gap with no audio opens, and the scene block grows with the line``25%`(
        (s) => {
          // The move in seconds: its two parts still split its length equally.
          const end = SAYS[1].x0 - BAR_GAP + LONGER;
          const split = (SAYS[0].x0 + end - BAR_GAP) / 2;
          s.play(
            m.FadeOut(holds[0]),
            m.Transform(parts[0], playBar(SAYS[0].x0, split)),
            m.Transform(parts[1], playBar(split + BAR_GAP, end)),
          );
          const later = [audio[1], ...ticks.slice(SAYS[0].words.length), plug1, last, holds[1]].filter(
            (x): x is m.Mobject => x !== undefined,
          );
          s.play(
            ...later.map((x) => x.animate.shift([LONGER, 0])),
            m.Transform(scene, fileBlock(-6.0, AUDIO_END + LONGER, SCENE_Y, 0.6)),
          );
        },
      ),
      say`The next words start later, and their move goes with them, so each picture stays on its words.`,
      show`a red bracket marks the gap with no audio, with the name wait``25%`((s) => {
        s.play(m.GrowFromEdge(bracket, m.LEFT), m.FadeIn(waitName));
      }),
    ];
  },
});
