import { AulaChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";
import { kit } from "example-kit";

import { frameGrid, label, wordTick } from "./parts.ts";

const CHAPTER = "crates/aula-engine/src/chapter.rs";
const NARRATION = "crates/aula-engine/src/narration.rs";
const RECORDER = "crates/aula-scene/src/record.rs";

export default AulaChapter({
  id: "whole-frames",
  heading: say`Whole frames`,
  metaphor:
    "the frame grid: a ruler of grey ticks, one tick for each frame, under the green narration strip with its white word ticks.",
  camera: "drift",
  timeline: () => {
    // The frame grid: 21 ticks, 0.6 units apart, on the base line at y = -0.6.
    const STEP = 0.6;
    const Y = -0.6;
    const grid = frameGrid(-6, STEP, 21, Y);
    const x = grid.x;
    const framesName = label("frames", kit.DIM, 20).nextTo(grid.base, m.DOWN, { buff: 0.2 }).alignTo(grid.base, m.LEFT);

    // The narration strip and its word ticks, which fall between frame ticks.
    const STRIP_Y = 0.35;
    /** The first frame tick of the second chapter. */
    const SPLIT = 10;
    const stripPart = (x0: number, x1: number): m.Mobject =>
      m
        .Rectangle({ width: x1 - x0, height: 0.5 })
        .setStroke(kit.CASH, { width: 2 })
        .setFill(kit.CASH, { opacity: 0.3 })
        .moveTo([(x0 + x1) / 2, STRIP_Y + 0.25]);
    /** How far the audio of each chapter ends from its nearest frame tick, before the rounding. */
    const OFF = [-0.2, 0.2];
    const stripLeft = stripPart(-6, x(SPLIT) + (OFF[0] ?? 0));
    const stripRight = stripPart(x(SPLIT), 6 + (OFF[1] ?? 0));
    /** The strip as one piece, until the chapters split it. */
    const strip = stripPart(-6, 6);
    const stripName = label("narration", kit.CASH, 20).nextTo(strip, m.UP, { buff: 0.15 }).alignTo(strip, m.LEFT);
    /** Each word: its frame tick and its offset from it, in steps (under one half, so the tick is the nearest). */
    const WORDS: [number, number][] = [
      [1, 0.3],
      [4, -0.35],
      [7, 0.2],
      [9, 0.4],
      [12, -0.25],
      [15, 0.35],
      [18, -0.4],
    ];
    const words = WORDS.map(([i, off]) => ({ tick: i, mob: wordTick(x(i) + off * STEP, STRIP_Y + 0.05, 0.4) }));
    /** How far the second chapter drops below the first, to show its own start. */
    const DROP = 1.7;
    const rightBase = m.Line([x(SPLIT), Y], [x(20), Y]).setStroke(kit.DIM, { width: 2 });
    const boundary = m.Line([x(SPLIT), Y], [x(SPLIT), STRIP_Y + 0.5 + DROP]).setStroke(kit.DIM, { width: 3 });
    const right = m.VGroup(
      rightBase,
      ...grid.ticks.slice(SPLIT),
      ...words.filter((w) => w.tick >= SPLIT).map((w) => w.mob),
      stripRight,
    );
    const leftBase = m.Line([x(0), Y], [x(SPLIT), Y]).setStroke(kit.DIM, { width: 2 });
    /** The first chapter's last tick: its end, after its tick at SPLIT goes with the second chapter. */
    const leftEnd = m.Line([x(SPLIT), Y], [x(SPLIT), Y + 0.3]).setStroke(kit.DIM, { width: 2.5 });
    /** The "0" beside the first tick of each chapter (the second one after it drops). */
    const zeros = [x(0), x(SPLIT)].map((at, k) =>
      label("0", kit.DIM, 20).moveTo([at + 0.15, Y + 0.5 - (k === 1 ? DROP : 0)]),
    );
    /** The end of each chapter's narration, a little off its frame tick (the second one after it drops). */
    const ends = [x(SPLIT), x(20)].map((at, k) =>
      m
        .Line([at + (OFF[k] ?? 0), Y], [at + (OFF[k] ?? 0), STRIP_Y + 0.5])
        .setStroke(kit.CASH, { width: 5 })
        .shift([0, k === 1 ? -DROP : 0]),
    );
    /** The first chapter's grid at full width again, for the plays of paragraph 3. */
    const regrid = frameGrid(-6, STEP, 21, Y);

    // Paragraph 3: the frames of one say, its two shares, two amber bars, and the clock marker.
    /** The first word of the say, the end of the first share, the end of the move (then a hold), and the next say. */
    const START = 3;
    const MID = 10;
    const END = 13;
    const NEXT_WORD = 18;
    /** A bar sits inside the outline of its play, `INSET` from each side, so that two plays never read as one bar. */
    const INSET = 0.1;
    /** An amber bar in the outline from `from` to `to`, `fill` of its width full. */
    const bar = (y: number, from: number, to: number, fill: number): m.Mobject => {
      const width = (x(to) - x(from) - 2 * INSET) * fill;
      return m
        .Rectangle({ width, height: 0.3 })
        .setStroke(kit.EQUITY, { width: 0 })
        .setFill(kit.EQUITY, { opacity: 0.85 })
        .moveTo([x(from) + INSET + width / 2, y]);
    };
    /** The short animation keeps its length in proportion: two fifths of its share. */
    const shortBar = bar(0.2, START, MID, 2 / 5);
    const longBar = bar(0.75, START, MID, 1);
    /** The bar of the second play, in the middle row of its own outline: not a continuation of the long bar. */
    const secondBar = bar(0.475, MID, END, 1);
    /** The share of one play: an amber outline over its frames, around both bars. */
    const share = (from: number, to: number): m.Mobject =>
      m
        .Rectangle({ width: x(to) - x(from), height: 1.0 })
        .setStroke(kit.EQUITY, { width: 2.5 })
        .moveTo([(x(from) + x(to)) / 2, 0.475]);
    const shares = [share(START, MID), share(MID, END)];
    const startTick = m.Line([x(START), Y], [x(START), 1.05]).setStroke(kit.EQUITY, { width: 2.5 });
    /** The finish tick: thicker than the divider of the outlines, and below the ruler, so that it stands out from it. */
    const finish = m.Line([x(MID), Y - 0.3], [x(MID), 1.05]).setStroke(kit.EQUITY, { width: 7 });
    /** The end of the move: its share of the say ends here, and the picture holds. */
    const endWord = m.Line([x(END), Y], [x(END), 1.05]).setStroke(kit.EQUITY, { width: 2.5 });
    const nextWord = wordTick(x(NEXT_WORD), Y + 0.35, 0.5);
    /** The say of the move, from its first word to the first word of the next say: the move takes a share of it. */
    const sayBar = m
      .Rectangle({ width: x(NEXT_WORD) - x(START), height: 0.18 })
      .setStroke(kit.CASH, { width: 2 })
      .setFill(kit.CASH, { opacity: 0.35 })
      .moveTo([(x(START) + x(NEXT_WORD)) / 2, 1.3]);
    /** A short piece of narration that starts at the next word: its tick marks that word start. */
    const nextSpeech = m
      .Rectangle({ width: 3 * STEP, height: 0.5 })
      .setStroke(kit.CASH, { width: 2 })
      .setFill(kit.CASH, { opacity: 0.3 })
      .moveTo([x(NEXT_WORD) + 1.5 * STEP, STRIP_Y + 0.25]);
    const nextSpeechTick = wordTick(x(NEXT_WORD), STRIP_Y + 0.05, 0.4);
    const marker = m
      .Triangle()
      .scale(0.16)
      .rotate(m.PI)
      .setStroke(kit.EQUITY, { width: 0 })
      .setFill(kit.EQUITY, { opacity: 1 })
      .moveTo([x(END), Y + 0.5]);
    const stills = Array.from({ length: NEXT_WORD - END }, (_, k) => {
      const center: m.Point = [x(END + k) + STEP / 2, Y - 0.45];
      const edge = m.Rectangle({ width: 0.42, height: 0.3 }).setStroke(kit.DIM, { width: 2 }).moveTo(center);
      const box = m
        .Rectangle({ width: 0.22, height: 0.13 })
        .setStroke(kit.ASSET, { width: 1.5 })
        .setFill(kit.ASSET, { opacity: 0.35 })
        .moveTo(center);
      return m.VGroup(edge, box);
    });

    return [
      paragraph`the clock counts whole frames, and each word time from the narration snaps to the nearest frame.`({
        sources: [CHAPTER, NARRATION, RECORDER],
      }),
      say`The engine's clock does not count seconds. It counts whole frames, fifteen each second.`,
      show`a frame grid of grey ticks grows from left to right across the frame``25%`((s) => {
        s.play(m.Create(grid.base));
        s.play(
          m.LaggedStart(...grid.ticks.map((t) => m.GrowFromEdge(t, m.DOWN)), { lagRatio: 0.15 }),
          m.FadeIn(framesName),
        );
      }),
      say`The narration gives each word its start as an audio sample.`,
      show`a green narration strip appears above the grid, with white word ticks that fall between the frame ticks``25%`(
        (s) => {
          s.play(m.FadeIn(strip), m.FadeIn(stripName));
          s.play(
            m.LaggedStart(...words.map((w) => m.FadeIn(w.mob, { shift: m.mul(m.DOWN, 0.15) })), { lagRatio: 0.2 }),
          );
        },
      ),
      say`The engine divides by the sample rate, multiplies by the frames per second, and rounds to the nearest frame.`,
      show`each white word tick slides down onto its nearest grey frame tick``50%`((s) => {
        s.play(m.LaggedStart(...words.map((w) => w.mob.animate.moveTo([x(w.tick), Y + 0.2])), { lagRatio: 0.25 }));
      }),

      paragraph`each chapter has its own narration from sample zero, so its clock starts at frame zero and it ends on a whole frame.`(
        {
          sources: [CHAPTER, NARRATION],
        },
      ),
      say`Each chapter has its own narration from sample zero. So its clock starts at frame zero.`,
      show`the strip and the grid part at a grey boundary line into two chapters, each with its own narration strip and frame grid; the second drops below the first, and each starts at a tick marked 0``25%`(
        (s) => {
          s.remove(grid.base);
          s.remove(strip);
          s.add(stripLeft, stripRight);
          s.add(leftBase, rightBase, leftEnd);
          // The second chapter drops below the first, with its own frame zero at the boundary line.
          s.play(right.animate.shift([0, -DROP]));
          boundary.shift([0, -DROP]);
          s.play(m.Create(boundary), ...zeros.map((z) => m.FadeIn(z)));
        },
      ),
      say`A chapter lasts as long as its narration, rounded to the nearest frame. Its words still sit on frame ticks.`,
      show`a green line marks the end of each chapter's strip, a little off a grey frame tick; each strip end and its line slide onto the nearest frame tick``25%`(
        (s) => {
          s.play(...ends.map((e) => m.Create(e)));
          s.play(
            ...ends.map((e, k) => e.animate.shift([-(OFF[k] ?? 0), 0])),
            stripLeft.animate.become(stripPart(-6, x(SPLIT))),
            stripRight.animate.become(stripPart(x(SPLIT), 6).shift([0, -DROP])),
          );
        },
      ),

      paragraph`a move gets the whole frames of its share of the say, split among its plays in proportion to their Manim run times.`(
        {
          sources: [CHAPTER],
        },
      ),
      say`A move starts on the first word of its say and gets the frames of its share. Each play in it gets whole frames in proportion to its Manim run time.`,
      show`the narration strips and the second chapter leave, and the first chapter's grid grows back to full width; a thin green bar marks a say from its first word to the word tick of the next say; an amber tick marks the first word of the say, a second amber tick the end of the move's share, and the frames between them split into two amber outlines, one for each play: the first play is longer in Manim, so its outline is wider``25%`(
        (s) => {
          s.play(
            ...[
              right,
              stripLeft,
              stripName,
              boundary,
              leftBase,
              leftEnd,
              ...zeros,
              ...ends,
              ...words.filter((w) => w.tick < SPLIT).map((w) => w.mob),
            ].map((o) => m.FadeOut(o)),
          );
          s.remove(...grid.ticks.slice(0, SPLIT));
          s.add(...regrid.ticks.slice(0, SPLIT));
          s.play(m.Create(regrid.base), ...regrid.ticks.slice(SPLIT).map((t) => m.FadeIn(t)));
          s.play(m.Create(startTick), m.FadeIn(endWord), m.FadeIn(sayBar), m.FadeIn(nextWord));
          s.play(...shares.map((o) => m.GrowFromEdge(o, m.LEFT)));
        },
      ),

      paragraph`the longest animation of a play fills the part; a shorter one holds its end state, and finish runs for all on the last frame.`(
        { sources: [CHAPTER] },
      ),
      say`The longest animation of a play fills the part. A shorter one keeps its length in proportion and holds its end state. Finish runs for all of them on the last frame.`,
      show`in the first outline, a short and a long amber bar grow at one speed; the short bar stops and stays full, the long bar fills the part, and a finish tick marks its last frame; then the second play fills the second outline``25%`(
        (s) => {
          // The fills run at one speed: the short bar is full after 2 frames, the long one after 5.
          s.play(
            m.AnimationGroup(
              m.GrowFromEdge(shortBar, m.LEFT, { runTime: 2, rateFunc: m.linear }),
              m.GrowFromEdge(longBar, m.LEFT, { runTime: 5, rateFunc: m.linear }),
            ),
          );
          s.play(m.Create(finish));
          s.play(m.GrowFromEdge(secondBar, m.LEFT, { rateFunc: m.linear }));
        },
      ),

      paragraph`after the move, the engine draws still frames until the next say; a move with no animation is such a hold.`(
        { sources: [CHAPTER] },
      ),
      say`After the move, the engine holds the picture and draws still frames until the next say. A move with no animation runs as a hold.`,
      show`an amber clock marker on the grid steps from the end tick of the move to the word tick of the next say, under a short green narration piece, one still frame at a time, and a teal film-strip frame drops under each tick that the marker passes``25%`(
        (s) => {
          s.play(
            ...[shortBar, longBar, secondBar, ...shares, startTick, finish].map((o) => m.FadeOut(o)),
            m.FadeIn(marker),
            m.FadeIn(nextSpeech),
            m.FadeIn(nextSpeechTick),
          );
          for (const still of stills) {
            s.play(marker.animate.shift([STEP, 0]), m.FadeIn(still));
          }
        },
      ),
    ];
  },
});
