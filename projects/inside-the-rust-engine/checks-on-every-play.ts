import { defineChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { FAINT, GREY, INK, RED, VALUE, label } from "./parts.ts";

const AUDIT = "crates/aula-engine/src/audit.rs";
const CHAPTER = "crates/aula-engine/src/chapter.rs";
const SCREEN = "crates/aula-engine/src/screen.rs";
const STORYBOARD = "crates/aula-project/src/storyboard.rs";
const CLOCK = "packages/aula-narration/src/predict.ts";
const DIAGNOSTIC = "crates/aula-diagnostic/src/lib.rs";

/** A label on the inspected frame, with its measuring box. */
interface Measured {
  word: m.Mobject;
  box: m.Mobject;
  group: m.Mobject;
}

/** A label of the inspected frame, with its grey measuring box. */
function measured(text: string, center: m.Point): Measured {
  const word = label(text, INK, 30).moveTo(center);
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
  const tag = label("Smith's view", INK, 16).nextTo(dashed, m.DOWN, { buff: 0.3 });
  return { group: m.VGroup(...texts, dashed, tag), dashed, tag };
}

export default defineChapter({
  heading: "Checks on every play",
  metaphor:
    "a frame under inspection: each text on it gets a grey measuring box, and a box that breaks a rule turns red and points a red line at its chapter line; where a text would break a rule, a grey text bar of its size takes its place.",
  rows: () => {
    const frame = m.Rectangle({ width: 7, height: 3.8 }).setStroke(GREY, { width: 3 }).moveTo([0.8, -0.4]);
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

    // Paragraph 2: the brief text and its time bar.
    const minimum = m.Rectangle({ width: 1.5, height: 0.16 }).setStroke(GREY, { width: 2 });
    const shown = m
      .Rectangle({ width: 0.9, height: 0.16 })
      .setStroke(VALUE, { width: 0 })
      .setFill(VALUE, { opacity: 1 });
    const minName = label("1.5 s", GREY, 18);

    // Paragraph 3: the file and line tag.
    const tagWords = label("chapter.ts:36", INK, 18);
    const tag = m
      .VGroup(
        m
          .RoundedRectangle({ width: tagWords.width + 0.3, height: tagWords.height + 0.2, cornerRadius: 0.06 })
          .setStroke(GREY, { width: 1.5 })
          .setFill(FAINT, { opacity: 1 }),
        tagWords,
      )
      .moveTo([-5.0, -1.0]);

    // Paragraph 4: the predicted time line, one unit for each second.
    const lineY = -0.6;
    const x0 = -5.6;
    const durations = [4.3, 0.7, 3.4];
    const starts = [x0, x0 + 4.3, x0 + 5.0];
    const timeLine = m.Line([x0, lineY], [x0 + 9.4, lineY]).setStroke(GREY, { width: 2.5 });
    const seconds = label("seconds", GREY, 18).nextTo(timeLine, m.DOWN, { buff: 0.15 }).alignTo(timeLine, m.RIGHT);
    const sentences = durations.map((d, i) =>
      m
        .RoundedRectangle({ width: d - 0.1, height: 0.22, cornerRadius: 0.06 })
        .setStroke(INK, { width: 0 })
        .setFill(GREY, { opacity: 0.6 })
        .moveTo([(starts[i] ?? 0) + d / 2, lineY + 0.55]),
    );
    const ticks = starts.map((x) => m.Line([x, lineY - 0.12], [x, lineY + 0.85]).setStroke(INK, { width: 4 }));
    const rate = label("predicted durations", GREY, 18).moveTo([-3.4, lineY + 1.3]);
    const gapX = starts[1] ?? 0;
    const tooClose = m
      .Rectangle({ width: 0.7, height: 0.14 })
      .setStroke(RED, { width: 0 })
      .setFill(RED, { opacity: 1 })
      .moveTo([gapX + 0.35, lineY]);
    const least = m.Line([gapX, lineY - 0.45], [gapX + 1.2, lineY - 0.45]).setStroke(GREY, { width: 3 });
    let blame: m.Mobject = m.VGroup();
    const leastName = label("1.2 s", GREY, 18).nextTo(least, m.DOWN, { buff: 0.12 });

    // Paragraph 5: three paragraphs, their stacks, and the check of a framework.
    const paragraphs = [-4.6, -2.6, -0.6].map((x, i) =>
      m.VGroup(
        m
          .Rectangle({ width: 1.6, height: 0.5 })
          .setStroke(GREY, { width: 2.5 })
          .setFill(FAINT, { opacity: 1 })
          .moveTo([x, 1.3]),
        label(`paragraph ${i + 1}`, INK, 16).moveTo([x, 1.3]),
      ),
    );
    const stacks = [-4.6, -2.6, -0.6].map((x, i) => stack(x, 0.9, i === 0));
    const check = m.VGroup(
      m
        .RoundedRectangle({ width: 2.6, height: 2.2, cornerRadius: 0.1 })
        .setStroke(GREY, { width: 3 })
        .setFill(GREY, { opacity: 0.15 })
        .moveTo([4.2, 0.4]),
    );
    const checkName = label("paragraph check", GREY, 18).nextTo(check, m.UP, { buff: 0.12 });

    return [
      paragraph`after every play, the engine measures each visible text on the frame.`({ sources: [AUDIT, CHAPTER] }),
      say`After every play, the engine looks at the frame that the play left.`,
      show`a frame outline appears with three short labels and an arrow on it`((s) => {
        s.play(m.Create(frame), { runTime: 0.7 });
        s.play(...labels.map((l) => m.FadeIn(l.word)), m.GrowArrow(pointer), { runTime: 0.8 });
      }),
      say`It measures each text that you can see, and puts a box around it.`,
      show`a thin grey measuring box appears around each of the three labels`((s) => {
        s.play(m.LaggedStart(...labels.map((l) => m.Create(l.box)), { lagRatio: 0.4 }), { runTime: 1.2 });
      }),

      paragraph`a text that is too small, outside the frame, too near another text, under an arrow, or on screen for less than one and a half seconds is a finding.`(
        {
          sources: [AUDIT],
        },
      ),
      say`A text smaller than size fourteen is a finding.`,
      show`two short grey lines beside the first label mark the height of a size fourteen text; the label and its box shrink to just above the lines and stay grey; then an empty copy of the box shrinks below the lines and turns red`(
        (s) => {
          const h14 = total.word.height * (14 / 30);
          const lx = total.box.left() - 0.45;
          const [, cy] = total.word.getCenter();
          limitLines = m.VGroup(
            m.Line([lx - 0.3, cy + h14 / 2], [lx + 0.3, cy + h14 / 2]).setStroke(INK, { width: 3 }),
            m.Line([lx - 0.3, cy - h14 / 2], [lx + 0.3, cy - h14 / 2]).setStroke(INK, { width: 3 }),
          );
          limitLines.add(label("size 14", GREY, 16).nextTo(limitLines, m.DOWN, { buff: 0.15 }));
          s.play(m.Create(limitLines), { runTime: 0.5 });
          s.play(total.group.animate.scale(16 / 30), { runTime: 0.7 });
          small = total.box.copy();
          s.play(small.animate.moveTo([lx, cy]), { runTime: 0.4 });
          s.play(small.animate.scale(0.55).setStroke(RED, { width: 3.5 }), { runTime: 0.6 });
        },
      ),
      say`So is a text that leaves the frame.`,
      show`the first label grows back to its size with a grey box; a second label slides past the frame edge, and its box turns red`(
        (s) => {
          s.play(m.FadeOut(small), m.FadeOut(limitLines), total.group.animate.scale(30 / 16), { runTime: 0.5 });
          s.play(loan.group.animate.shift([1.9, 0]), { runTime: 0.6 });
          s.play(mark(loan, true), { runTime: 0.3 });
        },
      ),
      say`So are two texts nearer than six hundredths of a unit.`,
      show`the second label slides back into the frame with a grey box; then the first two labels slide together until their boxes almost touch, and both boxes turn red`(
        (s) => {
          s.play(loan.word.animate.shift([-1.9, 0]), loan.box.animate.shift([-1.9, 0]).setStroke(GREY, { width: 2 }), {
            runTime: 0.5,
          });
          const gap = loan.box.left() - total.box.right() - 0.04;
          s.play(total.group.animate.shift([gap / 2, 0]), loan.group.animate.shift([-gap / 2, 0]), { runTime: 0.8 });
          s.play(mark(total, true), mark(loan, true), { runTime: 0.3 });
        },
      ),
      say`So is an arrow that crosses a text.`,
      show`the two labels move apart with grey boxes; the third label turns into a grey text bar of its size inside its box; the arrow swings across the bar, and that box turns red`(
        (s) => {
          s.play(
            total.word.animate.moveTo([-0.9, 0.6]),
            total.box.animate.moveTo([-0.9, 0.6]).setStroke(GREY, { width: 2 }),
            loan.word.animate.moveTo([2.5, 0.6]),
            loan.box.animate.moveTo([2.5, 0.6]).setStroke(GREY, { width: 2 }),
            { runTime: 0.5 },
          );
          s.play(m.FadeOut(cash.word), m.FadeIn(cashBar), { runTime: 0.5 });
          s.play(m.Transform(pointer, across), { runTime: 0.7 });
          s.play(mark(cash, true), { runTime: 0.3 });
        },
      ),
      say`A text that leaves the screen in less than one and a half seconds is too brief to read.`,
      show`the arrow swings back, the third box goes back to grey and its bar turns back into its label; a grey bar marks one and a half seconds; a new short text bar appears and fades out while an amber bar under it fills; the amber bar stops short of the grey mark and turns red`(
        (s) => {
          s.play(mark(cash, false), m.Transform(pointer, m.Arrow(start, [-0.6, -0.9], { buff: 0 }).setColor(INK)), {
            runTime: 0.5,
          });
          s.play(m.FadeOut(cashBar), m.FadeIn(cash.word), { runTime: 0.4 });
          const at: m.Point = [2.1, -1.05];
          minimum.moveTo([at[0] + 0.75, at[1]]);
          shown.moveTo([at[0] + 0.45, at[1]]);
          minName.nextTo(minimum, m.DOWN, { buff: 0.1 });
          const briefBar = textBar(label("fee", INK, 30).moveTo([2.6, -0.45]));
          const brief = {
            group: m.VGroup(
              briefBar,
              m.SurroundingRectangle(briefBar, { color: GREY, buff: 0.1 }).setStroke(GREY, { width: 2 }),
            ),
          };
          s.play(m.Create(minimum), m.FadeIn(minName), { runTime: 0.5 });
          s.play(
            m.Succession(
              m.FadeIn(brief.group, { runTime: 0.15 }),
              m.Wait(0.6),
              m.FadeOut(brief.group, { runTime: 0.15 }),
            ),
            m.GrowFromEdge(shown, m.LEFT, { runTime: 0.9, rateFunc: m.linear }),
          );
          s.play(shown.animate.setFill(RED, { opacity: 1 }), { runTime: 0.4 });
        },
      ),

      paragraph`each finding points at the chapter line of the call that caused it.`({ sources: [AUDIT, DIAGNOSTIC] }),
      say`Each finding carries the file and line of the call that played it, so it points at your chapter.`,
      show`a grey file and line tag appears at the left, and a red line runs from the red bar to the tag`((s) => {
        s.play(m.FadeIn(tag, { shift: m.mul(m.RIGHT, 0.3) }), { runTime: 0.7 });
        blame = m
          .Polyline([
            [shown.left() + 0.1, shown.bottom()],
            [shown.left() + 0.1, -2.65],
            [tag.getCenter()[0], -2.65],
            [tag.getCenter()[0], tag.bottom()],
          ])
          .setStroke(RED, { width: 3 });
        s.play(m.Create(blame), { runTime: 1.0 });
      }),

      paragraph`the timing checks need no audio: the times come from the durations that Kokoro predicts.`({
        sources: [STORYBOARD, CLOCK, CHAPTER],
      }),
      say`The timing checks need no voice. Kokoro predicts how long each sound lasts, and makes no audio. The word times come from these durations.`,
      show`the frame leaves; a grey time line appears with three move ticks on it, spaced by the length of their sentences`(
        (s) => {
          s.play(
            ...[frame, total.group, loan.group, cash.group, pointer, minimum, shown, minName, tag, blame].map((x) =>
              m.FadeOut(x),
            ),
            { runTime: 0.6 },
          );
          s.play(m.Create(timeLine), m.FadeIn(seconds), { runTime: 0.6 });
          s.play(m.FadeIn(rate), { runTime: 0.4 });
          s.play(
            m.LaggedStart(
              ...sentences.map((b, i) =>
                m.AnimationGroup(m.FadeIn(ticks[i] ?? b), m.GrowFromEdge(b, m.LEFT, { runTime: 0.5 })),
              ),
              { lagRatio: 0.7 },
            ),
            { runTime: 2.0 },
          );
        },
      ),
      say`Two moves of one paragraph that start less than one point two seconds apart are a finding.`,
      show`the second and third move ticks are close together, and the short gap between them turns red`((s) => {
        s.play(m.Create(least), m.FadeIn(leastName), { runTime: 0.7 });
        s.play(
          m.GrowFromEdge(tooClose, m.LEFT),
          (ticks[1] ?? least).animate.setStroke(RED, { width: 4 }),
          (ticks[2] ?? least).animate.setStroke(RED, { width: 4 }),
          { runTime: 0.7 },
        );
      }),

      paragraph`the engine records the texts and dashed shapes of each paragraph, and a framework's check gives them a meaning.`(
        {
          sources: [SCREEN],
        },
      ),
      say`The engine also records which texts and dashed shapes were on screen during each paragraph.`,
      show`the time line leaves; under each paragraph of a short row, a small stack of grey text bars collects; the first stack also holds a dashed shape with a short tag under it`(
        (s) => {
          s.play(
            ...[timeLine, seconds, rate, ...sentences, ...ticks, tooClose, least, leastName].map((x) => m.FadeOut(x)),
            { runTime: 0.6 },
          );
          s.play(...paragraphs.map((p) => m.FadeIn(p)), { runTime: 0.6 });
          s.play(
            m.LaggedStart(...stacks.map((k) => m.FadeIn(k.group, { shift: m.mul(m.DOWN, 0.3) })), { lagRatio: 0.4 }),
            { runTime: 1.4 },
          );
        },
      ),
      say`It does not judge them. A framework's paragraph check gives them a meaning.`,
      show`the first stack passes into a grey check box at the right, and the check draws a short line that ties the dashed shape to its tag`(
        (s) => {
          s.play(m.Create(check), m.FadeIn(checkName), { runTime: 0.7 });
          const first = stacks[0];
          if (first === undefined) return;
          const [cx, cy] = check.getCenter();
          s.play(first.group.animate.shift([0, -2.3]), { runTime: 0.4 });
          s.play(first.group.animate.moveTo([cx, first.group.getCenter()[1]]), { runTime: 0.6 });
          s.play(first.group.animate.moveTo([cx, cy]), { runTime: 0.4 });
          const { dashed, tag: view } = first;
          if (dashed === undefined || view === undefined) return;
          const tie = m
            .Line([dashed.getCenter()[0], dashed.bottom() - 0.04], [view.getCenter()[0], view.top() + 0.04])
            .setStroke(INK, { width: 3 });
          s.play(m.Create(tie), { runTime: 0.5 });
        },
      ),
    ];
  },
});
