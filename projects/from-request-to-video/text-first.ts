import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { CODE, ERROR, GREY, INK, engineBox, label, rowColumn, tag, timeLine } = kit.aula;

/** Lines 7 to 15 of examples/first-video-draft/double-the-side.ts: the rows of the draft. */
const EXCERPT = [
  "    paragraph(),",
  "    say`A square with sides of one unit has an area of one.`,",
  "    show`a yellow unit square fades in, with its area under it`,",
  "",
  "    paragraph(),",
  "    say`Now double the length of each side.`,",
  "    show`three more unit squares grow beside it, into a square of side two`,",
  "    say`The new square holds four unit squares, so its area is four.`,",
  "    show`the area under the square changes from one to four`,",
].join("\n");

/** The rows of the column: the eight rows of the excerpt, then two more says and shows. */
const KINDS = [
  "paragraph",
  "say",
  "show",
  "paragraph",
  "say",
  "show",
  "say",
  "show",
  "say",
  "show",
  "say",
  "show",
] as const;

/** The excerpt has eight rows. */
const DRAFT_ROWS = 8;

/** The top of the row column, and its scale. */
const COL_TOP: m.Point = [-4.3, 2.4];
const COL_SCALE = 0.85;

/** Where the engine box stands, and how far the column moves through it. */
const CORE: m.Point = [0.3, 0.9];
const THROUGH = 8.9;

/** The time line of the predicted clock. */
const LINE_Y = -1.5;
const LINE_X0 = -5.6;
const LINE_X1 = 2.8;
const TICK_X0 = -5.3;
const TICK_STEP = 0.4;
/** The ticks of each say tile, in order: twenty words, and the fourth say is one word long. */
const WORDS = [4, 5, 5, 1, 5];
/** The say that is one word long: its tile has one short word line. */
const SHORT_SAY = 3;
const TICKS = 20;

/** Where the writer stands while it writes the column. */
const DESK: m.Point = [-6.2, 0.2];

/** The tags travel above the column, at this height, so that they cross no tile. */
const TAG_LANE_Y = 2.85;

/** The column passes the engine in single file: the speed of a tile, and the space between two. */
const SPEED = 6;
const SPACING = 2.3;
/** The lanes of the single file: one before the engine box, one after it. */
const IN_X = COL_TOP[0] + 2.2;
const OUT_X = COL_TOP[0] + THROUGH - 2.0;

/** The animations that move `t` from `start` along the corners `points` at the speed of the single file. */
function along(t: m.Mobject, start: m.Point, points: readonly m.Point[]): m.Animation[] {
  const legs: m.Animation[] = [];
  let from = start;
  for (const p of points) {
    const d = Math.hypot(p[0] - from[0], p[1] - from[1]);
    if (d > 0.01) legs.push(t.animate({ runTime: d / SPEED, rateFunc: m.linear }).moveTo(p));
    from = p;
  }
  return legs;
}

/** The length of the path through the corners `points` from `start`. */
function pathLength(start: m.Point, points: readonly m.Point[]): number {
  let from = start;
  let d = 0;
  for (const p of points) {
    d += Math.hypot(p[0] - from[0], p[1] - from[1]);
    from = p;
  }
  return d;
}

/** One tile of the row column with its word lines and its socket. */
const tileGroup = (t: kit.aula.Tile): m.Mobject =>
  m.VGroup(...[t.body, t.words, t.socket].filter((x): x is m.Mobject => x !== undefined));

/** An amber move mark under the time line at `x`: a small triangle that points up at the line. */
const moveMark = (x: number): m.Mobject =>
  m
    .Triangle()
    .scale(0.12)
    .setStroke(CODE, { width: 0 })
    .setFill(CODE, { opacity: 1 })
    .moveTo([x, LINE_Y - 0.17]);

/** Puts the tag `t` with its left edge at `x`, at the height of the paragraph bar `bar`. */
const clip = (t: m.Mobject, x: number, bar: m.Mobject | undefined): m.Mobject =>
  t.moveTo([x + t.width / 2, bar?.getCenter()[1] ?? 0]);

/** A small red finding mark. */
const findingMark = (): m.Mobject =>
  m.Circle({ radius: 0.11 }).setStroke(ERROR, { width: 0 }).setFill(ERROR, { opacity: 1 });

/** Two word lines for the say tile at `body`, with the lengths `fractions` of its width. */
function wordLines(body: m.Mobject, fractions: readonly number[]): m.Mobject {
  const x0 = body.left() + 0.15;
  const w = body.width;
  const top = body.top();
  return m.VGroup(
    ...fractions.map((f, i) =>
      m.Line([x0, top - 0.12 - i * 0.12], [x0 + f * w, top - 0.12 - i * 0.12]).setStroke(kit.aula.TEXT, { width: 3 }),
    ),
  );
}

export default defineChapter({
  heading: "Text first",
  metaphor:
    "the row column: a chapter's rows as a stack of tiles, grey paragraph bars, teal say tiles and amber show tiles whose sockets stay empty while only the text exists.",
  rows: () => {
    // Paragraph 1: the code panel and the row column.
    const panel = kit.aula.code(EXCERPT, 16);
    panel.moveTo([0.4, -0.4]);
    const panelName = label("double-the-side.ts").nextTo(panel, m.UP, { buff: 0.15 });
    const column = rowColumn(KINDS, { width: 2.0, top: COL_TOP, moves: KINDS.map(() => false) });
    const tiles = column.tiles.map(tileGroup);
    m.VGroup(...tiles).scale(COL_SCALE, { aboutPoint: COL_TOP });
    const codeLines = panel.codeLines.submobjects.filter((_, i) => i !== 3);
    // The say of one word: one short word line.
    const shortWords = column.tiles.filter((t) => t.kind === "say")[SHORT_SAY]?.words;
    const [word, rest] = shortWords?.submobjects ?? [];
    word?.stretch(0.3, 0, { aboutEdge: m.LEFT });
    if (rest !== undefined) shortWords?.remove(rest);

    // Paragraph 2: the tags of the two paragraph bars.
    const bars = column.tiles.filter((t) => t.kind === "paragraph").map((t) => t.body);
    const [bar1, bar2] = bars;
    const tagX = COL_TOP[0] + 1.35;
    const mech1 = clip(tag("mechanism"), tagX, bar1);
    const src1 = clip(tag("sources"), mech1.right() + 0.1, bar1);
    const mech2 = clip(tag("mechanism"), tagX, bar2);
    const src2 = clip(tag("sources"), mech2.right() + 0.1, bar2);
    /** The writer pushes a tag from its figure to the place where it was built. */
    const pushTag = (t: m.Mobject): m.Animation => {
      const slot = t.getCenter();
      const start = m.add(DESK, [0.3, 0]);
      t.moveTo(start);
      return m.Succession(
        m.FadeIn(t, { runTime: 0.2 }),
        t.animate({ runTime: 0.35 }).moveTo([start[0], TAG_LANE_Y]),
        t.animate({ runTime: 0.45 }).moveTo([slot[0], TAG_LANE_Y]),
        t.animate({ runTime: 0.3 }).moveTo(slot),
      );
    };
    /** The second bar in red: a thicker bar over it, so that the colour reads. */
    const redBar = m
      .Rectangle({ width: bar2?.width ?? 1.7, height: 0.13 })
      .setStroke(ERROR, { width: 0 })
      .setFill(ERROR, { opacity: 1 })
      .moveTo(bar2?.getCenter() ?? COL_TOP);

    // Paragraph 3: the engine, the time line, the move marks, the count and the length.
    const engine = engineBox(2.4, 1.7);
    engine.group.shift(m.sub(CORE, engine.frame.getCenter()));
    const line = timeLine(LINE_X0, LINE_X1, LINE_Y);
    const tickXs = Array.from({ length: TICKS }, (_, i) => TICK_X0 + i * TICK_STEP);
    const ticks = tickXs.map((x) => kit.aula.tick(x, LINE_Y, 0.2).setStroke(GREY, { width: 2.5 }));
    const pace = label("predicted", GREY, 18).moveTo([LINE_X0 + 0.7, LINE_Y + 0.55]);
    const says = column.tiles.filter((t) => t.kind === "say");
    const sockets = column.tiles.flatMap((t) => (t.socket === undefined ? [] : [t.socket]));
    /** The first tick of each say: its show starts there. */
    const sayStarts = WORDS.map((_, i) => WORDS.slice(0, i).reduce((a, b) => a + b, 0));
    const tickGroups = sayStarts.map((start, i) => m.VGroup(...ticks.slice(start, start + (WORDS[i] ?? 0))));
    const markAt = sayStarts.map((i) => tickXs[i] ?? 0);
    const marks = markAt.map(moveMark);
    const close = [marks[SHORT_SAY], marks[SHORT_SAY + 1]].filter((x): x is m.Mobject => x !== undefined);
    const gap = label("< 1.2 s", ERROR, 18).moveTo([
      ((markAt[SHORT_SAY] ?? 0) + (markAt[SHORT_SAY + 1] ?? 0)) / 2,
      LINE_Y - 0.55,
    ]);
    const rowY = -2.7;
    const emptySocket = m
      .RoundedRectangle({ width: 0.28, height: 0.26, cornerRadius: 0.04 })
      .setStroke(CODE, { width: 2 })
      .setFill(CODE, { opacity: 0 })
      .moveTo([LINE_X0 + 0.2, rowY]);
    const openCount = label("5 open", INK, 20).nextTo(emptySocket, m.RIGHT, { buff: 0.15 });
    const lengthX0 = -3.4;
    const lengthX1 = tickXs.at(-1) ?? LINE_X1;
    const lengthBar = m
      .Rectangle({ width: lengthX1 - lengthX0, height: 0.18 })
      .setStroke(GREY, { width: 0 })
      .setFill(GREY, { opacity: 0.8 })
      .moveTo([(lengthX0 + lengthX1) / 2, rowY]);
    const lengthName = label("length", INK, 20).nextTo(lengthBar, m.DOWN, { buff: 0.12 });

    // Paragraph 4: the writer, the reviewers and the round count.
    const person = (name: string): m.Mobject => kit.figure({ color: INK, scale: 1.6, label: name, size: 20 });
    const writer = person("writer").moveTo(DESK);
    const reviewer = person("reviewer").moveTo([3.0, 0.2]);
    const reviewer2 = person("reviewer").moveTo([3.0, 0.2]);
    const reviewer3 = person("reviewer").moveTo([3.0, 0.2]);
    const roundAt = (n: number): m.Mobject => label(`round ${n}`, INK, 20).nextTo(reviewer, m.DOWN, { buff: 0.35 });
    const round1 = roundAt(1);
    const round2 = roundAt(2);
    const round3 = roundAt(3);
    const owner = person("person").moveTo([-5.4, -1.9]);
    const finding = findingMark();
    const failed = [findingMark(), findingMark()];
    const target = column.tiles[4];
    const targetTile = tiles[4];

    return [
      paragraph`the writer writes each chapter as rows of text, paragraphs, say rows and show notes, with no animation code.`(
        {
          sources: [
            "packages/aula-method/SKILL.md",
            "examples/first-video-draft/double-the-side.ts",
            "docs/agents/chapters.md",
          ],
        },
      ),
      say`The work starts with the writer. It writes each chapter as a list of rows.`,
      show`a white writer figure comes in at the left, and a code panel slides in with the rows of the first example's draft chapter: two paragraphs, three says and three shows`(
        (s) => {
          s.play(m.FadeIn(writer, { shift: m.mul(m.RIGHT, 0.4) }), { runTime: 0.6 });
          s.play(m.FadeIn(panel, { shift: m.mul(m.LEFT, 0.6) }), m.FadeIn(panelName), { runTime: 1.0 });
        },
      ),
      say`A say row holds the next words of the narration. A show row holds a note: what changes on the screen.`,
      show`the writer steps toward the column as the code panel turns into the row column: a grey paragraph bar, then teal say tiles and amber show tiles, each show with an empty socket`(
        (s) => {
          s.play(
            writer.animate.shift([0.3, 0]),
            ...codeLines.slice(0, DRAFT_ROWS).map((l, i) => m.ReplacementTransform(l, tiles[i] ?? l)),
            m.FadeOut(panel.background),
            ...(panel.lineNumbers === undefined ? [] : [m.FadeOut(panel.lineNumbers)]),
            m.FadeOut(panelName),
            { runTime: 1.6 },
          );
          s.play(writer.animate.moveTo(DESK), { runTime: 0.5 });
        },
      ),
      say`A show with no function is an open move. The writer writes no functions yet.`,
      show`the writer pushes two more say and show tiles in under the column, and each new socket stays empty`((s) => {
        s.play(
          writer.animate.shift([0.3, 0]),
          m.LaggedStart(...tiles.slice(DRAFT_ROWS).map((t) => m.FadeIn(t, { shift: m.mul(m.RIGHT, 1.2) })), {
            lagRatio: 0.4,
          }),
          { runTime: 1.6 },
        );
        s.play(writer.animate.moveTo(DESK), { runTime: 0.5 });
      }),

      paragraph`the framework's paragraph carries a mechanism and its sources, and its check flags what is missing.`({
        sources: [
          "packages/aula-method/src/index.ts",
          "packages/aula-method/RULES.md",
          "packages/aula-method/SKILL.md",
          "docs/agents/kits.md",
        ],
      }),
      say`The writer uses the paragraph of the framework, not the one of the core. It names the one mechanism that the viewer must understand, and its sources.`,
      show`the writer pushes two small tags, mechanism and sources, from its figure onto the grey paragraph bar`(
        (s) => {
          // The tags come on the words "It names the one mechanism".
          s.wait(4.0);
          s.play(writer.animate.shift([0.3, 0]), m.LaggedStart(pushTag(mech1), pushTag(src1), { lagRatio: 0.5 }), {
            runTime: 1.6,
          });
          s.play(writer.animate.moveTo(DESK), { runTime: 0.5 });
        },
      ),
      say`A paragraph with no mechanism or no sources gets a warning. The check also makes sure that each source is a file.`,
      show`the writer pushes only a mechanism tag onto the second paragraph bar, and the bar turns red; the writer pushes a sources tag onto it, and once the tag lands the bar turns grey again`(
        (s) => {
          s.play(writer.animate.shift([0.3, 0]), pushTag(mech2), { runTime: 1.0 });
          s.play(writer.animate.moveTo(DESK), m.FadeIn(redBar), { runTime: 0.6 });
          s.wait(1.2);
          s.play(writer.animate.shift([0.3, 0]), pushTag(src2), { runTime: 1.0 });
          s.play(writer.animate.moveTo(DESK), m.FadeOut(redBar), { runTime: 0.6 });
        },
      ),

      paragraph`aula check runs the chapters with every check and draws no frames, on a clock that Kokoro predicts with no audio.`(
        {
          sources: [
            "packages/aula-cli-src/src/commands.ts",
            "packages/aula/src/run.ts",
            "docs/agents/narration.md",
            "packages/aula-narration/src/predict.ts",
            "docs/agents/chapters.md",
          ],
        },
      ),
      say`Now the agent runs aula check. It runs each chapter on the engine with every check, and draws no frames. An open move only holds the picture.`,
      show`the row column slides into the violet engine box tile by tile, and the empty sockets pass through as they are`(
        (s) => {
          // The tags leave while the engine comes in: the say after this one starts on time.
          s.play(
            ...[mech1, src1, mech2, src2].map((t) => m.FadeOut(t, { shift: m.mul(m.UP, 0.4) })),
            m.FadeIn(engine.group),
            { runTime: 0.6 },
          );
          // Single file: each tile goes right to the lane before the box, along it to the line of
          // the box, through the box, then along the lane after it back to its height.
          const paths = tiles.map((t) => {
            const c = t.getCenter();
            const into: m.Point[] = [
              [IN_X, c[1]],
              [IN_X, CORE[1]],
            ];
            const out: m.Point[] = [
              [OUT_X, CORE[1]],
              [OUT_X, c[1]],
              [c[0] + THROUGH, c[1]],
            ];
            return { t, c, into, out };
          });
          const lead = Math.max(...paths.map((p) => pathLength(p.c, p.into))) / SPEED;
          s.play(
            m.AnimationGroup(
              ...paths.map(({ t, c, into, out }, i) => {
                const delay = lead + (i * SPACING - pathLength(c, into)) / SPEED;
                return m.Succession(
                  ...(delay > 0.01 ? [m.Wait(delay)] : []),
                  ...along(t, c, into),
                  ...along(t, [IN_X, CORE[1]], out),
                );
              }),
            ),
          );
        },
      ),
      say`There is no audio. Kokoro predicts how long each sound lasts, and check gets the word times from these durations, with the pauses of the narration.`,
      show`a time line draws under the engine box; the word lines of each teal say tile travel back through the engine and land on the line as grey word ticks`(
        (s) => {
          s.wait(0.3);
          s.play(m.Create(line), m.FadeIn(pace), { runTime: 0.8 });
          const trips = says.map((t, i) => {
            const words = (t.words ?? t.body).copy();
            const landed = tickGroups[i] ?? words;
            return m.Succession(words.animate.moveTo(CORE), m.ReplacementTransform(words, landed));
          });
          s.play(m.LaggedStart(...trips, { lagRatio: 0.45 }), { runTime: 5.0 });
        },
      ),
      say`On this clock, it finds moves of one paragraph that start less than one point two seconds apart. It also counts the open moves, and gives the length of the video.`,
      show`each amber show tile drops an amber move mark onto the line at the first tick of its say; the two marks that sit too close turn red; a count of the empty sockets and a length bar grow beside the line`(
        (s) => {
          marks.forEach((x, i) => x.moveTo(sockets[i]?.getCenter() ?? CORE));
          s.play(
            m.LaggedStart(
              ...marks.map((x, i) =>
                m.Succession(m.FadeIn(x, { runTime: 0.3 }), x.animate.moveTo([markAt[i] ?? 0, LINE_Y - 0.17])),
              ),
              { lagRatio: 0.3 },
            ),
            { runTime: 2.0 },
          );
          s.play(...close.map((x) => x.animate.setFill(ERROR, { opacity: 1 })), m.FadeIn(gap), { runTime: 0.7 });
          s.wait(1.0);
          s.play(m.FadeIn(emptySocket), m.FadeIn(openCount), { runTime: 0.6 });
          s.wait(0.8);
          s.play(m.GrowFromEdge(lengthBar, m.LEFT), m.FadeIn(lengthName), { runTime: 1.0 });
        },
      ),

      paragraph`a new reviewer reads only the printed script and timeline, edits nothing, and sends findings back until the text passes.`(
        {
          sources: ["packages/aula-method/SKILL.md", "packages/aula-method/REVIEW.md"],
        },
      ),
      say`Then a new agent reviews the text. It reads only what the script and timeline commands print, and the sources.`,
      show`the engine box and the time line leave; the row column moves to the center, a reviewer figure comes in on the right, and the writer figure moves to the left of the row column`(
        (s) => {
          s.play(
            ...[engine.group, line, pace, gap, emptySocket, openCount, lengthBar, lengthName, ...ticks, ...marks].map(
              (x) => m.FadeOut(x),
            ),
            { runTime: 0.7 },
          );
          s.play(m.VGroup(...tiles).animate.shift([-THROUGH - COL_TOP[0], 0]), { runTime: 0.9 });
          s.play(m.FadeIn(reviewer, { shift: m.mul(m.LEFT, 0.6) }), writer.animate.moveTo([-2.6, 0.2]), {
            runTime: 0.8,
          });
        },
      ),
      say`It edits nothing. It gives its findings to the writer.`,
      show`a red finding mark travels from the reviewer to one say tile, then on to the writer; the writer pushes a rewritten teal tile into that slot, and the mark leaves`(
        (s) => {
          if (target === undefined || targetTile === undefined) return;
          const slot = target.body.getCenter();
          const rewritten = m.VGroup(target.body.copy(), wordLines(target.body, [0.48, 0.66]));
          rewritten.shift(m.sub(m.add(writer.getCenter(), [0.6, 0]), slot));
          finding.moveTo(m.add(reviewer.getCenter(), [-0.45, 0.15]));
          s.play(m.FadeIn(finding), { runTime: 0.3 });
          s.play(finding.animate.moveTo([target.body.right() - 0.2, slot[1]]), { runTime: 0.7 });
          s.play(finding.animate.moveTo(m.add(writer.getCenter(), [0.3, 0.3])), { runTime: 0.6 });
          s.play(
            m.FadeOut(targetTile, { shift: m.mul(m.RIGHT, 0.6) }),
            rewritten.animate.shift(m.sub(slot, rewritten.getCenter())),
            writer.animate.shift([0.3, 0]),
            { runTime: 0.8 },
          );
          s.play(m.FadeOut(finding), writer.animate.shift([-0.3, 0]), { runTime: 0.4 });
        },
      ),
      say`Each round has a new reviewer, with no memory of the last one. After three rounds that fail, the agent stops and reports the open findings to the person.`,
      show`a round count appears under the reviewer; the reviewer leaves and a new one comes in its place, and the count goes to two; each new reviewer sends a red finding mark to a tile, up to round three; a white person figure appears at the bottom left, and the open red marks travel to it`(
        (s) => {
          /** A reviewer's red finding mark lands on the tile `i`. */
          const fail = (mark: m.Mobject, from: m.Mobject, i: number): void => {
            const tile = column.tiles[i]?.body;
            mark.moveTo(m.add(from.getCenter(), [-0.45, 0.15]));
            s.play(m.FadeIn(mark), { runTime: 0.3 });
            s.play(mark.animate.moveTo([(tile?.right() ?? 0) - 0.2, tile?.getCenter()[1] ?? 0]), { runTime: 0.6 });
          };
          const [mark2, mark3] = failed;
          if (mark2 === undefined || mark3 === undefined) return;
          s.play(m.FadeIn(round1), { runTime: 0.5 });
          s.play(m.FadeOut(reviewer, { shift: m.mul(m.RIGHT, 1.0) }), { runTime: 0.5 });
          s.play(m.FadeIn(reviewer2, { shift: m.mul(m.LEFT, 1.0) }), m.Transform(round1, round2), { runTime: 0.6 });
          fail(mark2, reviewer2, 8);
          s.play(m.FadeOut(reviewer2, { shift: m.mul(m.RIGHT, 1.0) }), { runTime: 0.5 });
          s.play(m.FadeIn(reviewer3, { shift: m.mul(m.LEFT, 1.0) }), m.Transform(round1, round3), { runTime: 0.6 });
          fail(mark3, reviewer3, 10);
          s.wait(0.4);
          s.play(m.FadeIn(owner), { runTime: 0.6 });
          s.play(
            mark2.animate.moveTo(m.add(owner.getCenter(), [0.45, 0.25])),
            mark3.animate.moveTo(m.add(owner.getCenter(), [0.45, -0.05])),
            { runTime: 1.0 },
          );
        },
      ),
    ];
  },
});
