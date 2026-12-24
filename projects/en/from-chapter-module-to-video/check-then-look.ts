import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { AUDIO, CODE, ENGINE, ERROR, GREY, HOST, INK, TEXT, box, label, segment, tick, timeLine } = kit.aula;
const { agent, finding } = kit.request;

const CHECK = "../../packages/aula-video/src/check.ts";
const RULES = "../../packages/aula-method/src/rules/clock.ts";
const CLI = "../../packages/aula-method/reference/cli.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";
const RENDER = "../../crates/aula-render/src/lib.rs";
const DRAW = "../../crates/aula-build/src/draw.rs";
const STILLS = "../../crates/aula-engine/src/plan/stills.rs";
const PREVIEW = "../../crates/aula-engine/src/plan/preview.rs";

/** The height of the time line of the second pass. */
const LINE_Y = -1.1;
/** The three says of the second pass: the start and the end of their speech, and the end of their moves.
 * The second move is longer than its say. */
const SAYS = [
  { x0: -5.6, x1: -2.4, end: -4.6, words: [-5.6, -4.8, -3.9, -3.1] },
  { x0: -2.2, x1: -0.7, end: 0.8, words: [-2.2, -1.5] },
  { x0: 0.95, x1: 4.6, end: 1.9, words: [0.95, 1.8, 2.7, 3.6] },
] as const;

/** The picture at the end of move `i` (from 0): an outline with one square for each move so far; on
 * the last one, two text bars that overlap. `bars` are these two. */
function endState(i: number, center: m.Point): { group: m.Mobject; bars: m.Mobject } {
  const [x, y] = center;
  const outline = m.Rectangle({ width: 3.4, height: 2.0 }).setStroke(GREY, { width: 2.5 }).moveTo(center);
  const squares = Array.from({ length: i + 1 }, (_, k) =>
    m
      .Square({ sideLength: 0.6 })
      .setStroke(TEXT, { width: 2.5 })
      .setFill(TEXT, { opacity: 0.3 })
      .moveTo([x - 1.0 + k, y + 0.35]),
  );
  const bars = m.VGroup(
    ...(i < 2
      ? []
      : [0, 1].map((k) =>
          m
            .Rectangle({ width: 1.2, height: 0.22 })
            .setStroke(GREY, { width: 0 })
            .setFill(GREY, { opacity: 0.8 })
            .moveTo([x - 0.3 + 0.7 * k, y - 0.5 - 0.1 * k]),
        )),
  );
  return { group: m.VGroup(outline, ...squares, bars), bars };
}

/** An amber bar of a move from `x0` to `x1`, at height `y`. */
const moveBar = (x0: number, x1: number, y: number): m.Mobject =>
  m
    .Rectangle({ width: x1 - x0, height: 0.14 })
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .moveTo([(x0 + x1) / 2, y]);

/** One frame: a small white square, filled when the renderer draws it. */
const frame = (x: number, y: number, side = 0.5): m.Mobject =>
  m.Square({ sideLength: side }).setStroke(INK, { width: 1.5 }).setFill(INK, { opacity: 0 }).moveTo([x, y]);

export default AulaChapter({
  id: "check-then-look",
  heading: say`Check, then look`,
  metaphor:
    "the pictures of a chapter in a row: the rules pass over them first with no clock and then on a predicted one, and only then does the renderer draw them for a person or an agent to look at.",
  camera: "drift",
  timeline: () => {
    // Paragraph 1: the end state of each move, and the outline of the rules that passes over them.
    const at = [-4.4, 0, 4.4];
    const states = at.map((x, i) => endState(i, [x, 0.6]));
    const steps = [0, 1].map((i) => kit.aula.arrow([(at[i] ?? 0) + 1.75, 0.6], [(at[i + 1] ?? 0) - 1.75, 0.6]));
    const lens = m.Rectangle({ width: 3.7, height: 2.3 }).setStroke(INK, { width: 4 }).moveTo([-4.4, 0.6]);
    const rules = label("rules").nextTo(lens, m.DOWN, { buff: 0.2 });

    // Paragraph 2: the predicted time line. Its speech has no sound: the green bars are outlines.
    const line = timeLine(-6.0, 6.0, LINE_Y);
    const speech = SAYS.map((w) => segment(w.x0, w.x1, LINE_Y).setFill(AUDIO, { opacity: 0 }));
    const ticks = SAYS.flatMap((w) => w.words.map((x) => tick(x, LINE_Y)));
    const moves = SAYS.map((w) => moveBar(w.x0, w.end, LINE_Y - 0.18));
    const clock = label("predicted", AUDIO).moveTo([5.2, LINE_Y + 0.75]);
    const gap = m.Line([-0.65, LINE_Y + 0.4], [0.9, LINE_Y + 0.4]);
    const bracket = m.Brace(gap, m.UP).setColor(ERROR);
    const wait = label("wait", ERROR).nextTo(bracket, m.UP, { buff: 0.06 });

    // Paragraph 3: the aula program, with the engine and the renderer in it.
    const program = box("aula program", HOST, { width: 10, height: 3.2, fill: 0.08 });
    program.group.shift(m.sub([0, 0.2], program.frame.getCenter()));
    const engine = box("engine", ENGINE, { width: 2.8, height: 1.6, fill: 0.16 });
    engine.group.shift(m.sub([-2.8, 0], engine.frame.getCenter()));
    const renderer = box("renderer", GREY, { width: 2.8, height: 1.6, fill: 0.16 });
    renderer.group.shift(m.sub([2.8, 0], renderer.frame.getCenter()));
    const sceneFrame = m
      .RoundedRectangle({ width: 1.4, height: 0.6, cornerRadius: 0.06 })
      .setStroke(GREY, { width: 2.5 })
      .setFill(GREY, { opacity: 0.35 });
    const scene = m.VGroup(sceneFrame, label("scene")).moveTo([-2.8, 0]);

    const cores = [0, 1, 2, 3].map((i) => frame(2.8 + (i - 1.5) * 0.5, -0.45, 0.34));

    // Paragraph 4: the frames of one chapter, and the ones that a review needs.
    const ROW_Y = 0.4;
    const frames = Array.from({ length: 19 }, (_, i) => frame(-5.85 + i * 0.65, ROW_Y));
    const x = (i: number): number => frames[i]?.getCenter()[0] ?? 0;
    const HALF = new Set([0, 6, 12, 18]);
    const ENDS = new Set([4, 9, 15]);
    const plays = [
      [1, 4],
      [7, 9],
      [13, 15],
    ].map(([a = 0, b = 0]) => moveBar(x(a) - 0.25, x(b) + 0.25, ROW_Y - 0.55));
    const kept = frames.filter((_, i) => HALF.has(i) || ENDS.has(i));
    const dropped = frames.filter((_, i) => !HALF.has(i) && !ENDS.has(i));
    const halfTicks = [...HALF].map((i) =>
      m.Line([x(i), ROW_Y + 0.4], [x(i), ROW_Y + 0.7]).setStroke(INK, { width: 3 }),
    );
    const halfName = label("0.5 s").moveTo([(x(0) + x(6)) / 2, ROW_Y + 0.6]);

    // Paragraph 5: the two contact sheets, and the agent that opens them.
    const sheetAt = (cx: number, cols: number, rows: number): m.Mobject =>
      m.VGroup(
        m
          .Rectangle({ width: 3.2, height: 2.5 })
          .setStroke(GREY, { width: 2.5 })
          .setFill(INK, { opacity: 0.06 })
          .moveTo([cx, 0.5]),
        ...Array.from({ length: cols * rows }, (_, i) =>
          frame(
            cx - ((cols - 1) * 0.65) / 2 + (i % cols) * 0.65,
            0.5 + ((rows - 1) * 0.58) / 2 - Math.floor(i / cols) * 0.58,
            0.42,
          ).setFill(INK, { opacity: 0.35 }),
        ),
      );
    const sheets = [sheetAt(-4.4, 3, 3), sheetAt(4.4, 4, 4)] as const;
    const sheetNames = [
      label("stills").nextTo(sheets[0], m.DOWN, { buff: 0.15 }),
      label("motion").nextTo(sheets[1], m.DOWN, { buff: 0.15 }),
    ];
    const reader = agent([0, 0.5], 1.4);
    const looks = [-1, 1].map((side) => m.Line([side * 0.8, 0.5], [side * 2.7, 0.5]).setStroke(GREY, { width: 2 }));
    const defect = finding([4.4 + 0.975, 0.5 - 0.29], 0.2);

    // Paragraph 6: every frame, the sound under them, and the file.
    const all = Array.from({ length: 19 }, (_, i) => frame(-5.85 + i * 0.65, 0.9).setFill(INK, { opacity: 0.35 }));
    const sound = segment(-6.1, 6.1, 0.0, 0.35);
    const fileFrame = m
      .RoundedRectangle({ width: 2.6, height: 1.6, cornerRadius: 0.1 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.25 })
      .moveTo([0, 0.4]);
    const fileName = label("MP4").moveTo([0, 0.4]);

    return [
      paragraph`check first runs the moves in order with no clock, and the rules look at the end of each animation.`({
        sources: [CHECK, CLI],
      }),
      say`aula check runs a chapter two times, and draws no picture.`,
      show`three small pictures of a chapter appear in a row, joined by arrows: the end of each move``40%`((s) => {
        s.play(...states.map((p) => m.FadeIn(p.group)));
        s.play(...steps.map((a) => m.GrowArrow(a)));
      }),
      say`The first time, the moves run in order with no clock. Each animation jumps to its end, and the rules read the result.`,
      show`a white outline with the name rules passes over the three pictures, one after the other; on the third, two grey text bars overlap, and the outline and the bars turn red``70%`(
        (s) => {
          s.play(m.Create(lens), m.FadeIn(rules));
          s.play(m.VGroup(lens, rules).animate.shift([4.4, 0]));
          s.play(m.VGroup(lens, rules).animate.shift([4.4, 0]));
          s.play(
            lens.animate.setStroke(ERROR, { width: 4 }),
            states[2]?.bars.animate.setFill(ERROR, { opacity: 0.8 }) ?? m.Wait(1),
          );
        },
      ),

      paragraph`then check times the moves on a predicted clock, with no sound, and warns when the narration waits.`({
        sources: [CHECK, CLI, RULES],
      }),
      say`The second time, a small model predicts the length of each word, with no sound. So check can time the moves.`,
      show`the outline and the red bars leave; the three pictures shrink above a time line, each at the start of its speech; the speech bars are empty green outlines with word ticks, and an amber bar under the line shows the length of each move``60%`(
        (s) => {
          const bars = states[2]?.bars ?? m.VGroup();
          s.play(...[lens, rules, ...steps, bars].map((o) => m.FadeOut(o)));
          states[2]?.group.remove(bars);
          s.play(
            m.Create(line),
            ...states.map((p, i) => p.group.animate.scale(0.4).moveTo([(SAYS[i]?.x0 ?? 0) + 0.7, 0.5])),
          );
          s.play(...speech.map((o) => m.FadeIn(o)), ...ticks.map((t) => m.FadeIn(t)), m.FadeIn(clock));
          s.play(...moves.map((b) => m.GrowFromEdge(b, m.LEFT)));
        },
      ),
      say`It warns when the narration waits for one second or more.`,
      show`a red bracket with the name wait marks the gap after the second speech, where its amber bar is longer than the speech``40%`(
        (s) => {
          s.play(m.GrowFromEdge(bracket, m.LEFT), m.FadeIn(wait));
        },
      ),

      paragraph`preview draws the pictures with the renderer, native Rust code in the aula program.`({
        sources: [RENDER, DRAW, CLI],
      }),
      say`aula preview draws the pictures. The engine gives the scene of the chapter to the renderer.`,
      show`the time line leaves; a blue box, the aula program, appears with a violet engine box and a grey renderer box in it, and a block with the name scene slides from the engine to the renderer``50%`(
        (s) => {
          s.play(
            ...[line, clock, bracket, wait, ...speech, ...ticks, ...moves, ...states.map((p) => p.group)].map((o) =>
              m.FadeOut(o),
            ),
          );
          s.play(m.FadeIn(program.group), m.FadeIn(engine.group), m.FadeIn(renderer.group));
          s.play(m.FadeIn(scene));
          s.play(scene.animate.moveTo([2.8, 0]));
        },
      ),
      say`The renderer is native Rust code in the aula program, and it uses all the cores of the computer.`,
      show`the scene block moves up in the renderer box; four small grey squares, the cores, appear under it and fill white together``40%`(
        (s) => {
          s.play(scene.animate.shift([0, 0.3]), ...cores.map((c) => m.FadeIn(c)));
          s.play(...cores.map((c) => c.animate.setFill(INK, { opacity: 0.7 })));
        },
      ),

      paragraph`preview draws only the frames that a review needs: one at the end of each move, and one each half second.`(
        {
          sources: [STILLS, PREVIEW, CLI],
        },
      ),
      say`It draws only the pictures that a review needs: one at the end of each move, and one each half second.`,
      show`the boxes leave; a row of empty frame outlines appears, with an amber bar under the frames of each move and white marks each half second; the last frame of each move and the frame at each mark fill white, and the others fade``60%`(
        (s) => {
          s.play(...[program.group, engine.group, renderer.group, scene, ...cores].map((o) => m.FadeOut(o)));
          s.play(m.LaggedStart(...frames.map((f) => m.FadeIn(f)), { lagRatio: 0.1 }));
          s.play(
            ...plays.map((b) => m.GrowFromEdge(b, m.LEFT)),
            ...halfTicks.map((t) => m.Create(t)),
            m.FadeIn(halfName),
          );
          s.play(
            ...kept.map((f) => f.animate.setFill(INK, { opacity: 0.7 })),
            ...dropped.map((f) => f.animate.setStroke(GREY, { width: 1.5, opacity: 0.35 })),
          );
        },
      ),

      paragraph`the pictures are tiled into contact sheets, and the agent opens them to find what no rule can see.`({
        sources: [DRAW, CLI, REVIEW],
      }),
      say`The renderer tiles them into contact sheets, one kind for the stills and one for the motion.`,
      show`the kept frames gather into two grid sheets, stills and motion``50%`((s) => {
        s.play(...[...dropped, ...plays, ...halfTicks, halfName].map((o) => m.FadeOut(o)));
        s.play(m.FadeTransform(m.VGroup(...kept), m.VGroup(...sheets)));
        s.play(...sheetNames.map((n) => m.FadeIn(n)));
      }),
      say`The agent opens these sheets as pictures, and looks for the defects that no rule can find.`,
      show`a white agent figure appears between the sheets, a thin line runs from it to each sheet, and a red mark appears on one frame``50%`(
        (s) => {
          s.play(m.FadeIn(reader.group));
          s.play(...looks.map((l) => m.Create(l)));
          s.play(m.FadeIn(defect, { scale: 0.5 }));
        },
      ),

      paragraph`export draws every frame with the same renderer, and writes the frames and the sound into one MP4 file.`(
        {
          sources: [DRAW, CLI, "../../packages/aula-method/METHOD.md"],
        },
      ),
      say`aula export uses the same renderer, but it draws every frame, sixty each second.`,
      show`the sheets and the agent leave; a full row of white frames appears, one after the other``50%`((s) => {
        s.play(...[...sheets, ...sheetNames, reader.group, ...looks, defect].map((o) => m.FadeOut(o)));
        s.play(m.LaggedStart(...all.map((f) => m.FadeIn(f)), { lagRatio: 0.15 }));
      }),
      say`It writes these frames and the sound into one MP4 file.`,
      show`a green sound bar grows under the frames, then the frames and the bar shrink into one grey file block with the name MP4``60%`(
        (s) => {
          s.play(m.GrowFromEdge(sound, m.LEFT));
          s.play(m.FadeTransform(m.VGroup(...all, sound), fileFrame));
          s.play(m.FadeIn(fileName));
        },
      ),
    ];
  },
});
