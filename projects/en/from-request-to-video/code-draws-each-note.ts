import { m, AulaChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { kit } from "../../../examples/example-kit/index.ts";

const { agent, aulaBox, browser, finding } = kit.request;
const { arrow, label, timelineColumn } = kit.aula;
const { ENGINE, GREY, INK } = kit.aula;

const CHAPTERS = "../../packages/aula-method/reference/chapters.md";
const METHOD = "../../packages/aula-method/METHOD.md";
const RULES = "../../packages/aula-method/RULES.md";
const REVIEW = "../../packages/aula-method/REVIEW.md";

/** The items of every column: a paragraph, a say, a show, a say and a show. */
const KINDS = ["paragraph", "say", "show", "say", "show"] as const;
/** The top of the main column, and its x. */
const COLUMN_X = -3.0;
const COLUMN_TOP = 1.4;
/** The center of the video frame window. */
const FRAME_AT: m.Point = [1.4, 0.45];

/** The center of cell `i` of the grid of small frames. */
const gridAt = (i: number): m.Point => [3.7 + (i % 4) * 0.8, 1.0 - Math.floor(i / 4) * 0.55];

/** The kit's timeline column at x, with its tile parts (bodies, word lines, sockets) and its plugs. */
const columnAt = (x: number): { parts: m.Mobject[]; plugs: m.Mobject[] } => {
  const column = timelineColumn(KINDS, { width: 1.8, top: [x, COLUMN_TOP] });
  const parts = column.tiles.flatMap((t) => [t.body, t.words, t.socket].filter((p): p is m.Mobject => p != null));
  const plugs = column.tiles.flatMap((t) => (t.plug == null ? [] : [t.plug]));
  return { parts, plugs };
};

export default AulaChapter({
  id: "code-draws-each-note",
  heading: say`Code draws each note`,
  metaphor:
    "amber plugs fill the empty sockets of the timeline column, and each plug draws one picture into a video frame beside it.",
  camera: "push-in",
  timeline: () => {
    const main = columnAt(COLUMN_X);
    const [plug0] = main.plugs;
    if (plug0 == null) throw new Error("the first show tile has a plug");
    const plugAt = plug0.getCenter();
    plug0.shift([0.8, 0]).setOpacity(0);
    const win = browser(FRAME_AT, 3.6);
    const toFrame = arrow([plugAt[0] + 0.3, plugAt[1]], [FRAME_AT[0] - 1.9, plugAt[1]], GREY);
    const [sx, sy] = win.screen.getCenter();
    const square = m
      .Square({ sideLength: 0.6 })
      .setStroke(GREY, { width: 3 })
      .setFill(GREY, { opacity: 0.35 })
      .moveTo([sx - 0.9, sy]);
    /** The dashed edge inside the video frame, and the label that drifts past it. */
    const edge = m.DashedVMobject(
      m
        .Rectangle({ width: 2.46, height: 1.08 })
        .setStroke(GREY, { width: 2 })
        .setFill(GREY, { opacity: 0 })
        .moveTo([sx, sy]),
      { numDashes: 48 },
    );
    const labelIn: m.Point = [sx + 0.4, sy + 0.15];
    const labelOut: m.Point = [sx + 0.4, sy + 0.68];
    const frameLabel = label("label", GREY).moveTo(labelIn);
    const dot = finding([plugAt[0] + 0.22, plugAt[1] + 0.2], 0.1);
    /** The first chapter, as one group that shrinks and grows back. */
    const chapter = m.VGroup(...main.parts, plug0, toFrame, win.group, square);
    const home = chapter.getCenter();
    /** Four more columns, each with an agent, in a row to the right of the shrunk first chapter. */
    const SLOTS = [-2.0, 0.1, 2.2, 4.3];
    const others = SLOTS.map((x) => {
      const col = columnAt(COLUMN_X);
      const group = m.VGroup(...col.parts, ...col.plugs);
      group.scale(0.55).moveTo([x, 0.5]);
      const who = agent([x, 1.85], 0.7);
      const plugGoals = col.plugs.map((p) => p.getCenter());
      col.plugs.forEach((p) => p.shift([0, 0.7]).setOpacity(0));
      return { ...col, who, plugGoals };
    });
    const aula = aulaBox([COLUMN_X, 2.3], 1.6, 0.6);
    const sweep = m.Line([COLUMN_X - 1.1, COLUMN_TOP], [COLUMN_X + 1.1, COLUMN_TOP]).setStroke(ENGINE, { width: 5 });
    /** A grid of small frame pictures, four across and three down, right of the video frame. */
    const minis = Array.from({ length: 12 }, (_, i) => {
      const [x, y] = gridAt(i);
      const still = m
        .Rectangle({ width: 0.7, height: 0.4 })
        .setStroke(INK, { width: 1.5 })
        .setFill(INK, { opacity: 0.12 })
        .moveTo([x, y]);
      const box = m
        .Square({ sideLength: 0.14 })
        .setStroke(GREY, { width: 1.5 })
        .setFill(GREY, { opacity: 0.35 })
        .moveTo([x - 0.17, y]);
      return m.VGroup(still, box);
    });
    const reviewer = agent([5.9, 2.2], 0.7);
    /** The note line the second agent holds: two short teal lines, as a say tile draws them. */
    const note = m
      .VGroup(
        ...[0.5, 0.32].map((w, i) =>
          m.Line([5.25, 2.1 - i * 0.13], [5.25 + w, 2.1 - i * 0.13]).setStroke(kit.aula.TEXT, { width: 4 }),
        ),
      )
      .moveTo([5.25 + 0.25, 2.04]);
    const failed = 5;
    const failedDot = finding(gridAt(failed), 0.1);
    const second = columnAt(COLUMN_X).plugs[0];
    if (second == null) throw new Error("the second column has a plug");
    second.shift([0, 0.8]).setOpacity(0);

    return [
      paragraph`the animation is one function for each show, and it draws the picture that its note says.`({
        sources: [METHOD, CHAPTERS],
      }),
      say`The animation is code, with one function for each show.`,
      show`the timeline column sits at the left; an amber plug slides into the socket of its first show tile``40%`(
        (s) => {
          s.play(m.LaggedStart(...main.parts.map((p) => m.FadeIn(p)), { lagRatio: 0.1 }));
          s.add(plug0);
          s.play(plug0.animate.shift([-0.8, 0]).setOpacity(1));
        },
      ),
      say`Each function draws the picture that its note says, and nothing more.`,
      show`a grey arrow runs from the plug to a video frame at the right, where a grey square draws itself``60%`(
        (s) => {
          s.play(m.FadeIn(win.group), m.GrowArrow(toFrame));
          s.play(m.Create(square));
        },
      ),

      paragraph`after the storyboard the chapters are independent, so several agents can animate them in parallel.`({
        sources: [METHOD],
      }),
      say`The chapters are independent now, so several agents can animate them in parallel.`,
      show`the column and the frame shrink to the left; four more columns appear beside it, each with its own white agent figure, and plugs drop into all their sockets at the same time``100%`(
        (s) => {
          s.add(...others.flatMap((o) => o.plugs));
          s.play(chapter.animate.scale(0.4).moveTo([-4.9, 0.65]));
          s.play(
            m.LaggedStart(...others.flatMap((o) => [...o.parts.map((p) => m.FadeIn(p)), m.FadeIn(o.who.group)]), {
              lagRatio: 0.03,
            }),
          );
          s.play(
            ...others.flatMap((o) =>
              o.plugs.map((p, i) => p.animate.moveTo(o.plugGoals[i] ?? p.getCenter()).setOpacity(1)),
            ),
          );
        },
      ),
      say`Each chapter starts as soon as the review passes its text.`,

      paragraph`aula reads each chapter and reports the defects that a program can find, such as an object outside the safe area.`(
        {
          sources: [METHOD, RULES],
        },
      ),
      say`aula reads each chapter and reports what a program can find.`,
      show`the other columns leave, and the first column and its frame grow back; a violet aula box appears above the column, and a violet line sweeps down the column from the top``60%`(
        (s) => {
          s.play(
            ...others.flatMap((o) => [...o.parts, o.who.group, ...o.plugs].map((p) => m.FadeOut(p, { shift: [3, 0] }))),
          );
          s.play(chapter.animate.scale(2.5).moveTo(home));
          s.play(m.FadeIn(aula.group));
          s.add(sweep);
          s.play(sweep.animate.shift([0, -2.4]), { runTime: 2 });
          s.play(m.FadeOut(sweep));
        },
      ),
      say`Here a label sits outside the safe area, too near the edge of the frame.`,
      show`a dashed grey edge appears inside the video frame; a grey label in the frame drifts past it, and a red dot appears on the plug that drew it``40%`(
        (s) => {
          s.play(m.Create(edge));
          s.add(frameLabel);
          s.play(frameLabel.animate.moveTo(labelOut));
          s.add(dot);
          s.play(m.FadeIn(dot));
        },
      ),
      say`The agent moves the label back inside, and the red mark goes away.`,
      show`the label slides back inside the dashed edge, and the red dot leaves the plug``40%`((s) => {
        s.play(frameLabel.animate.moveTo(labelIn), m.FadeOut(dot));
      }),

      paragraph`a second agent compares a still of each move with its note, and sends a failed move back to the code.`({
        sources: [METHOD, REVIEW],
      }),
      say`aula preview draws one still of each move, and sheets of frames every half second.`,
      show`the violet box and the dashed edge leave; a grid of small frame pictures fans out of the video frame to the right``60%`(
        (s) => {
          s.play(m.FadeOut(aula.group), m.FadeOut(edge));
          s.play(
            m.LaggedStart(
              ...minis.map((f, i) => {
                const [x, y] = gridAt(i);
                return m.FadeIn(f, { shift: [x - (FRAME_AT[0] + 1.8), y - sy] });
              }),
              { lagRatio: 0.12 },
            ),
          );
        },
      ),
      say`A second agent compares each still with its note, and sends a failed move back to the code.`,
      show`the second agent figure appears beside the grid, lifts the teal note line from the show tile in the column and holds it against one small frame; a red dot rolls from that frame back to the plug that drew it, the plug lifts out of its socket, and a new plug drops into the emptied socket from above``100%`(
        (s) => {
          note.moveTo([COLUMN_X - 0.3, plugAt[1]]);
          s.play(m.FadeIn(reviewer.group), m.FadeIn(note));
          s.play(reviewer.group.animate.moveTo([4.9, 1.95]), note.animate.moveTo([4.25, 1.85]));
          s.play(note.animate.moveTo(gridAt(failed)));
          s.add(failedDot);
          s.play(m.FadeIn(failedDot), m.FadeOut(note));
          s.play(failedDot.animate.moveTo(dot.getCenter()));
          s.play(plug0.animate.shift([0, 0.8]).setOpacity(0), m.FadeOut(failedDot));
          s.add(second);
          s.play(second.animate.shift([0, -0.8]).setOpacity(1));
        },
      ),
    ];
  },
});
