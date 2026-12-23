import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "../../../examples/example-kit/index.ts";

import { RED, VALUE } from "./parts.ts";

const { AUDIO, FAINT, GREY, INK, label } = kit.aula;

const AUDIT = "../../packages/aula-method/src/rules/layout.ts";
const CHAPTER = "../../crates/aula-stage/src/chapter.rs";
const SCREEN = "../../crates/aula-stage/src/facts.rs";
const ENGINE_TS = "../../packages/aula/src/engine.ts";
const DIAGNOSTIC = "../../crates/aula-diagnostic/src/lib.rs";

/** A label on the inspected frame, with its measuring box. */
interface Measured {
  word: m.Mobject;
  box: m.Mobject;
  group: m.Mobject;
}

/** The size of the labels on the inspected frame: above the limit of 28, so that a label can shrink and stay legal. */
const SIZE = 40;
/** The size the first label shrinks to: just above the limit. */
const SHRUNK = 30;
/** The smallest legal text size (packages/aula-method/src/rules/layout.ts). */
const LIMIT = 28;

/** A label of the inspected frame, with its grey measuring box. */
function measured(text: string, center: m.Point): Measured {
  const word = label(text, INK, SIZE).moveTo(center);
  const box = m.SurroundingRectangle(word, { color: GREY, buff: 0.1 }).setStroke(GREY, { width: 2 });
  return { word, box, group: m.VGroup(word, box) };
}

/** The box turns red (true) or grey (false). */
const mark = (l: Measured, red: boolean): m.Animation =>
  l.box.animate.setStroke(red ? RED : GREY, { width: red ? 3.5 : 2 });

/** A text bar: a grey bar of the size of `word`, at its place. */
const textBar = (word: m.Mobject): m.Mobject =>
  m
    .Rectangle({ width: word.width, height: word.height * 0.7 })
    .setStroke(GREY, { width: 0 })
    .setFill(GREY, { opacity: 0.8 })
    .moveTo(word.getCenter());

/** An open rectangular outline (four lines). A closed rectangle would count as a painted
 * region and warn when a label slides past its edge in the off-frame demo. */
function frameOutline(width: number, height: number, center: m.Point): m.Mobject {
  const [cx, cy] = center;
  const w = width / 2;
  const h = height / 2;
  const stroke = { width: 3 };
  return m.VGroup(
    m.Line([cx - w, cy + h], [cx + w, cy + h]).setStroke(GREY, stroke),
    m.Line([cx + w, cy + h], [cx + w, cy - h]).setStroke(GREY, stroke),
    m.Line([cx + w, cy - h], [cx - w, cy - h]).setStroke(GREY, stroke),
    m.Line([cx - w, cy - h], [cx - w, cy + h]).setStroke(GREY, stroke),
  );
}

/** A stack under a paragraph: two text bars and, with `view`, a dashed shape with its tag. */
function stack(x: number, top: number, view: boolean): { group: m.Mobject; dashed?: m.Mobject; tag?: m.Mobject } {
  const texts = [0, 1].map((i) =>
    m
      .Rectangle({ width: 1.2, height: 0.3 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 0.8 })
      .moveTo([x, top - 0.3 - i * 0.45]),
  );
  if (!view) return { group: m.VGroup(...texts) };
  const dashed = m.DashedVMobject(
    m
      .Rectangle({ width: 1.2, height: 0.45 })
      .setStroke(INK, { width: 2.5 })
      .moveTo([x, top - 1.3]),
    { numDashes: 16 },
  );
  const tag = label("Smith's view", INK).nextTo(dashed, m.DOWN, { buff: 0.3 });
  return { group: m.VGroup(...texts, dashed, tag), dashed, tag };
}

export default AulaChapter({
  id: "checks-on-every-play",
  heading: say`Checks on every play`,
  metaphor:
    "a frame under inspection: each text on it gets a grey measuring box, and a box that breaks a rule turns red and points a red line at its chapter line; where a text would break a rule, a grey text bar of its size takes its place.",
  camera: "push-in",
  timeline: () => {
    const frame = frameOutline(7, 3.8, [0.8, -0.4]);
    const total = measured("total", [-0.9, 0.6]);
    const loan = measured("loan", [2.5, 0.6]);
    const cash = measured("cash", [0.8, -1.3]);
    const labels = [total, loan, cash];
    const cashBar = textBar(cash.word);
    let limitLines: m.Mobject = m.VGroup();
    let small: m.Mobject = m.VGroup();
    const start: m.Point = [-2.0, -1.9];
    const pointer = m.Arrow(start, [-0.6, -0.9], { buff: 0 }).setColor(INK);
    const across = m.Arrow([-0.2, -1.6], [1.5, -1.0], { buff: 0 }).setColor(INK);

    // Paragraph 2: the brief text and the bar of its move.
    const minimum = m.Rectangle({ width: 1.5, height: 0.16 }).setStroke(GREY, { width: 2 });
    const shown = m
      .Rectangle({ width: 1.5, height: 0.16 })
      .setStroke(VALUE, { width: 0 })
      .setFill(VALUE, { opacity: 1 });
    const minName = label("one move", GREY);

    // Paragraph 3: the file and line tag.
    const tagWords = label("chapter.ts:36", INK);
    const tag = m
      .VGroup(
        m
          .RoundedRectangle({ width: tagWords.width + 0.3, height: tagWords.height + 0.2, cornerRadius: 0.06 })
          .setStroke(GREY, { width: 1.5 })
          .setFill(FAINT, { opacity: 1 }),
        tagWords,
      )
      .moveTo([-5.0, -1.0]);

    // Paragraph 4: the moves in order with no clock, then on the time line of their says.
    const lineY = -0.6;
    const x0 = -5.6;
    /** The length of each say, one unit for each second (schematic). */
    const durations = [4.3, 1.7, 3.4];
    const starts = [x0, x0 + 4.3, x0 + 6.0];
    /** With no clock, the moves stand at equal steps. */
    const ORDER_STEP = 1.2;
    const timeLine = m.Line([x0, lineY], [x0 + 11.2, lineY]).setStroke(GREY, { width: 2.5 });
    const order = label("order", GREY).nextTo(timeLine, m.DOWN, { buff: 0.5 }).alignTo(timeLine, m.RIGHT);
    const seconds = label("seconds", GREY).nextTo(timeLine, m.DOWN, { buff: 0.5 }).alignTo(timeLine, m.RIGHT);
    const says = durations.map((d, i) =>
      m
        .RoundedRectangle({ width: d - 0.1, height: 0.22, cornerRadius: 0.06 })
        .setStroke(AUDIO, { width: 2 })
        .setFill(AUDIO, { opacity: 0.35 })
        .moveTo([(starts[i] ?? 0) + d / 2, lineY + 0.55]),
    );
    const ticks = starts.map((_, i) =>
      m.Line([x0 + i * ORDER_STEP, lineY - 0.12], [x0 + i * ORDER_STEP, lineY + 0.85]).setStroke(INK, { width: 4 }),
    );
    /** Each move takes a quarter of its say: an amber bar from its tick, a quarter of the way to
     * the next say. */
    const moveBar = (from: number, to: number): m.Mobject =>
      m
        .Rectangle({ width: to - from - 0.1, height: 0.16 })
        .setStroke(VALUE, { width: 0 })
        .setFill(VALUE, { opacity: 0.85 })
        .moveTo([(from + to - 0.1) / 2, lineY - 0.3]);
    const moveBars = durations.map((d, i) => moveBar(starts[i] ?? 0, (starts[i] ?? 0) + 0.1 + d / 4));
    /** The middle move sets its own length: longer than its say, so the narration waits. */
    const LONGER = 1.4;
    let blame: m.Mobject = m.VGroup();

    // Paragraph 5: three paragraphs, their stacks, and the check of a framework.
    const paragraphs = [-5.2, -2.4, 0.4].map((x, i) =>
      m.VGroup(
        m
          .Rectangle({ width: 2.5, height: 0.6 })
          .setStroke(GREY, { width: 2.5 })
          .setFill(FAINT, { opacity: 1 })
          .moveTo([x, 1.3]),
        label(`paragraph ${i + 1}`, INK).moveTo([x, 1.3]),
      ),
    );
    const stacks = [-5.2, -2.4, 0.4].map((x, i) => stack(x, 0.9, i === 0));
    const check = m.VGroup(
      m
        .RoundedRectangle({ width: 3.0, height: 2.6, cornerRadius: 0.1 })
        .setStroke(GREY, { width: 3 })
        .setFill(GREY, { opacity: 0.15 })
        .moveTo([4.4, 0.2]),
    );
    const checkName = label("paragraph check", GREY).nextTo(check, m.UP, { buff: 0.12 });

    return [
      paragraph`after every play, the engine measures each visible text on the frame.`({ sources: [AUDIT, CHAPTER] }),
      say`After every play, the engine inspects the frame.`,
      show`a frame outline appears with three short labels and an arrow on it``25%`((s) => {
        s.play(m.Create(frame));
        s.play(...labels.map((l) => m.FadeIn(l.word)), m.GrowArrow(pointer));
      }),
      say`It measures each visible text and puts a box around it.`,
      show`a thin grey measuring box appears around each of the three labels``50%`((s) => {
        s.play(m.LaggedStart(...labels.map((l) => m.Create(l.box)), { lagRatio: 0.4 }));
      }),

      paragraph`a text that is too small, outside the frame or too near another text is a finding.`({
        sources: [AUDIT],
      }),
      say`A text below size twenty-eight is a finding.`,
      show`two short grey lines beside the first label mark the height of a size twenty-eight text; the label and its box shrink to just above the lines and stay grey; then an empty copy of the box shrinks below the lines and turns red``25%`(
        (s) => {
          const hMin = total.word.height * (LIMIT / SIZE);
          const lx = (frame.left() + total.box.left()) / 2;
          const [, cy] = total.word.getCenter();
          limitLines = m.VGroup(
            m.Line([lx - 0.3, cy + hMin / 2], [lx + 0.3, cy + hMin / 2]).setStroke(INK, { width: 3 }),
            m.Line([lx - 0.3, cy - hMin / 2], [lx + 0.3, cy - hMin / 2]).setStroke(INK, { width: 3 }),
          );
          limitLines.add(label(`${LIMIT}`, GREY).nextTo(limitLines, m.DOWN, { buff: 0.15 }));
          s.play(m.Create(limitLines));
          s.play(total.group.animate.scale(SHRUNK / SIZE));
          small = total.box.copy();
          s.play(small.animate.moveTo([lx, cy]));
          s.play(small.animate.scale(0.55).setStroke(RED, { width: 3.5 }));
        },
      ),
      say`So is a text that leaves the frame.`,
      show`the first label grows back to its size with a grey box; a second label slides past the frame edge, and its box turns red``25%`(
        (s) => {
          s.play(m.FadeOut(small), m.FadeOut(limitLines), total.group.animate.scale(SIZE / SHRUNK));
          s.play(loan.group.animate.shift([1.9, 0]));
          s.play(mark(loan, true));
        },
      ),
      say`So are two texts nearer than six hundredths of a unit.`,
      show`the second label slides back into the frame with a grey box; then the first two labels slide together until their boxes almost touch, and both boxes turn red``25%`(
        (s) => {
          s.play(loan.word.animate.shift([-1.9, 0]), loan.box.animate.shift([-1.9, 0]).setStroke(GREY, { width: 2 }));
          const gap = loan.box.left() - total.box.right() - 0.04;
          s.play(total.group.animate.shift([gap / 2, 0]), loan.group.animate.shift([-gap / 2, 0]));
          s.play(mark(total, true), mark(loan, true));
        },
      ),

      paragraph`an arrow that crosses a text, or a text that leaves in the move that shows it, is a finding.`({
        sources: [AUDIT],
      }),
      say`Another finding is an arrow that crosses a text.`,
      show`the two labels move apart with grey boxes; the third label turns into a grey text bar of its size inside its box; the arrow swings across the bar, and that box turns red``25%`(
        (s) => {
          s.play(
            total.word.animate.moveTo([-0.9, 0.6]),
            total.box.animate.moveTo([-0.9, 0.6]).setStroke(GREY, { width: 2 }),
            loan.word.animate.moveTo([2.5, 0.6]),
            loan.box.animate.moveTo([2.5, 0.6]).setStroke(GREY, { width: 2 }),
          );
          s.play(m.FadeOut(cash.word), m.FadeIn(cashBar));
          s.play(m.Transform(pointer, across));
          s.play(mark(cash, true));
        },
      ),
      say`A text that one move shows and removes is too brief to read.`,
      show`the arrow swings back, the third box goes back to grey and its bar turns back into its label; a grey outline marks one move; a new short text bar appears and fades out while an amber bar fills the outline; the bar turns red``25%`(
        (s) => {
          s.play(mark(cash, false), m.Transform(pointer, m.Arrow(start, [-0.6, -0.9], { buff: 0 }).setColor(INK)));
          s.play(m.FadeOut(cashBar), m.FadeIn(cash.word));
          const at: m.Point = [2.1, -1.05];
          minimum.moveTo([at[0] + 0.75, at[1]]);
          shown.moveTo([at[0] + 0.45, at[1]]);
          minName.nextTo(minimum, m.DOWN, { buff: 0.1 });
          const briefBar = textBar(label("fee", INK, SIZE).moveTo([2.6, -0.45]));
          const brief = {
            group: m.VGroup(
              briefBar,
              m.SurroundingRectangle(briefBar, { color: GREY, buff: 0.1 }).setStroke(GREY, { width: 2 }),
            ),
          };
          s.play(m.Create(minimum), m.FadeIn(minName));
          s.play(
            m.Succession(
              m.FadeIn(brief.group, { runTime: 0.15 }),
              m.Wait(0.6),
              m.FadeOut(brief.group, { runTime: 0.15 }),
            ),
            m.GrowFromEdge(shown, m.LEFT, { runTime: 0.9, rateFunc: m.linear }),
          );
          s.play(shown.animate.setFill(RED, { opacity: 1 }));
        },
      ),

      paragraph`each finding points at the chapter line of the call that caused it.`({ sources: [AUDIT, DIAGNOSTIC] }),
      say`Each finding carries the file and line of the call that played it, so it points at your chapter.`,
      show`a grey file and line tag appears at the left, and a red line runs from the red bar to the tag``40%`((s) => {
        s.play(m.FadeIn(tag, { shift: m.mul(m.RIGHT, 0.3) }));
        blame = m
          .VMobject()
          .setPointsAsCorners([
            [shown.left() + 0.1, shown.bottom()],
            [shown.left() + 0.1, -2.65],
            [tag.getCenter()[0], -2.65],
            [tag.getCenter()[0], tag.bottom()],
          ])
          .setStroke(RED, { width: 3 });
        s.play(m.Create(blame));
      }),

      paragraph`the checks need no clock, because the moves run in order and each animation jumps to its end.`({
        sources: [CHAPTER, ENGINE_TS],
      }),
      say`These checks need no voice and no clock. The engine runs the moves in order, and each animation jumps to its end.`,
      show`the frame leaves; a grey line appears with three move ticks on it at equal steps, in order``25%`((s) => {
        s.play(
          ...[frame, total.group, loan.group, cash.group, pointer, minimum, shown, minName, tag, blame].map((x) =>
            m.FadeOut(x),
          ),
        );
        s.play(m.Create(timeLine), m.FadeIn(order));
        s.play(m.LaggedStart(...ticks.map((t) => m.FadeIn(t, { shift: m.mul(m.DOWN, 0.2) })), { lagRatio: 0.4 }));
      }),

      paragraph`on the word times, each move starts on the first word of its say and takes the share of its say that its timing gives.`(
        { sources: [CHAPTER, ENGINE_TS] },
      ),
      say`On the word times, each move starts on the first word of its say and takes its stated share. Here each takes a quarter.`,
      show`three green say bars of different lengths appear above the line; the ticks slide to the starts of their says, the line is now in seconds, and a short amber bar grows from each tick, a quarter of its say``25%`(
        (s) => {
          s.play(...says.map((b) => m.FadeIn(b)), m.FadeOut(order), m.FadeIn(seconds));
          s.play(...ticks.map((t, i) => t.animate.moveTo([starts[i] ?? 0, t.getCenter()[1]])));
          s.play(m.LaggedStart(...moveBars.map((b) => m.GrowFromEdge(b, m.LEFT)), { lagRatio: 0.5 }));
        },
      ),

      paragraph`a move can set its own length in seconds, and a move longer than its say makes the narration wait.`({
        sources: [CHAPTER, ENGINE_TS],
      }),
      say`A move can also set its own length in seconds. A move longer than its say makes the narration wait, so the next say starts later.`,
      show`the middle amber bar grows past the end of its say; the third say, its tick and its bar slide right to the end of the longer bar``25%`(
        (s) => {
          const from = starts[1] ?? 0;
          const middle = moveBars[1];
          if (middle !== undefined) s.play(m.Transform(middle, moveBar(from, from + (durations[1] ?? 0) + LONGER)));
          const later = [says[2], ticks[2], moveBars[2]].filter((x): x is m.Mobject => x !== undefined);
          s.play(...later.map((x) => x.animate.shift([LONGER, 0])));
        },
      ),

      paragraph`the engine records the texts and dashed shapes of each paragraph, and a framework's check gives them a meaning.`(
        {
          sources: [SCREEN],
        },
      ),
      say`The engine also records the texts and dashed shapes on screen in each paragraph.`,
      show`the time line leaves; under each paragraph of a short row, a small stack of grey text bars collects; the first stack also holds a dashed shape with a short tag under it``25%`(
        (s) => {
          s.play(...[timeLine, seconds, ...says, ...ticks, ...moveBars].map((x) => m.FadeOut(x)));
          s.play(...paragraphs.map((p) => m.FadeIn(p)));
          s.play(
            m.LaggedStart(...stacks.map((k) => m.FadeIn(k.group, { shift: m.mul(m.DOWN, 0.3) })), { lagRatio: 0.4 }),
          );
        },
      ),
      say`It does not judge them. A framework's paragraph check gives them a meaning.`,
      show`the first stack passes into a grey check box at the right, and the check draws a short line that ties the dashed shape to its tag``25%`(
        (s) => {
          s.play(m.Create(check), m.FadeIn(checkName));
          const first = stacks[0];
          if (first === undefined) return;
          const [cx, cy] = check.getCenter();
          s.play(first.group.animate.shift([0, -0.55]));
          s.play(first.group.animate.moveTo([cx, first.group.getCenter()[1]]));
          s.play(first.group.animate.moveTo([cx, cy]));
          const { dashed, tag: view } = first;
          if (dashed === undefined || view === undefined) return;
          const tie = m
            .Line([dashed.getCenter()[0], dashed.bottom() - 0.04], [view.getCenter()[0], view.top() + 0.04])
            .setStroke(INK, { width: 3 });
          s.play(m.Create(tie));
        },
      ),
    ];
  },
});
