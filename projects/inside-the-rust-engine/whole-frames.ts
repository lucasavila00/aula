import { defineChapter, m, say, show } from "@beff/aula";

import { paragraph } from "@beff/aula-method";

import { AUDIO, GREY, PIC, VALUE, frameGrid, label, wordTick } from "./parts.ts";

const CHAPTER = "crates/aula-engine/src/chapter.rs";
const NARRATION = "crates/aula-engine/src/narration.rs";
const LOTTIE = "crates/aula-lottie/src/lottie.rs";

/** The run time of a bar: its outline, before it fills. */
const outline = (b: m.Mobject): m.Mobject =>
  m.Rectangle({ width: b.width, height: b.height }).setStroke(VALUE, { width: 2.5 }).moveTo(b.getCenter());

export default defineChapter({
  heading: "Whole frames",
  metaphor:
    "the frame grid: a ruler of grey ticks, one tick for each frame, under the green narration strip with its white word ticks.",
  rows: () => {
    // The frame grid: 21 ticks, 0.6 units apart, on the base line at y = -0.6.
    const STEP = 0.6;
    const Y = -0.6;
    const grid = frameGrid(-6, STEP, 21, Y);
    const x = grid.x;
    const framesName = label("frames", GREY, 20).nextTo(grid.base, m.DOWN, { buff: 0.2 }).alignTo(grid.base, m.LEFT);

    // The narration strip and its word ticks, which fall between frame ticks.
    const STRIP_Y = 0.35;
    /** The first frame tick of the second chapter. */
    const SPLIT = 10;
    const stripPart = (x0: number, x1: number): m.Mobject =>
      m
        .Rectangle({ width: x1 - x0, height: 0.5 })
        .setStroke(AUDIO, { width: 2 })
        .setFill(AUDIO, { opacity: 0.3 })
        .moveTo([(x0 + x1) / 2, STRIP_Y + 0.25]);
    const stripLeft = stripPart(-6, x(SPLIT));
    const stripRight = stripPart(x(SPLIT), 6);
    /** The strip as one piece, until the chapters split it. */
    const strip = stripPart(-6, 6);
    const stripName = label("narration", AUDIO, 20).nextTo(strip, m.UP, { buff: 0.15 }).alignTo(strip, m.LEFT);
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
    const rightBase = m.Line([x(SPLIT), Y], [x(20), Y]).setStroke(GREY, { width: 2 });
    const boundary = m.Line([x(SPLIT), Y], [x(SPLIT), STRIP_Y + 0.5 + DROP]).setStroke(GREY, { width: 3 });
    const right = m.VGroup(
      rightBase,
      ...grid.ticks.slice(SPLIT),
      ...words.filter((w) => w.tick >= SPLIT).map((w) => w.mob),
      stripRight,
    );
    const leftBase = m.Line([x(0), Y], [x(SPLIT), Y]).setStroke(GREY, { width: 2 });
    /** The first chapter's last tick: its end, after its tick at SPLIT goes with the second chapter. */
    const leftEnd = m.Line([x(SPLIT), Y], [x(SPLIT), Y + 0.3]).setStroke(GREY, { width: 2.5 });
    /** The "0" beside the first tick of each chapter (the second one after it drops). */
    const zeros = [x(0), x(SPLIT)].map((at, k) =>
      label("0", GREY, 20).moveTo([at + 0.15, Y + 0.5 - (k === 1 ? DROP : 0)]),
    );
    /** The end of each chapter's narration, on a frame tick (the second one after it drops). */
    const ends = [x(SPLIT), x(20)].map((at, k) =>
      m
        .Line([at, Y], [at, STRIP_Y + 0.5])
        .setStroke(AUDIO, { width: 5 })
        .shift([0, k === 1 ? -DROP : 0]),
    );
    /** The first chapter's grid at full width again, for the plays of paragraph 3. */
    const regrid = frameGrid(-6, STEP, 21, Y);

    // Paragraph 3: two amber bars from the same tick, and the clock marker.
    const START = 2;
    const bar = (y: number, to: number): m.Mobject =>
      m
        .Rectangle({ width: x(to) - x(START), height: 0.3 })
        .setStroke(VALUE, { width: 0 })
        .setFill(VALUE, { opacity: 0.85 })
        .moveTo([(x(START) + x(to)) / 2, y]);
    const SHORT_END = 6;
    const LONG_END = 13;
    const shortBar = bar(0.2, SHORT_END);
    const longBar = bar(0.75, LONG_END);
    const shortOutline = outline(shortBar);
    const longOutline = outline(longBar);
    const startTick = m.Line([x(START), Y], [x(START), 1.05]).setStroke(VALUE, { width: 2.5 });
    const finish = m.Line([x(LONG_END), Y], [x(LONG_END), 1.05]).setStroke(VALUE, { width: 4 });
    const NEXT_WORD = 18;
    const nextWord = wordTick(x(NEXT_WORD), Y + 0.35, 0.5);
    /** A short piece of narration above the next word: its tick marks a word start. */
    const nextSpeech = m
      .Rectangle({ width: 3 * STEP, height: 0.5 })
      .setStroke(AUDIO, { width: 2 })
      .setFill(AUDIO, { opacity: 0.3 })
      .moveTo([x(NEXT_WORD) + STEP / 2, STRIP_Y + 0.25]);
    const nextSpeechTick = wordTick(x(NEXT_WORD), STRIP_Y + 0.05, 0.4);
    const marker = m
      .Triangle()
      .scale(0.16)
      .rotate(m.PI)
      .setStroke(VALUE, { width: 0 })
      .setFill(VALUE, { opacity: 1 })
      .moveTo([x(LONG_END), Y + 0.5]);
    const stills = Array.from({ length: NEXT_WORD - LONG_END }, (_, k) => {
      const center: m.Point = [x(LONG_END + k) + STEP / 2, Y - 0.45];
      const edge = m.Rectangle({ width: 0.42, height: 0.3 }).setStroke(GREY, { width: 2 }).moveTo(center);
      const box = m
        .Rectangle({ width: 0.22, height: 0.13 })
        .setStroke(PIC, { width: 1.5 })
        .setFill(PIC, { opacity: 0.35 })
        .moveTo(center);
      return m.VGroup(edge, box);
    });

    return [
      paragraph`the clock counts whole frames, and each word time from the narration snaps to the nearest frame.`({
        sources: [CHAPTER, NARRATION, LOTTIE],
      }),
      say`The engine's clock does not count seconds. It counts whole frames, fifteen each second.`,
      show`a frame grid of grey ticks grows from left to right across the frame`((s) => {
        s.play(m.Create(grid.base), { runTime: 0.8 });
        s.play(
          m.LaggedStart(...grid.ticks.map((t) => m.GrowFromEdge(t, m.DOWN)), { lagRatio: 0.15 }),
          m.FadeIn(framesName),
          {
            runTime: 1.6,
          },
        );
      }),
      say`The narration gives each word its start as an audio sample.`,
      show`a green narration strip appears above the grid, with white word ticks that fall between the frame ticks`(
        (s) => {
          s.play(m.FadeIn(strip), m.FadeIn(stripName), { runTime: 0.7 });
          s.play(
            m.LaggedStart(...words.map((w) => m.FadeIn(w.mob, { shift: m.mul(m.DOWN, 0.15) })), { lagRatio: 0.2 }),
            {
              runTime: 1.2,
            },
          );
        },
      ),
      say`The engine divides by the sample rate, multiplies by the frames per second, and rounds to the nearest frame.`,
      show`each white word tick slides down onto its nearest grey frame tick`((s) => {
        s.play(m.LaggedStart(...words.map((w) => w.mob.animate.moveTo([x(w.tick), Y + 0.2])), { lagRatio: 0.25 }), {
          runTime: 2.2,
        });
      }),

      paragraph`each chapter has its own narration from sample zero, so its clock starts at frame zero and it ends on a whole frame.`(
        {
          sources: [CHAPTER, NARRATION],
        },
      ),
      say`Each chapter has its own narration, from sample zero. So its clock starts at frame zero.`,
      show`the strip and the grid part at a grey boundary line into two chapters, each with its own narration strip and frame grid; the second drops below the first, and each starts at a tick marked 0`(
        (s) => {
          s.remove(grid.base);
          s.remove(strip);
          s.add(stripLeft, stripRight);
          s.add(leftBase, rightBase, leftEnd);
          // The second chapter drops below the first, with its own frame zero at the boundary line.
          s.play(right.animate.shift([0, -DROP]), { runTime: 1.2 });
          boundary.shift([0, -DROP]);
          s.play(m.Create(boundary), ...zeros.map((z) => m.FadeIn(z)), { runTime: 0.7 });
        },
      ),
      say`A chapter lasts as long as its narration, rounded to the nearest frame, and its words still sit on frame ticks.`,
      show`the end of each chapter's green strip sits on a grey frame tick, and each end lights up green`((s) => {
        s.play(...ends.map((e) => m.Create(e)), { runTime: 1.4 });
      }),

      paragraph`a play gives each animation a whole number of frames, and lasts as long as the longest.`({
        sources: [CHAPTER],
      }),
      say`When a move plays animations together, each gets its run time in whole frames, at least one.`,
      show`the narration strips and the second chapter leave, and the first chapter's grid grows back to full width; two amber bars start on the same tick, a short one and a long one`(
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
            { runTime: 0.7 },
          );
          s.remove(...grid.ticks.slice(0, SPLIT));
          s.add(...regrid.ticks.slice(0, SPLIT));
          s.play(m.Create(regrid.base), ...regrid.ticks.slice(SPLIT).map((t) => m.FadeIn(t)), { runTime: 0.6 });
          s.play(m.Create(startTick), { runTime: 0.5 });
          s.play(m.GrowFromEdge(shortOutline, m.LEFT), m.GrowFromEdge(longOutline, m.LEFT), { runTime: 1.2 });
        },
      ),
      say`The play lasts as long as the longest. The short one holds its end state, and finish runs for all of them on the last frame.`,
      show`the short bar ends and stays full while the long bar keeps growing, then both get a finish tick on the last frame`(
        (s) => {
          // The fills run at one speed: the short bar is full after 4 frames, the long one after 11.
          s.play(
            m.AnimationGroup(
              m.GrowFromEdge(shortBar, m.LEFT, { runTime: 1.1, rateFunc: m.linear }),
              m.GrowFromEdge(longBar, m.LEFT, { runTime: 3.0, rateFunc: m.linear }),
            ),
          );
          s.play(m.Create(finish), { runTime: 0.6 });
        },
      ),
      say`If a word comes later than the clock, the engine draws still frames until that word.`,
      show`an amber clock marker on the grid steps across the gap to the next word tick, under a short green narration piece, one still frame at a time`(
        (s) => {
          s.play(
            ...[shortBar, longBar, shortOutline, longOutline, startTick].map((o) => m.FadeOut(o)),
            m.FadeIn(marker),
            m.FadeIn(nextWord),
            m.FadeIn(nextSpeech),
            m.FadeIn(nextSpeechTick),
            {
              runTime: 0.7,
            },
          );
          s.play(m.FadeOut(finish), { runTime: 0.3 });
          for (const still of stills) {
            s.play(marker.animate.shift([STEP, 0]), m.FadeIn(still), { runTime: 0.45 });
          }
        },
      ),
    ];
  },
});
