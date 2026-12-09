import { m, defineChapter, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { kit } from "example-kit";

const { CODE, GREY, HOST, INK, TEXT, arrow, box, label, segment, tick, timeLine } = kit.aula;

/** The time line: its height and its ends. */
const LINE_Y = -1.0;
const LINE_X0 = -5.7;
const LINE_X1 = 4.0;
/** The green segment of one spoken paragraph: its ends (schematic). */
const SEG_X0 = -5.0;
const SEG_X1 = 1.5;
const SEG_H = 0.3;
/** The start of each word: the words of the first say, then the words of the second say (schematic). */
const SAYS: readonly (readonly number[])[] = [
  [-5.0, -4.4, -3.9, -3.1, -2.5],
  [-1.6, -1.0, -0.2, 0.5],
];
const WORDS = SAYS.flat();
/** The first tick of the second say. */
const SECOND = SAYS[1]?.[0] ?? 0;
/** The end of the words of each say. */
const SAY_ENDS = [-2.0, 1.2];
/** Each move takes a quarter of its say: of the time from the first word of its say to the
 * first word of the next say, or to the end of the paragraph's audio. */
const BLOCK_GAP = 0.08;
const MOVE_ENDS = [SECOND, SEG_X1];
/** The width of a move block from `x0`, a quarter of the way to `x1`. */
const quarter = (x0: number, x1: number): number => (x1 - x0) / 4;
const MOVES = SAYS.map((words, i) => quarter(words[0] ?? 0, MOVE_ENDS[i] ?? 0));
/** The move blocks hang below the line. */
const BLOCK_Y = LINE_Y - 0.75;
const BLOCK_H = 0.36;
/** The say spans above the segment. */
const SPAN_Y = LINE_Y + 1.0;
/** The stretch of the segment when the words change. */
const STRETCH = 1.35;
/** The word of the first say that changes: the third. Its sound grows, so each tick after it
 * shifts right by the growth, and the first say gets longer. */
const CHANGED = SAYS[0]?.[2] ?? 0;
const GROWTH = (SECOND - SEG_X0) * (STRETCH - 1);
/** The words of the first say change: its ticks spread out, and each later tick only shifts right
 * by as much as the first say grew. */
const stretched = (x: number): number => (x <= CHANGED ? x : x + GROWTH);
const EST_Y = LINE_Y + SEG_H + 0.1;
/** The amber blocks of the preview row stand above the grey ticks. */
const CHECK_BLOCK_Y = EST_Y + 0.75;
/** How much longer than its say the first move is, when it sets its own length (schematic). */
const LONGER = 1.2;
/** The time line after the wait: long enough for the second say, moved right. */
const LONG_LINE_X1 = 5.4;
/** How far the second move block drops out of the way of the longer first move. */
const DROP = BLOCK_H + 0.2;

/** The blue browser window: a frame with a title bar, and its name above it. */
function browserWindow(center: m.Point): { group: m.Mobject; frame: m.Mobject } {
  const b = box("browser", HOST, { width: 1.7, height: 0.9 });
  b.group.shift(m.sub(center, b.frame.getCenter()));
  const bar = m
    .Line([b.frame.left(), b.frame.top() - 0.22], [b.frame.right(), b.frame.top() - 0.22])
    .setStroke(HOST, { width: 2 });
  return { group: m.VGroup(b.group, bar), frame: b.frame };
}

/** The teal paragraph tile: a tile with lines for its words. */
function paragraphTile(center: m.Point): m.Mobject {
  const [x, y] = center;
  const w = 2.4;
  const frame = m
    .RoundedRectangle({ width: w, height: 1.0, cornerRadius: 0.08 })
    .setStroke(TEXT, { width: 2.5 })
    .setFill(TEXT, { opacity: 0.22 })
    .moveTo(center);
  const lines = [0.75, 0.6, 0.45].map((f, i) =>
    m
      .Line([x - w / 2 + 0.2, y + 0.25 - i * 0.25], [x - w / 2 + 0.2 + f * w, y + 0.25 - i * 0.25])
      .setStroke(TEXT, { width: 3 }),
  );
  return m.VGroup(frame, ...lines);
}

/** A teal span above the words of one say, from `x0` to `x1`, with its name. */
function saySpan(x0: number, x1: number): m.Mobject {
  const bar = m
    .RoundedRectangle({ width: x1 - x0, height: 0.18, cornerRadius: 0.05 })
    .setStroke(TEXT, { width: 2 })
    .setFill(TEXT, { opacity: 0.35 })
    .moveTo([(x0 + x1) / 2, SPAN_Y]);
  const name = label("say", TEXT, 20).nextTo(bar, m.UP, { buff: 0.1 });
  return m.VGroup(bar, name);
}

/** An amber move block that hangs from the tick at `x`: a hanger and a block of width `w`. */
function moveBlock(x: number, w: number): { hanger: m.Mobject; block: m.Mobject } {
  const hanger = m.Line([x, LINE_Y - 0.06], [x, BLOCK_Y + BLOCK_H / 2]).setStroke(CODE, { width: 2.5 });
  const block = m
    .RoundedRectangle({ width: w, height: BLOCK_H, cornerRadius: 0.05 })
    .setStroke(CODE, { width: 2.5 })
    .setFill(CODE, { opacity: 0.45 })
    .moveTo([x + w / 2, BLOCK_Y]);
  return { hanger, block };
}

/** The white playhead at `x`. */
const playhead = (x: number): m.Mobject => m.Line([x, LINE_Y - 0.35], [x, LINE_Y + 0.8]).setStroke(INK, { width: 4 });

export default defineChapter({
  id: "words-set-the-clock",
  heading: "Words set the clock",
  metaphor:
    "the time line: green narration audio with a white tick at the start of each word, and amber move blocks that hang from the ticks of their words.",
  camera: "drift",
  rows: () => {
    const line = timeLine(LINE_X0, LINE_X1, LINE_Y);
    const tile = paragraphTile([-4.4, 1.7]);
    const voice = box("narrator", HOST, { width: 2.0, height: 1.3, fill: 0.16 });
    voice.group.moveTo([-0.6, 1.65]);
    const seg = segment(SEG_X0, SEG_X1, LINE_Y, SEG_H);
    const ticks = WORDS.map((x) => tick(x, LINE_Y, SEG_H + 0.08));
    const spans = SAYS.map((words, i) => saySpan(words[0] ?? 0, SAY_ENDS[i] ?? 0));
    const moves = SAYS.map((words, i) => moveBlock(words[0] ?? 0, MOVES[i] ?? 1));
    const head = playhead(SAYS[0]?.[0] ?? 0);
    /** The ticks of the narrator's clock: each one over its white tick, because the clock is the
     * speech without the sound. */
    const clockTicks = WORDS.map((x) =>
      m.Line([stretched(x), EST_Y], [stretched(x), EST_Y + 0.26]).setStroke(GREY, { width: 4.5 }),
    );
    const check = box("timeline, preview", HOST, { width: 1.7, height: 0.6 });
    check.group.shift(m.sub([5.4, EST_Y + 0.55], check.frame.getCenter()));
    const browser = browserWindow([5.4, LINE_Y - 0.55]);
    const est = (i: number): number => stretched(WORDS[i] ?? 0);
    /** The index of the first word of the second say. */
    const SECOND_I = SAYS[0]?.length ?? 0;
    const toCheck = arrow(
      [est(WORDS.length - 1) + 0.15, EST_Y + 0.13],
      [check.frame.left(), check.frame.getCenter()[1]],
    );
    const toBrowser = arrow(
      [stretched(SEG_X1) - 0.1, LINE_Y + SEG_H / 2],
      [browser.frame.left(), browser.frame.getCenter()[1]],
    );
    /** The moves on the preview row: each a quarter of the way from the grey tick of its say to the next grey tick, or the end of the audio. */
    const checkEnds = [est(SECOND_I), stretched(SEG_X1)];
    const checkMoves = [est(0), est(SECOND_I)].map((x, i) => {
      const w = quarter(x, checkEnds[i] ?? 0);
      const hanger = m.Line([x, EST_Y + 0.26], [x, CHECK_BLOCK_Y - BLOCK_H / 2]).setStroke(CODE, { width: 2.5 });
      const block = m
        .RoundedRectangle({ width: w, height: BLOCK_H, cornerRadius: 0.05 })
        .setStroke(CODE, { width: 2.5 })
        .setFill(CODE, { opacity: 0.45 })
        .moveTo([x + w / 2, CHECK_BLOCK_Y]);
      return { hanger, block };
    });

    return [
      paragraph`the narrator speaks the script on the person's computer when the video plays, one paragraph at a time.`(
        {
          sources: [
            "docs/agents/narration.md",
            "packages/aula-narration/src/aula-voice.ts",
            "packages/aula-narration/src/align.ts",
            "docs/agents/chapters.md",
            "docs/agents/web.md",
            "projects/02-from-chapter-module-to-video/index.ts",
          ],
        },
      ),
      say`The words become sound when the video plays. The narrator speaks them one paragraph at a time, on the person's computer.`,
      show`a teal paragraph tile goes into a blue narrator box and comes out as a green audio segment on a time line``45%`(
        (s) => {
          s.play(m.FadeIn(tile, { shift: m.DOWN }));
          s.play(m.FadeIn(voice.group), m.Create(line));
          s.play(tile.animate.scale(0.35).moveTo(voice.frame.getCenter()));
          s.play(m.ReplacementTransform(tile, seg));
        },
      ),

      paragraph`the voice gives the length of each sound it speaks, and from these lengths each word gets a start time.`(
        {
          sources: [
            "docs/agents/narration.md",
            "packages/aula-narration/src/aula-voice.ts",
            "packages/aula-narration/src/align.ts",
            "docs/agents/chapters.md",
            "docs/agents/web.md",
            "projects/02-from-chapter-module-to-video/index.ts",
          ],
        },
      ),
      say`The voice also gives the length of each sound. From these lengths, each word gets a start time.`,
      show`white ticks drop onto the green segment, one at the start of each word``55%`((s) => {
        const from = voice.frame.bottom();
        ticks.forEach((t) => t.shift([0, from - 0.1 - t.top()]));
        s.play(...ticks.map((t) => m.FadeIn(t)));
        s.play(
          m.LaggedStart(...ticks.map((t) => t.animate.shift([0, LINE_Y + SEG_H + 0.08 - t.top()])), { lagRatio: 0.15 }),
        );
        s.play(m.FadeOut(voice.group));
      }),
      say`The video From Chapter Module to Video shows how.`,

      paragraph`the engine starts each move on the first word of the say above it, and the move takes a share of that say, usually a quarter, so the words are the clock.`(
        {
          sources: ["crates/aula-engine/src/chapter.rs", "packages/aula-core/src/engine.ts", "README.md"],
        },
      ),
      say`The engine runs the rows in order. At each say, it waits for the first word.`,
      show`teal spans mark the words of each say above the line; a playhead runs along the line from the first tick of the first say to the first tick of the second say, and an amber move block grows from the first tick, a quarter of that way``100%`(
        (s) => {
          const first = moves[0];
          const run = SECOND - (SAYS[0]?.[0] ?? 0);
          // One play, so the playhead does not wait on the first tick: the spans and the playhead fade in
          // quickly, then the playhead runs the whole say, and the block grows in the first quarter of it.
          const FADE = 0.3;
          const anims: m.Animation[] = [
            ...spans.map((sp) => m.FadeIn(sp, { runTime: FADE })),
            m.Succession(
              m.FadeIn(head, { runTime: FADE }),
              head.animate({ rateFunc: m.linear, runTime: 4 }).shift([run, 0]),
            ),
          ];
          if (first !== undefined) {
            s.add(first.hanger);
            anims.push(
              m.Succession(m.Wait(FADE), m.GrowFromEdge(first.block, m.LEFT, { rateFunc: m.linear, runTime: 1 })),
            );
          }
          s.play(...anims);
        },
      ),
      say`Then the move under that say starts, and it takes a quarter of the say. Nobody types a time.`,
      show`an amber move block hangs from that tick and grows a quarter of the way to the end of the green audio, while the playhead runs on to the end of the audio``100%`(
        (s) => {
          const second = moves[1];
          if (second === undefined) return;
          // One play, so the playhead does not stop on the tick: the hanger drops while the playhead runs on.
          s.play(
            head.animate({ rateFunc: m.linear, runTime: 4 }).shift([SEG_X1 - SECOND, 0]),
            m.Create(second.hanger, { rateFunc: m.linear, runTime: 0.25 }),
            m.GrowFromEdge(second.block, m.LEFT, { rateFunc: m.linear, runTime: 1 }),
          );
        },
      ),

      paragraph`change the words, and the ticks move; the moves move and stretch with them.`({
        sources: ["crates/aula-engine/src/chapter.rs", "packages/aula-core/src/engine.ts", "README.md"],
      }),
      say`Change the words, and the ticks move. The moves shift with them and stretch.`,
      show`one word of the first say changes and its gap grows: the ticks after it and the second say shift right with their spacing kept, the first say's span and its amber move block stretch, and the second move block slides with its tick``35%`(
        (s) => {
          s.play(m.FadeOut(head));
          const newSpans = SAYS.map((words, i) => saySpan(stretched(words[0] ?? 0), stretched(SAY_ENDS[i] ?? 0)));
          s.play(
            m.Transform(seg, segment(SEG_X0, stretched(SEG_X1), LINE_Y, SEG_H)),
            ...ticks.map((t, i) => t.animate.shift([stretched(WORDS[i] ?? 0) - (WORDS[i] ?? 0), 0])),
            ...spans.map((sp, i) => m.Transform(sp, newSpans[i] ?? sp)),
            ...moves.flatMap((mv, i) => {
              const x = SAYS[i]?.[0] ?? 0;
              const to = moveBlock(stretched(x), quarter(stretched(x), stretched(MOVE_ENDS[i] ?? 0)));
              return [m.Transform(mv.hanger, to.hanger), m.Transform(mv.block, to.block)];
            }),
          );
        },
      ),

      paragraph`timeline and preview time the video on the narrator's clock, with no audio, and the browser on the audio.`(
        {
          sources: [
            "packages/aula-cli-src/src/commands.ts",
            "docs/agents/narration.md",
            "packages/aula-narration/src/aula-voice.ts",
            "packages/dev-scripts/same-times.test.ts",
          ],
        },
      ),
      say`Timeline and preview need no audio, and take the word times from the narrator's clock. The browser takes them from the audio.`,
      show`a row of grey clock ticks drops in just above the white ticks, each one exactly over its white tick; a blue preview box is joined to the grey row and a blue browser window to the white row``25%`(
        (s) => {
          s.play(
            m.LaggedStart(...clockTicks.map((t) => m.FadeIn(t, { shift: m.mul(m.DOWN, 0.4) })), { lagRatio: 0.12 }),
          );
          s.play(m.FadeIn(check.group, { shift: m.LEFT }));
          s.play(m.GrowArrow(toCheck));
          s.play(m.FadeIn(browser.group, { shift: m.LEFT }));
          s.play(m.GrowArrow(toBrowser));
        },
      ),

      paragraph`the two clocks give the same word times, so each move starts at the same time on both.`({
        sources: [
          "packages/aula-cli-src/src/commands.ts",
          "docs/agents/narration.md",
          "packages/aula-narration/src/aula-voice.ts",
          "packages/dev-scripts/same-times.test.ts",
        ],
      }),
      say`The narrator's clock is its speech with no sound. So the two clocks agree, and give each move the same start time.`,
      show`the say spans leave; two amber move blocks hang above from the grey ticks, each a quarter of the way from the first grey tick of its say to the first grey tick of the next, exactly as long as the blocks below``25%`(
        (s) => {
          s.play(...spans.map((sp) => m.FadeOut(sp)));
          s.play(...checkMoves.map((c) => m.Create(c.hanger)));
          s.play(...checkMoves.map((c) => m.GrowFromEdge(c.block, m.LEFT)));
        },
      ),

      paragraph`a move can set its own length; the longer one wins, so when the move is longer than its say, the narration waits for it.`(
        {
          sources: ["packages/aula-core/src/engine.ts", "crates/aula-engine/src/chapter.rs"],
        },
      ),
      say`A move can also set its own length in seconds. Then the longer one wins.`,
      show`the grey row, its blocks, the preview box, the browser and their arrows leave; the second amber move block drops down out of the way, and the first amber move block grows to the right, past the first tick of the second say``40%`(
        (s) => {
          s.play(
            ...[...clockTicks, ...checkMoves.flatMap((c) => [c.hanger, c.block]), check.group, browser.group].map((x) =>
              m.FadeOut(x),
            ),
            m.FadeOut(toCheck),
            m.FadeOut(toBrowser),
          );
          const first = moves[0];
          if (first === undefined) return;
          const x = stretched(SAYS[0]?.[0] ?? 0);
          const longer = moveBlock(x, stretched(SECOND) - x - BLOCK_GAP + LONGER);
          const second = moves[1];
          s.play(
            m.Transform(first.block, longer.block),
            m.Transform(line, timeLine(LINE_X0, LONG_LINE_X1, LINE_Y)),
            ...(second === undefined ? [] : [m.VGroup(second.hanger, second.block).animate.shift([0, -DROP])]),
          );
        },
      ),
      say`Here the move is longer than its say. So the narration waits, and the next say starts when the move ends.`,
      show`the green segment splits at the second say; its second part, with its ticks and its move block, slides right to the end of the longer move, then the move block rises back to its row; a gap with no audio stays between the two parts``25%`(
        (s) => {
          const cut = stretched(SECOND);
          const before = segment(SEG_X0, cut, LINE_Y, SEG_H);
          const after = segment(cut, stretched(SEG_X1), LINE_Y, SEG_H);
          s.remove(seg);
          s.add(before, after);
          const second = moves[1];
          s.play(
            ...[after, ...ticks.slice(SECOND_I)].map((x) => x.animate.shift([LONGER, 0])),
            ...(second === undefined ? [] : [m.VGroup(second.hanger, second.block).animate.shift([LONGER, 0])]),
          );
          if (second !== undefined) s.play(m.VGroup(second.hanger, second.block).animate.shift([0, DROP]));
        },
      ),
    ];
  },
});
