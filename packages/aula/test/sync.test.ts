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
  narrationScript,
  type SceneLayer,
  readScene,
  type ScriptCue,
  type TimedMove,
  type SceneFile,
} from "aula-engine";
import { KIND, LAYER, SLOT } from "./scene.ts";
import { resolvedVideo, lazy } from "./test-inputs.ts";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const theme: m.ThemePart = {
  picture: {
    background: "#000000",
    heading: "#FFFFFF",
    accent: "#FFFF00",
    docked: "#888888",
    headingSize: 52,
    kickerSize: 20,
    dockedSize: 24,
    numberSize: 16,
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
      chapters: [lazy(AulaChapter({ id: "sync", heading: say`Sync`, metaphor: "a clock", camera: "off", timeline }))],
    }),
  );
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = narrate(narrationScript(tested, project, [read.value])[1] ?? []);
  return { project, narration, run: renderChapter(project, 1, { voice: "aula/george", narration }), moves };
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
  return [circle.start / FPS, (last + 1) / FPS];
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
  if (drawn.run.value == null) throw new Error("the chapter did not draw");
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
      chapters: [lazy(AulaChapter({ id: "sync", heading: say`Sync`, metaphor: "a clock", camera: "off", timeline }))],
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
    ["video sync, chapter 1: show: the move has no timing", fix, Number(line) + 2],
  ]);
  // The form of #374, a function right after the note: a type error, and the same error.
  // @ts-expect-error -- a function is not a timing.
  const old = await readTimeline(() => [paragraph({}, {}), say`A square.`, show`a square`(() => {})]);
  expect(old.map((d) => d.message)).toEqual(["video sync, chapter 1: show: the move has no timing"]);
  for (const [item, text] of [
    [() => show`a square``fast`, "fast"],
    [() => show`a square``25`, "25"],
    [() => show`a square``150%`, "150%"],
    [() => show`a square``0s`, "0s"],
    [() => show`a square`` 25%`, " 25%"],
  ] as const) {
    const wrong = await readTimeline(() => [paragraph({}, {}), say`A square.`, item()]);
    expect(wrong.map((d) => [d.message, d.hint])).toEqual([
      [`video sync, chapter 1: show: \`${text}\` is not a timing`, fix],
    ]);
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
            camera: "off",
            timeline: () => [paragraph({}, {}), say`A square.`, show`a square``25%`(move)],
          }),
        ),
      ],
    }),
  );
  return checkChapter(project, 1, {}).diagnostics[0]?.message;
}

/** A dot that runs on the real clock: its updater takes dt. */
const runner = () => m.Dot().addUpdater((d, dt) => d.shift([dt, 0]));

test("a move does not read an object on the real clock after its first part", async () => {
  await using _opened = await videoRun(await pageEngine());
  // Before the first part, the move reads it: the move starts now on both clocks.
  expect(
    await first((s) => {
      const dot = runner();
      s.add(dot);
      dot.getCenter();
      s.play(m.FadeIn(m.Square()));
    }),
  ).toBeUndefined();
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
            camera: "off",
            timeline: () => {
              const dot = runner();
              return [
                paragraph({}, {}),
                say`A square.`,
                show`a square, and the dot runs``25%`((s) => {
                  s.add(dot);
                  s.play(m.FadeIn(m.Square()));
                  dot.getCenter();
                }),
              ];
            },
          }),
        ),
      ],
    }),
  );
  const line = Number(new Error().stack?.match(/sync\.test\.ts:(\d+)/)?.[1]) - 9;
  const closedFix =
    "Animate a ValueTracker that its updater reads (for example a rate or an opacity), then `s.remove` the object. If the object does not move by itself in a hold, give it an updater without `dt`.";
  const found = checkChapter(project, 1, {}).diagnostics[0];
  expect([found?.message, found?.hint, found?.location?.line]).toEqual([
    "video sync, chapter 1: getCenter: this object runs on the real clock, so a move cannot read or change it after its first part",
    closedFix,
    line,
  ]);
  // On the clock of the move, it is not closed.
  expect(
    await first((s) => {
      const dot = m.Dot().addUpdater((d, dt) => d.shift([dt, 0]), { clock: "move" });
      s.add(dot);
      s.play(m.FadeIn(m.Square()));
      dot.getCenter();
    }),
  ).toBeUndefined();
  // An animation of it in a move is an error of the engine, with the same fix.
  const fadeProject = await resolvedVideo(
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
            camera: "off",
            timeline: () => {
              const dot = runner();
              return [
                paragraph({}, {}),
                say`A square.`,
                show`the dot fades``25%`((s) => {
                  s.add(dot);
                  s.play(m.FadeOut(dot));
                }),
              ];
            },
          }),
        ),
      ],
    }),
  );
  const faded = checkChapter(fadeProject, 1, {}).diagnostics[0];
  expect([faded?.message, faded?.hint]).toEqual([
    "video sync, chapter 1: s.play: this changes an object on the real clock in a move",
    closedFix,
  ]);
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
    "video sync, chapter 1: s.play: runTime must be a number above 0",
  );
  expect(await first((s) => s.wait(0))).toBe("video sync, chapter 1: s.wait: duration must be a number above 0");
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
            camera: "off",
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
  expect([found?.message, found?.location?.line]).toEqual([
    "video sync, chapter 1: s.play: runTime must be a number above 0",
    line,
  ]);
});

test("ambient real-clock stream flows through holds and reads animated ValueTrackers per frame", async () => {
  await using _opened = await videoRun(await pageEngine());
  const seenRates: number[] = [];
  const seenOpacities: number[] = [];
  const seenPhases: number[] = [];
  const { project, run } = await draw(() => {
    let rate: m.ValueTracker;
    let opacity: m.ValueTracker;
    let stream: m.Mobject;
    return [
      paragraph({}, {}),
      say`A stream starts slow and speeds up cleanly while the narrator speaks.`,
      show`stream appears and accelerates``25%`((s) => {
        rate = m.ValueTracker(1);
        opacity = m.ValueTracker(1);
        const phase = m.ValueTracker(0);
        const dots = Array.from({ length: 4 }, () => m.Dot(m.ORIGIN, { radius: 0.08, color: m.YELLOW }));
        stream = m.VGroup(...dots).addUpdater(
          (_, dt) => {
            const r = rate.getValue();
            const op = opacity.getValue();
            phase.incrementValue(r * dt);
            seenRates.push(r);
            seenOpacities.push(op);
            seenPhases.push(phase.getValue());
            dots.forEach((d, i) => {
              const t = (phase.getValue() + i / dots.length) % 1;
              d.moveTo([-2 + 4 * t, 0]);
              d.setFill(undefined, { opacity: op });
            });
          },
          { callUpdater: true },
        );
        s.add(stream);
        s.play(rate.animate({ rateFunc: m.linear }).setValue(4));
      }),
      say`Now the narration continues with no show row at all so the stream must keep flowing.`,
      say`Finally the stream fades out cleanly before the next picture arrives.`,
      show`stream fades out and leaves``25%`((s) => {
        s.play(opacity.animate({ rateFunc: m.linear }).setValue(0));
        s.remove(stream);
        s.add(m.Dot());
      }),
    ];
  });

  expect(run.diagnostics).toEqual([]);
  expect(run.value).toBeDefined();

  // First sample is from `callUpdater: true` (dt = 0) before the first move runs.
  // Subsequent frames include:
  // 1) 25% move accelerating rate 1 -> 4 (must ramp across intermediate values, not jump to 4)
  // 2) 75% hold + entire second say with no show (rate stays 4 and phase keeps advancing)
  // 3) 25% fade-out move ramping opacity 1 -> 0 (intermediate opacities, then stops after removal)
  const rampingRates = seenRates.filter((r) => r > 1.1 && r < 3.9);
  expect(rampingRates.length).toBeGreaterThan(10);
  const rampingOpacities = seenOpacities.filter((op) => op > 0.05 && op < 0.95);
  expect(rampingOpacities.length).toBeGreaterThan(10);
  // Stream flows at rate 4 through the hold and no-show say before fading out.
  const steadyCount = seenRates.filter((r) => Math.abs(r - 4) < 1e-9).length;
  expect(steadyCount).toBeGreaterThan(FPS * 3);
  // Phase increases on every frame after the initial callUpdater (dt = 0) sample.
  for (let i = 1; i < seenPhases.length; i++) {
    expect(seenPhases[i]).toBeGreaterThan(seenPhases[i - 1] ?? 0);
  }
  // After `s.remove(stream)`, the updater stopped running (no extra frames after opacity hits 0).
  const lastOpacity = seenOpacities.at(-1);
  expect(lastOpacity).toBeCloseTo(0, 6);
  expect(checkChapter(project, 1, {}).diagnostics).toEqual([]);
});

test("ambient real-clock stream fades while another object animates in the same move", async () => {
  await using _opened = await videoRun(await pageEngine());
  const seenRates: number[] = [];
  const seenOpacities: number[] = [];
  const { project, run } = await draw(() => {
    let rate: m.ValueTracker;
    let opacity: m.ValueTracker;
    let stream: m.Mobject;
    return [
      paragraph({}, {}),
      say`A stream starts slow and speeds up cleanly while the narrator speaks.`,
      show`stream appears and accelerates``25%`((s) => {
        rate = m.ValueTracker(1);
        opacity = m.ValueTracker(1);
        const phase = m.ValueTracker(0);
        const dots = Array.from({ length: 4 }, () => m.Dot(m.ORIGIN, { radius: 0.08, color: m.YELLOW }));
        stream = m.VGroup(...dots).addUpdater(
          (_, dt) => {
            const r = rate.getValue();
            const op = opacity.getValue();
            phase.incrementValue(r * dt);
            seenRates.push(r);
            seenOpacities.push(op);
            dots.forEach((d, i) => {
              const t = (phase.getValue() + i / dots.length) % 1;
              d.moveTo([-2 + 4 * t, 0]);
              d.setFill(undefined, { opacity: op });
            });
          },
          { callUpdater: true },
        );
        s.add(stream);
        s.play(rate.animate({ rateFunc: m.linear }).setValue(4));
      }),
      say`Now the narration continues with no show row at all so the stream must keep flowing.`,
      say`Finally the valve closes and the stream fades out cleanly before the next picture arrives.`,
      show`valve closes and stream fades``25%`((s) => {
        s.play(m.Create(m.Circle()));
        s.play(rate.animate({ rateFunc: m.linear }).setValue(0), opacity.animate({ rateFunc: m.linear }).setValue(0));
        s.remove(stream);
      }),
    ];
  });

  expect(run.diagnostics).toEqual([]);
  expect(run.value).toBeDefined();
  const rampingRates = seenRates.filter((r) => r > 1.1 && r < 3.9);
  expect(rampingRates.length).toBeGreaterThan(10);
  const firstFour = seenRates.findIndex((r) => Math.abs(r - 4) < 1e-9);
  const afterFour = firstFour >= 0 ? seenRates.slice(firstFour) : seenRates;
  const rampingDown = afterFour.filter((r) => r > 0.05 && r < 3.95);
  expect(rampingDown.length).toBeGreaterThan(10);
  const rampingOpacities = seenOpacities.filter((op) => op > 0.05 && op < 0.95);
  expect(rampingOpacities.length).toBeGreaterThan(10);
  expect(checkChapter(project, 1, {}).diagnostics).toEqual([]);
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
    "video sync, chapter 1: Mobject: the make function of alwaysRedraw made this object for one frame, and the engine freed it after that frame",
  ]);
});

test("a real-clock updater that becomes a group of the same shape moves its dot during a move", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { run } = await draw(() => [
    paragraph({}, {}),
    say`A redrawn real clock group moves across the whole move without freezing.`,
    show`fade in a label while holder redraws``25%`((s) => {
      let tick = 0;
      const holder = m.VGroup(m.Dot(m.ORIGIN, { radius: 0.1, color: m.YELLOW })).addUpdater((g, dt) => {
        tick += dt;
        g.become(m.VGroup(m.Dot(m.ORIGIN, { radius: 0.1, color: m.YELLOW }).moveTo([tick, 0])));
      });
      s.add(holder);
      s.play(m.FadeIn(m.Text("label")));
    }),
  ]);

  expect(run.diagnostics).toEqual([]);
  // `become` keeps the dot of the holder (#901 step 5): one layer (not one for each frame), whose
  // place moves through the move and the hold (not frozen for the move).
  const { layers } = readScene(tested, run.value?.scene ?? { bytes: new Uint8Array(), pictures: [] });
  const dots = layers.filter((l) => (l.flags & LAYER.CHROME) === 0 && l.segments.some((s) => s.kind === KIND.RAW));
  expect(dots).toHaveLength(1);
  const end = Math.max(...layers.map((l) => l.stop));
  expect(dots[0]?.stop).toBe(end);
  const places = dots[0]?.segments.flatMap((s) => s.tracks[SLOT.POSITION] ?? []) ?? [];
  expect(places.length).toBeGreaterThan(1);
});
