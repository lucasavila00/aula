// The hard limits of the engine (#867): a scene one step over a limit gets the error of the
// limit at the author's call, with its fix, and not a wasm trap. A scene at the limit draws.
import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "../src/index.ts";
import type { TimelineItem } from "../src/index.ts";
import { chapterNarration, narrationScript } from "aula-engine";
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

/** The line of this file that calls `here`. */
function here(): number {
  const frame = new Error().stack?.split("\n").find((l, i) => i > 1 && l.includes("limits.test.ts"));
  return Number(frame?.match(/:(\d+):\d+\)?$/)?.[1]);
}

/** The first error of a one-chapter project with `timeline`, read and drawn as `aula preview` does,
 * on a narration where each cue lasts `seconds`: its message, its fix and its line in this
 * file. Undefined when the chapter draws. */
async function firstError(timeline: () => TimelineItem[], seconds: number) {
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "limits",
      music: false,
      title: say`Limits`,
      theme,
      chapters: [
        lazy(AulaChapter({ id: "limits", heading: say`Limits`, metaphor: "a wall", camera: "off", timeline })),
      ],
    }),
  );
  const read = readChapter(project, 1, {});
  const errors = read.diagnostics.filter((d) => d.severity === "error");
  if (read.value == null || errors.length > 0) return described(errors[0]);
  const cues = narrationScript(tested, project, [read.value])[1] ?? [];
  const spoken = cues.map((cue) => ({
    samples: seconds * 1000,
    words: Uint32Array.from(cue.words, (_, i) => Math.round((i * seconds * 1000) / Math.max(cue.words.length, 1))),
  }));
  const run = renderChapter(project, 1, {
    voice: "aula/george",
    narration: chapterNarration(tested, cues, spoken, 1000),
  });
  return described(run.diagnostics.find((d) => d.severity === "error"));
}

const described = (
  d:
    | {
        message: string;
        hint?: string | null | undefined;
        location?: { file: string; line: number } | null | undefined;
      }
    | undefined
    | null,
) =>
  d == null
    ? undefined
    : { message: d.message, hint: d.hint, line: d.location?.file.endsWith("limits.test.ts") ? d.location.line : -1 };

/** One paragraph whose move runs `move`. */
const moving = (move: (s: m.Scene) => void): TimelineItem[] => [
  paragraph({}, {}),
  say`It moves.`,
  show`it moves``100%`(move),
];

/** A chain of `levels` groups: each group holds the group before it and a dot. */
function chain(levels: number): m.Mobject {
  let group = m.VGroup(m.Dot());
  for (let i = 1; i < levels; i++) group = m.VGroup(group, m.Dot());
  return group;
}

const GROUP_FIX =
  "add the objects to one group as a flat list; do not put the group in a new group at each step of a loop";

test("a group nested 500 levels deep draws, and one more level is an error at the call", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await firstError(() => moving((s) => s.play(m.FadeIn(chain(500)))), 1)).toBeUndefined();
  let line = 0;
  const made = await firstError(() => {
    const deep = chain(500);
    line = here() + 1;
    const deeper = m.VGroup(deep, m.Dot());
    return moving((s) => s.play(m.FadeIn(deeper)));
  }, 1);
  expect(made).toEqual({
    message: "video limits, chapter 1: this VGroup is nested 501 levels deep; the limit is 500",
    hint: GROUP_FIX,
    line,
  });
  const added = await firstError(() => {
    const outer = m.VGroup();
    line = here() + 1;
    outer.add(chain(500));
    return moving((s) => s.play(m.FadeIn(outer)));
  }, 1);
  expect(added).toEqual({
    message: "video limits, chapter 1: this VGroup is nested 501 levels deep; the limit is 500",
    hint: GROUP_FIX,
    line,
  });
});

/** Animations nested `levels` deep: a `Succession` in an `AnimationGroup` in a `Succession`,
 * with one `FadeIn` at each level. */
function nested(levels: number): m.Animation {
  let animation: m.Animation = m.FadeIn(m.Dot());
  for (let i = 1; i < levels; i++) {
    const next = m.FadeIn(m.Dot());
    animation = i % 2 === 1 ? m.Succession(animation, next) : m.AnimationGroup(animation, next);
  }
  return animation;
}

test("animations nested 100 levels deep play, and one more level is an error at the call", async () => {
  await using _run = await videoRun(await pageEngine());
  expect(await firstError(() => moving((s) => s.play(nested(100))), 1)).toBeUndefined();
  let line = 0;
  const found = await firstError(
    () =>
      moving((s) => {
        const deep = nested(100);
        line = here() + 1;
        s.play(m.Succession(deep, m.FadeIn(m.Dot())));
      }),
    1,
  );
  expect(found).toEqual({
    message: "video limits, chapter 1: these animations are nested 101 levels deep; the limit is 100",
    hint: "give the animations to one Succession or one AnimationGroup as a flat list",
    line,
  });
});

/** `count` points on a straight line across the frame. */
const points = (count: number): m.Point[] => Array.from({ length: count }, (_, i) => [-6 + (12 * i) / count, 0]);

test("a path of 100 000 curves draws, and one more curve is an error at the call", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  expect(
    await firstError(() => moving((s) => s.add(m.VMobject().setPointsAsCorners(points(100_001)))), 1),
  ).toBeUndefined();
  let line = 0;
  const found = await firstError(() => {
    line = here() + 1;
    const wave = m.VMobject().setPointsAsCorners(points(100_002));
    return moving((s) => s.add(wave));
  }, 1);
  expect(found).toEqual({
    message: "video limits, chapter 1: this VMobject has 100 001 curves; the limit is 100 000",
    hint: "draw fewer points: the frame is 854 pixels wide, and more points than pixels do not show",
    line,
  });
});

/** `count` small dots in a grid. */
const grid = (count: number): m.Mobject[] =>
  Array.from({ length: count }, (_, i) =>
    m.Dot([-6 + 0.06 * (i % 200), 3 - 0.06 * Math.floor(i / 200)], { radius: 0.01 }),
  );

test(
  "a move that shows 20 000 shapes draws, and one more shape is an error at the play",
  { timeout: 120_000 },
  async () => {
    await using _run = await videoRun(await pageEngine());
    expect(await firstError(() => moving((s) => s.play(m.FadeIn(m.VGroup(...grid(20_000))))), 1)).toBeUndefined();
    let line = 0;
    const found = await firstError(
      () =>
        moving((s) => {
          const dots = m.VGroup(...grid(20_001));
          line = here() + 1;
          s.play(m.FadeIn(dots));
        }),
      1,
    );
    expect(found).toEqual({
      message: "video limits, chapter 1: this move shows 20 001 shapes at one time; the limit is 20 000",
      hint: "draw many small marks as one object: one path (m.VMobject().setPointsAsCorners(points)), or one path with many parts",
      line,
    });
  },
);

test("a recording over 1 GiB is an error at the play that goes over", { timeout: 300_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  let line = 0;
  // A curve of 25 000 points that an updater turns on each frame for 20 s: the recording keeps
  // one outline for each frame, over 1 GiB.
  const found = await firstError(
    () =>
      moving((s) => {
        const curve = m
          .VMobject()
          .setPointsAsCorners(points(25_000))
          .addUpdater((c) => {
            c.rotate(0.01);
          });
        s.add(curve);
        line = here() + 1;
        s.wait(20);
      }),
    20,
  );
  expect(found?.message).toMatch(
    /^video limits, chapter 1: the recording of this chapter is over 1 GiB at this move: 1 objects change their outline on each of [\d ]+ frames$/,
  );
  expect([found?.hint, found?.line]).toEqual([
    "use fewer objects or fewer points in this move, or make the move shorter; a move that only shifts, scales or fades an object stores no outline for each frame",
    line,
  ]);
});
