// Each move states its timing (#397): a share of its say, or seconds. Its parts split that
// length, and the longer one wins: the picture holds, or the narration waits.
import { expect, test } from "vitest";

import {
  checkChapter,
  AulaChapter,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  AulaThumbnail,
  videoRun,
} from "../src/index.ts";
import type { ChapterRun, TimelineItem } from "../src/engine.ts";
import type { Rule } from "../src/rules.ts";
import {
  chapterNarration,
  FPS,
  type Narration,
  type SceneLayer,
  readScene,
  type ScriptCue,
  type TimedMove,
  type SceneFile,
  stackHost,
  videoText,
} from "aula-engine";
import { KIND, LAYER } from "./scene.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { narrationScript, pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    noticeColor: "#888888",
    headingSize: 52,
    kickerSize: 20,
    noticeSize: 16,
  },
};

/** A fake narration of `cues` at 1000 samples a second: each word takes 0.3 s. */
function narrate(cues: readonly ScriptCue[]) {
  const spoken = cues.map((cue) => ({
    samples: cue.words.length * 300,
    words: Uint32Array.from(cue.words, (_, i) => i * 300),
  }));
  return chapterNarration(tested, cues, spoken, 1000);
}

/** A one-chapter project with these timeline, drawn on a fake narration, and the clock of each of
 * its moves, as a rule sees it (`timedMove`). */
async function draw(timeline: () => TimelineItem[]) {
  const moves: TimedMove[] = [];
  const clock: Rule = {
    summary: "A move reports its clock.",
    options: {},
    create: () => ({ timedMove: (move) => moves.push(move) }),
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "sync",
      music: false,
      title: say`Sync`,
      theme: { ...theme, rules: { clock } },
      chapters: [
        lazy(AulaChapter({ id: "sync", heading: say`Sync`, metaphor: "a clock", ambientMotion: "off", timeline })),
      ],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = narrate(narrationScript("en", videoText(project, [read.value], stackHost(tested)))[1] ?? []);
  return { project, narration, run: renderChapter(project, 1, { narration }), moves };
}

/** Whether a segment of this kind is an animation. */
const animated = (kind: number) => kind === KIND.TRANSFORM || kind === KIND.MORPH;

/** The ends of the two parts of the move of `twoPlays`, in seconds, from its scene: the circle
 * appears when the first part ends, and its growth (a segment of the animation) ends with the
 * second part, where the segment after it starts. */
function partEnds(scene: SceneFile): number[] {
  // The circle: of the layers that an animation draws, the one that shows last.
  const circle = readScene(tested, scene)
    .layers.filter((l) => l.segments.some((s) => animated(s.kind)))
    .reduce<SceneLayer | undefined | null>((last, l) => (last == null || l.start > last.start ? l : last), undefined);
  if (circle == null) throw new Error("no layer grows");
  const grows = circle.segments.findIndex((s) => animated(s.kind));
  const last = circle.segments[grows + 1]?.from ?? 0;
  return [circle.start, last + 1 / FPS];
}

/** The ends of the parts of a move with two plays on its say (20 words, 6 s on the fake
 * narration), the second of its start, and the draw. `item` makes the show of the move. */
/** The samples that the narration of `run` waits right before word `text` of its second cue: how
 * much later the word comes, less how much later the word before it comes. */
function waitedAt(run: ChapterRun | undefined | null, narration: Narration, text: string): number {
  const words = narration.cues[1]?.words ?? [];
  const delayed = run?.timeline.narration.cues[1]?.words ?? [];
  const i = words.findIndex((w) => w.text === text);
  const shift = (k: number): number => (delayed[k]?.startFrame ?? 0) - (words[k]?.startFrame ?? 0);
  return shift(i) - (i > 0 ? shift(i - 1) : 0);
}

async function twoPlays(item: (move: (s: m.Scene) => void) => TimelineItem, runTime?: number | null | undefined) {
  let start = 0;
  const move = (s: m.Scene) => {
    start = s.time;
    s.play(m.FadeIn(m.Square()));
    s.play(m.GrowFromCenter(m.Circle().shift([2, 0])), runTime == null ? {} : { runTime });
  };
  const drawn = await draw(() => [
    paragraph({}, {}),
    say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
    item(move),
    say`They stay.`,
  ]);
  if (drawn.run.value?.scene == null) throw new Error("the chapter did not draw");
  const ends = partEnds(drawn.run.value.scene);
  return { ...drawn, ends, start, say: 6 };
}

test("a move takes its share of its say, its parts split it, and the picture holds to the next say", async () => {
  await using _opened = await videoRun(await pageEngine());
  const {
    run,
    narration,
    ends,
    start,
    say: length,
  } = await twoPlays((move) => show`a square, then a circle``25%`(move));
  expect(waitedAt(run.value, narration, "They")).toBe(0);
  expect(run.diagnostics).toEqual([]);
  // A quarter of 6 s is 1.5 s, in two equal parts.
  expect(Math.abs((ends[1] ?? 0) - start - length / 4)).toBeLessThan(0.1);
  expect(Math.abs((ends[0] ?? 0) - start - length / 8)).toBeLessThan(0.1);
});

test("a share of its say scales with the say, and seconds do not", async () => {
  await using _opened = await videoRun(await pageEngine());
  const shared = await twoPlays((move) => show`a square, then a circle``50%`(move));
  expect(Math.abs((shared.ends[1] ?? 0) - shared.start - shared.say / 2)).toBeLessThan(0.1);
  const timed = await twoPlays((move) => show`a square, then a circle``1.5s`(move));
  expect(Math.abs((timed.ends[1] ?? 0) - timed.start - 1.5)).toBeLessThan(0.1);
  expect(Math.abs((timed.ends[0] ?? 0) - timed.start - 0.75)).toBeLessThan(0.1);
});

test("the parts of a move split it by their Manim lengths (#398)", async () => {
  await using _opened = await videoRun(await pageEngine());
  // A play of 1 s and a play of 2 s in 1.5 s: 0.5 s and 1 s.
  const { ends, start } = await twoPlays((move) => show`a square, then a circle``1.5s`(move), 2);
  expect(Math.abs((ends[0] ?? 0) - start - 0.5)).toBeLessThan(0.1);
  expect(Math.abs((ends[1] ?? 0) - start - 1.5)).toBeLessThan(0.1);
  // When the Manim lengths add up to the seconds of the move, each run time is in seconds.
  const exact = await twoPlays((move) => show`a square, then a circle``3s`(move), 2);
  expect(Math.abs((exact.ends[0] ?? 0) - exact.start - 1)).toBeLessThan(0.1);
  expect(Math.abs((exact.ends[1] ?? 0) - exact.start - 3)).toBeLessThan(0.1);
});

/** The diagnostics of reading a chapter with `timeline`. */
async function readTimeline(timeline: () => TimelineItem[]) {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "sync",
      music: false,
      title: say`Sync`,
      theme,
      chapters: [
        lazy(AulaChapter({ id: "sync", heading: say`Sync`, metaphor: "a clock", ambientMotion: "off", timeline })),
      ],
    }),
  );
  return readChapter(project, 1, {}).diagnostics;
}

test("a move with no timing, or a wrong one, stops at its item", async () => {
  await using _opened = await videoRun(await pageEngine());
  const fix = "add a share of the say (`25%`) or seconds (`3s`) after the note; see How long a move takes";
  const line = new Error().stack?.match(/sync\.test\.ts:(\d+)/)?.[1];
  // @ts-expect-error -- `show`note`` with no timing is not an item.
  const none = await readTimeline(() => [paragraph({}, {}), say`A square.`, show`a square`]);
  expect(none.map((d) => [d.message, d.hint, d.location?.line])).toEqual([
    ["show: the move has no timing", fix, Number(line) + 2],
  ]);
  // The form of #374, a function right after the note: a type error, and the same error.
  // @ts-expect-error -- a function is not a timing.
  const old = await readTimeline(() => [paragraph({}, {}), say`A square.`, show`a square`(() => {})]);
  expect(old.map((d) => d.message)).toEqual(["show: the move has no timing"]);
  for (const [item, text] of [
    [() => show`a square``fast`, "fast"],
    [() => show`a square``25`, "25"],
    [() => show`a square``150%`, "150%"],
    [() => show`a square``0s`, "0s"],
    [() => show`a square`` 25%`, " 25%"],
  ] as const) {
    const wrong = await readTimeline(() => [paragraph({}, {}), say`A square.`, item()]);
    expect(wrong.map((d) => [d.message, d.hint])).toEqual([[`show: \`${text}\` is not a timing`, fix]]);
  }
});

test("a move longer than its say makes the narration wait, and its clock gives the wait", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { run, narration, moves } = await draw(() => [
    paragraph({}, {}),
    say`A slow build.`,
    show`the square builds slowly``6s`((s) => {
      s.play(m.Create(m.Square()));
      s.wait();
      s.play(m.FadeIn(m.Circle()));
    }),
    say`Then it stays.`,
  ]);
  expect(waitedAt(run.value, narration, "Then")).toBeGreaterThan(0);
  // The core has no style rule: no finding. The wait is a fact of the move (narration-waits of
  // @beff/aula-method reads it).
  expect(run.diagnostics).toEqual([]);
  expect(moves).toHaveLength(1);
  expect(moves[0]?.narrationWaits).toBeGreaterThan(1);
  expect(moves[0]?.place.line).toBeGreaterThan(0);
});

/** The clock of the move of a draw of a fade of 0.3 s on a say of 6 s; `item` makes its show:
 * its seconds, its Manim length and whether each play is at the floor of 0.5 s. */
const fade = async (item: (move: (s: m.Scene) => void) => TimelineItem) =>
  (
    await draw(() => [
      paragraph({}, {}),
      say`A square fades in on the left, and then a circle grows beside it on the right of the screen.`,
      item((s) => s.play(m.FadeIn(m.Square(), { runTime: 0.3 }))),
      say`It stays.`,
    ])
  ).moves.map((move) => [Number(move.seconds.toFixed(1)), move.manim, move.atFloor]);

test("the clock of a move gives its seconds and its Manim length (slow-move of @beff/aula-method)", async () => {
  await using _opened = await videoRun(await pageEngine());
  // A quarter of 6 s is 1.5 s, for a fade of 0.3 s.
  expect(await fade((move) => show`a square``25%`(move))).toEqual([[1.5, 0.3, false]]);
  // 10% is 0.6 s.
  expect(await fade((move) => show`a square``10%`(move))).toEqual([[0.6, 0.3, false]]);
  // Two parts of 0.75 s for animations of 1 s.
  expect((await twoPlays((move) => show`a square, then a circle``25%`(move))).moves.map((move) => move.manim)).toEqual([
    2,
  ]);
});

/** The first finding of `check` on a chapter with `move` as its one move. */
async function first(move: (s: m.Scene) => void): Promise<string | null | undefined> {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "sync",
      music: false,
      title: say`Sync`,
      theme,
      chapters: [
        lazy(
          AulaChapter({
            id: "sync",
            heading: say`Sync`,
            metaphor: "a clock",
            ambientMotion: "off",
            timeline: () => [paragraph({}, {}), say`A square.`, show`a square``25%`(move)],
          }),
        ),
      ],
    }),
  );
  return checkChapter(project, 1, {}).diagnostics[0]?.message;
}

test("a move reads and fades an object that has an updater", async () => {
  await using _opened = await videoRun(await pageEngine());
  expect(
    await first((s) => {
      const x = m.ValueTracker(0);
      const dot = m.Dot().addUpdater((d) => d.setX(x.getValue()));
      s.add(dot);
      s.play(x.animate.setValue(1));
      expect(dot.getX()).toBe(1);
      s.play(m.FadeOut(dot), m.FadeIn(m.Square()));
    }),
  ).toBeUndefined();
});

test("a runTime of a play and the seconds of a wait in a move are numbers above 0", async () => {
  await using _opened = await videoRun(await pageEngine());
  expect(await first((s) => s.play(m.FadeIn(m.Square()), { runTime: 2 }))).toBeUndefined();
  expect(
    await first((s) => {
      s.add(m.Dot());
      s.wait(0.5);
    }),
  ).toBeUndefined();
  expect(
    await first((s) => {
      s.add(m.Dot());
      s.wait();
    }),
  ).toBeUndefined();
  expect(await first((s) => s.play(m.FadeIn(m.Square()), { runTime: Number.NaN }))).toBe(
    "s.play: runTime must be a number above 0",
  );
  expect(await first((s) => s.wait(0))).toBe("s.wait: duration must be a number above 0");
  // The error is at the line of the call.
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "sync",
      music: false,
      title: say`Sync`,
      theme,
      chapters: [
        lazy(
          AulaChapter({
            id: "sync",
            heading: say`Sync`,
            metaphor: "a clock",
            ambientMotion: "off",
            timeline: () => [
              paragraph({}, {}),
              say`A square.`,
              show`a square``25%`((s) => {
                s.play(m.FadeIn(m.Square()), { runTime: -1 });
              }),
            ],
          }),
        ),
      ],
    }),
  );
  const line = Number(new Error().stack?.match(/sync\.test\.ts:(\d+)/)?.[1]) - 8;
  const found = checkChapter(project, 1, {}).diagnostics[0];
  expect([found?.message, found?.location?.line]).toEqual(["s.play: runTime must be a number above 0", line]);
});

test("a rope with alwaysRedraw fades in the second part of a move with no diagnostics", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { project, run } = await draw(() => {
    const a = m.Dot([-1, 0]);
    const b = m.Dot([1, 0]);
    const rope = m.alwaysRedraw(() => m.Line(a.getCenter(), b.getCenter()));
    return [
      paragraph({}, {}),
      say`Two dots are tied by a rope that follows them as they move apart on the screen.`,
      show`the left dot shifts and the rope fades``50%`((s) => {
        s.add(a, b, rope);
        s.play(a.animate.shift(m.UP));
        s.play(m.FadeOut(rope));
      }),
    ];
  });
  expect(run.diagnostics).toEqual([]);
  expect(checkChapter(project, 1, {}).diagnostics).toEqual([]);
});

test("an object that the make function of alwaysRedraw made is freed after its frame", async () => {
  await using _opened = await videoRun(await pageEngine());
  let made: m.Mobject | undefined | null;
  const { run } = await draw(() => {
    const ring = m.alwaysRedraw(() => {
      made = m.Circle();
      return made;
    });
    return [
      paragraph({}, {}),
      say`A ring is drawn again on each frame, and a copy of an old frame comes back.`,
      show`the ring and an old frame``25%`((s) => {
        s.add(ring);
        s.wait();
        if (made != null) s.add(made);
      }),
    ];
  });
  expect(run.diagnostics.map((d) => d.message)).toEqual([
    "Mobject: the make function of alwaysRedraw made this object for one step, and the engine freed it after that step",
  ]);
});

test("an updater that becomes a group of the same shape moves its dot during a move", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { run } = await draw(() => [
    paragraph({}, {}),
    say`A redrawn group moves across the whole move without freezing.`,
    show`fade in a label while holder redraws``25%`((s) => {
      const x = m.ValueTracker(0);
      const holder = m.VGroup(m.Dot(m.ORIGIN, { radius: 0.1, color: m.YELLOW })).addUpdater((g) => {
        g.become(m.VGroup(m.Dot(m.ORIGIN, { radius: 0.1, color: m.YELLOW }).moveTo([x.getValue(), 0])));
      });
      s.add(holder);
      s.play(m.FadeIn(m.Text("label")), x.animate.setValue(1));
    }),
  ]);

  expect(run.diagnostics).toEqual([]);
  // `become` keeps the dot of the holder (#901 step 5): one layer (not one for each frame), whose
  // place moves through the move.
  const { layers } = readScene(tested, run.value?.scene ?? { bytes: new Uint8Array(), pictures: [] });
  const dots = layers.filter(
    (l) => (l.flags & LAYER.FIXED_IN_FRAME) === 0 && l.segments.some((s) => s.kind === KIND.KEYS),
  );
  expect(dots).toHaveLength(1);
  const end = Math.max(...layers.map((l) => l.stop));
  expect(dots[0]?.stop).toBe(end);
  const places = dots[0]?.segments.flatMap((s) => s.keys.map((key) => key.x)) ?? [];
  expect(new Set(places).size).toBeGreaterThan(1);
});
