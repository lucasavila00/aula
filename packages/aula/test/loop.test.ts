// `m.Loop`: an object that plays an animation again and again. The tests read where the shapes of a loop are in the
// frames of the scene, so they check the loop from the chapter to the painter.
import { readFileSync } from "node:fs";

import { expect, test } from "vitest";

import {
  AulaChapter,
  AulaThumbnail,
  AulaVideo,
  checkChapter,
  m,
  paragraph,
  readChapter,
  renderChapter,
  say,
  show,
  videoRun,
} from "../src/index.ts";
import type { TimelineItem } from "../src/engine.ts";
import type { Rule } from "../src/rules.ts";
import {
  estimateNarration,
  FPS,
  FRAME_WIDTH,
  type FrameCommands,
  fileAsset,
  getEngine,
  getSamplerMemoized,
  type Host,
  readScene,
  type SceneInfo,
  stackFrames,
} from "aula-engine";
import * as engineConstants from "aula-engine";
import { pageEngine } from "aula-engine/test";
import { KIND, outlinePoints, sceneOf } from "./scene.ts";
import { lazy, resolvedVideo } from "./test-inputs.ts";

const { OP, OP_WORDS } = engineConstants;

/** One shape of a frame, in the units of the author. */
interface Shape {
  color: string;
  /** The centre of its box. */
  at: m.Point;
  opacity: number;
  width: number;
  /** The first side of a picture file: from its top left corner to its top right corner. */
  side?: m.Point | null | undefined;
}

/** The middle of the least and the largest value. */
const middle = (values: number[]) => (Math.min(...values) + Math.max(...values)) / 2;

/** The color of a picture file in `Shape`. */
const PICTURE = "PICTURE";

/** The shapes of `frame`, a frame of a scene with `info`, from the bottom. */
function shapesOf(frame: FrameCommands, info: SceneInfo): Shape[] {
  const { words, floats } = frame;
  const scale = info.width / FRAME_WIDTH;
  const place = (x: number, y: number): m.Point => [(x - info.width / 2) / scale, (info.height / 2 - y) / scale];
  const out: Shape[] = [];
  let i = frame.commands;
  while (i < frame.commands + frame.length) {
    const op = words[i];
    if (op === OP.FILL || op === OP.STROKE) {
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, red = 0, green = 0, blue = 0, opacity = 0, width = 0] =
        floats.subarray(i + 3, i + 14);
      const outlines = words[i + 1] === 0 ? frame.geometry : frame.scene;
      const points = outlinePoints(words, floats, outlines + (words[i + 2] ?? 0));
      const xs = points.map(([x, y]) => a * x + c * y + e);
      const ys = points.map(([x, y]) => b * x + d * y + f);
      const hex = [red, green, blue].map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      );
      out.push({
        color: `#${hex.join("")}`.toUpperCase(),
        at: place(middle(xs), middle(ys)),
        opacity,
        width: op === OP.STROKE ? width * Math.hypot(a, b) : 0,
      });
    }
    if (op === OP.PICTURE) {
      const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0, opacity = 0] = floats.subarray(i + 2, i + 9);
      const { width: w, height: h } = info.pictures[words[i + 1] ?? 0] ?? { width: 0, height: 0 };
      out.push({
        color: PICTURE,
        at: place(e + (a * w + c * h) / 2, f + (b * w + d * h) / 2),
        opacity,
        width: 0,
        side: [(a * w) / scale, (-b * w) / scale],
      });
    }
    i +=
      op === OP.FILL
        ? OP_WORDS.FILL
        : op === OP.STROKE
          ? OP_WORDS.STROKE
          : op === OP.PICTURE
            ? OP_WORDS.PICTURE
            : OP_WORDS.CLEAR;
  }
  return out;
}

/** The project whose chapter has `timeline` and the ambient motion `ambientMotion` (no motion by default), and whose card is
 * `card`. */
const projectOf = async (
  timeline: () => TimelineItem[],
  card?: ((s: m.Scene) => void) | null | undefined,
  ambientMotion?: AulaChapter["ambientMotion"] | null | undefined,
) =>
  await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "loops",
      music: false,
      title: say`Loops`,
      theme: { picture: { card: card ?? (() => undefined) } },
      chapters: [
        lazy(
          AulaChapter({
            id: "loops",
            heading: say`Loops`,
            metaphor: "a loop",
            ambientMotion: ambientMotion ?? "off",
            timeline,
          }),
        ),
      ],
    }),
  );

/** The shapes of each frame of the chapter of `project`, the kinds of the segments of its scene, and its timeline. */
async function framesOf(project: Awaited<ReturnType<typeof projectOf>>, host?: Host | null | undefined) {
  const engine = await pageEngine();
  const read = readChapter(project, 1, {});
  if (read.value == null) throw new Error("the chapter did not read");
  const narration = estimateNarration(engine, project, [read.value], 1);
  const run = renderChapter(project, 1, { narration, ...(host == null ? {} : { host }) });
  if (run.value?.scene == null) throw new Error(run.diagnostics.map((d) => d.message).join("\n"));
  const { timeline } = run.value;
  const file = run.value.scene;
  using sampler = (await getSamplerMemoized(engine)).load(file);
  const { info } = sampler;
  const frames = Array.from({ length: Math.round(info.seconds * FPS) }, (_, k) =>
    shapesOf(sampler.frame(k / FPS, k / FPS), info),
  );
  const kinds = readScene(engine, file).layers.flatMap((l) => l.segments.map((s) => s.kind));
  return { frames, kinds, timeline };
}

/** The timeline of a chapter in which no play is. */
const still = () => [paragraph({}, {}), say`A shape moves.`, show`nothing``50%`(() => undefined)];

/** The frames of the plays of `move`, which keep their run times: frame `k` is `(k + 1) / FPS` seconds after the start. */
const play = async (move: (s: m.Scene) => void, host?: Host | null | undefined) =>
  (await framesOf(await projectOf(still, move), host)).frames;

/** The shapes of colour `color` at second `time` of `frames`. */
const at = (frames: Shape[][], time: number, color: string): Shape[] =>
  (frames[Math.round(time * FPS) - 1] ?? []).filter((s) => s.color === color.toUpperCase());

/** The one shape of colour `color` at second `time`. */
function one(frames: Shape[][], time: number, color: string): Shape {
  const [shape, other] = at(frames, time, color);
  if (shape == null || other != null) throw new Error(`not one shape of ${color} at ${String(time)} s`);
  return shape;
}

const RED = "#FF0000";
const GREEN = "#00FF00";
const BLUE = "#0000FF";
const dot = (point: m.Point, color?: m.Color | null | undefined) => m.Dot(point, { radius: 0.1, color: color ?? RED });
/** Two dots at height `y`, each with a move of 2 to the right in 1 second. */
const pair = (color: m.Color, y: number) =>
  [0, 1].map((x) => dot([x, y], color).animate({ rateFunc: m.linear, runTime: 1 }).shift([2, 0]));
/** A dot at `[2, 0]` that goes around the origin in `runTime` seconds. */
const around = (runTime: number) => m.Rotating(dot([2, 0]), { aboutPoint: m.ORIGIN, runTime });
/** The point at `radius` from `centre` after `turns` turns. */
const turned = (turns: number, radius?: number | null | undefined, centre?: m.Point | null | undefined): m.Point => {
  const [x, y] = centre ?? m.ORIGIN;
  return [x + (radius ?? 2) * Math.cos(turns * m.TAU), y + (radius ?? 2) * Math.sin(turns * m.TAU)];
};

/** The distance from `shape` to a point. */
const away = (shape: Shape, [x, y]: m.Point): number => Math.hypot(shape.at[0] - x, shape.at[1] - y);

test("a loop repeats from the moment it comes on the screen, while it fades, moves, scales and turns", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    s.wait(0.5);
    const loop = m.Loop(around(1));
    s.play(m.FadeIn(loop));
    s.play(loop.animate({ rateFunc: m.linear }).shift([3, 0]), { runTime: 2 });
    s.play(loop.animate({ rateFunc: m.linear }).scale(0.5));
    s.play(m.FadeOut(loop, { rateFunc: m.linear }));
  });
  expect(at(frames, 0.5, RED)).toEqual([]);
  expect(away(one(frames, 0.75, RED), turned(0.25))).toBeLessThan(0.01);
  // The second round, in the middle of the shift.
  expect(away(one(frames, 2.6, RED), turned(0.1, 2, [1.65, 0]))).toBeLessThan(0.01);
  expect(away(one(frames, 4, RED), turned(0.5, 1.5, [3, 0]))).toBeLessThan(0.01);
  const fading = one(frames, 5.25, RED);
  expect(away(fading, turned(0.75, 1, [3, 0]))).toBeLessThan(0.01);
  expect(fading.opacity).toBeCloseTo(0.25, 2);
});

test("the scene of a loop has formulas only", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { kinds, error } = await sceneOf((s) => {
    const wheel = m.VGroup(m.Circle({ radius: 0.4 }), m.Line(m.ORIGIN, [0, 0.4]));
    const turning = (x: number) => m.Loop(m.Rotating(wheel.copy().shift([x, -0.6]), { angle: -m.TAU, runTime: 2 }));
    const car = m.VGroup(m.Rectangle({ width: 3, height: 1 }), turning(-0.9), turning(0.9)).shift([-4.5, 0]);
    s.play(m.FadeIn(car));
    s.play(car.animate.shift([9, 0]));
    s.play(m.Rotate(car, m.PI / 3));
    s.play(m.FadeOut(car));
  });
  expect(kinds).not.toContain("KEYS");
  expect(error).toBeLessThan(0.01);
});

test("a hand turns around its end, also while the clock gets smaller", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const hand = m.Line(m.ORIGIN, [0, 1], { color: RED });
    const clock = m.VGroup(
      m.Circle({ color: BLUE }),
      m.Loop(m.Rotating(hand, { aboutPoint: hand.getStart(), runTime: 1 })),
    );
    clock.shift([2, 0]);
    s.add(clock);
    s.play(clock.animate({ rateFunc: m.linear }).scale(0.5));
  });
  const [half, end] = [one(frames, 0.5, RED), one(frames, 1, RED)];
  expect(away(half, [2, -0.375])).toBeLessThan(0.01);
  expect(away(end, [2, 0.25])).toBeLessThan(0.01);
  // The width of a line stays, as for a shape that is scaled.
  expect(half.width).toBeCloseTo(one(frames, 0.5, BLUE).width, 3);
});

test("the lines of a loop that is stretched keep their width", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const hand = m.Line(m.ORIGIN, [1, 0], { color: RED });
    const loop = m.Loop(m.Rotating(hand, { aboutPoint: m.ORIGIN, runTime: 1 }));
    s.add(m.Line([3, 0], [3, 1], { color: BLUE }), loop.stretch(3, 1, { aboutPoint: m.ORIGIN }));
    s.wait(1);
  });
  const hand = one(frames, 0.25, RED);
  expect(away(hand, [0, 1.5])).toBeLessThan(0.01);
  expect(hand.width).toBeCloseTo(one(frames, 0.25, BLUE).width, 3);
});

test("a flow has one loop for each dot, and its box is the pipe", async () => {
  await using _opened = await videoRun(await pageEngine());
  let box: number[] = [];
  const frames = await play((s) => {
    const pipe = m.Line([-4, 1], [4, 1]);
    const flow = m.VGroup(
      Array.from({ length: 4 }, (_, i) =>
        m.Loop(m.MoveAlongPath(dot(pipe.getStart()), pipe, { runTime: 2, rateFunc: m.linear }), { startAt: i / 4 }),
      ),
    );
    box = [...flow.getCenter(), flow.width, flow.height];
    s.add(flow);
    s.wait(3);
  });
  [0, 1, 8.2, 0.2].forEach((v, i) => expect(box[i]).toBeCloseTo(v, 1));
  const xs = (time: number) => at(frames, time, RED).map((s) => s.at[0]);
  [-3, -1, 1, 3].forEach((x, i) => expect(xs(0.25)[i]).toBeCloseTo(x, 2));
  [-1, 1, 3, -3].forEach((x, i) => expect(xs(2.75)[i]).toBeCloseTo(x, 2));
});

test("groups of animations repeat, and the box of a wave is its largest circle", async () => {
  await using _opened = await videoRun(await pageEngine());
  let width = 0;
  const frames = await play((s) => {
    const wave = m.Loop(m.Broadcast(m.Circle({ radius: 1.5, color: BLUE }), { runTime: 1 }));
    ({ width } = wave);
    s.add(
      wave,
      m.Loop(m.AnimationGroup(...pair(RED, 1))),
      m.Loop(m.Succession(...pair(GREEN, 2))),
      m.Loop(m.LaggedStart(...pair("#FFFF00", 3), { lagRatio: 0.5 })),
    );
    s.wait(4);
  });
  expect(width).toBeCloseTo(3, 1);
  expect(at(frames, 1.3, BLUE)).toHaveLength(at(frames, 0.3, BLUE).length);
  const xs = (time: number, color: string) => at(frames, time, color).map((s) => Number(s.at[0].toFixed(2)));
  expect(xs(2.5, RED)).toEqual([1, 2]);
  expect(xs(0.5, GREEN)).toEqual([1, 1]);
  expect(xs(3.5, GREEN)).toEqual([2, 2]);
  expect(xs(2.25, "#FFFF00")).toEqual([1.5, 1.5]);
});

test("a loop in a loop has rounds in real seconds", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const planet = dot([2, 0], GREEN);
    const moon = m.Loop(m.Rotating(dot([2.5, 0]), { aboutPoint: planet.getCenter(), runTime: 1 }));
    const orbit = m.Loop(m.Rotating(m.VGroup(planet, moon), { aboutPoint: m.ORIGIN, runTime: 8 }));
    s.add(orbit);
    s.play(orbit.animate({ rateFunc: m.linear }).setOpacity(0.5), { runTime: 3 });
  });
  const planet = turned(2.5 / 8);
  expect(away(one(frames, 2.5, GREEN), planet)).toBeLessThan(0.01);
  expect(away(one(frames, 2.5, RED), turned(2.5 + 2.5 / 8, 0.5, planet))).toBeLessThan(0.01);
  expect(one(frames, 3, RED).opacity).toBeCloseTo(0.5, 2);
});

test("a loop runs on real time through the moves and the holds of a chapter", async () => {
  await using _opened = await videoRun(await pageEngine());
  let loop: m.Mobject;
  const { frames } = await framesOf(
    await projectOf(() => [
      paragraph({}, {}),
      say`A square comes first, and then a dot goes around the middle of the screen.`,
      show`a square, then the loop``100%`((s) => {
        s.play(m.FadeIn(m.Square({ color: BLUE })));
        loop = m.Loop(around(1));
        s.play(m.FadeIn(loop), { runTime: 3 });
      }),
      say`It continues while nothing else moves on the screen at all.`,
      say`Then it goes away.`,
      show`the loop moves up, then fades``100%`((s) => {
        s.play(loop.animate.shift([0, 1]));
        s.add(m.VGroup(loop));
        s.play(m.FadeOut(loop));
      }),
    ]),
  );
  const shown = frames.flatMap((shapes, k) => shapes.filter((s) => s.color === RED).map((s) => ({ k, s })));
  const [first] = shown;
  if (first == null) throw new Error("the loop does not show");
  // The turn of the dot from its first frame, over all moves: the height of the loop changes by 1 at most.
  const turns = shown.map(({ k, s }) => ({ time: (k - first.k) / FPS, x: s.at[0] }));
  const [start = 0] = turns.map(({ x }) => Math.acos(Math.min(x / 2, 1)) / m.TAU);
  expect(start).toBeLessThan(2 / FPS);
  for (const { time, x } of turns) expect(Math.abs(x - 2 * Math.cos((time + start) * m.TAU))).toBeLessThan(0.02);
  expect(shown.length).toBeGreaterThan(4 * FPS);
});

test("a loop that leaves the screen and comes back plays from its start, and a copy is a new loop", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const loop = m.Loop(around(1), { startAt: 0.25 });
    s.add(loop);
    s.wait(0.5);
    s.add(loop);
    s.add(m.VGroup(loop));
    s.wait(0.2);
    s.clear();
    s.wait(0.5);
    s.add(loop);
    s.wait(0.5);
    s.add(loop.copy().shift([1, 0]));
    s.wait(0.5);
  });
  expect(away(one(frames, 0.6, RED), turned(0.85))).toBeLessThan(0.01);
  expect(away(one(frames, 1.5, RED), turned(0.55))).toBeLessThan(0.01);
  const [loop, copy] = at(frames, 2, RED);
  if (loop == null || copy == null) throw new Error("no copy");
  expect(away(loop, turned(1.05))).toBeLessThan(0.01);
  expect(away(copy, turned(0.55, 2, [1, 0]))).toBeLessThan(0.01);
});

test("a loop takes the place of an object, and the object of the author stays", async () => {
  await using _opened = await videoRun(await pageEngine());
  let centre: m.Point = m.ORIGIN;
  const frames = await play((s) => {
    const shape = dot([2, 0]);
    s.play(m.Create(shape));
    s.replace(shape, m.Loop(m.Rotating(shape, { aboutPoint: m.ORIGIN, runTime: 4 })));
    s.wait(1);
    centre = shape.getCenter();
    shape.shift([5, 0]);
    s.wait(1);
  });
  expect(centre).toEqual([2, 0]);
  expect(away(one(frames, 2, RED), turned(0.25))).toBeLessThan(0.01);
  expect(away(one(frames, 3, RED), turned(0.5))).toBeLessThan(0.01);
});

test("the shapes of a loop stay together in the order of drawing, each with the opacity of the loop", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const inner = m.VGroup(dot([0, 0], RED).setZIndex(5), dot([0.1, 0], GREEN).setFill(undefined, { opacity: 0.5 }));
    const loop = m.Loop(m.Rotating(inner, { runTime: 1 }));
    loop.setOpacity(0.3);
    s.add(loop, dot([0, 0], BLUE));
    s.wait(1);
  });
  const shapes = (frames[10] ?? []).filter((s) => s.width === 0);
  expect(shapes.map((s) => s.color)).toEqual([GREEN, RED, BLUE]);
  expect(shapes.map((s) => Number(s.opacity.toFixed(2)))).toEqual([0.15, 0.3, 1]);
});

test("a round of a loop is the picture of the animation in a play", async () => {
  await using _opened = await videoRun(await pageEngine());
  const animations: (() => m.Animation)[] = [
    () => m.Succession(m.FadeIn(dot([0, 0])), m.Wait(0.5), m.FadeOut(dot([1, 0], GREEN))),
    () => m.Indicate(m.VGroup(dot([0, 0]), dot([1, 0], GREEN))),
    () => m.Transform(dot([0, 0]), m.Square({ color: GREEN, fillOpacity: 1 }).shift([2, 1])),
    () => m.LaggedStart(m.GrowFromCenter(dot([0, 0])), m.Create(m.Square({ color: GREEN })), { lagRatio: 0.3 }),
    () => m.Write(m.VGroup(dot([0, 0]), dot([1, 0], GREEN))),
    () => m.Flash([0, 0], { color: GREEN }),
  ];
  for (const animation of animations) {
    let seconds = 0;
    const played = await play((s) => {
      const made = animation();
      seconds = made.getRunTime();
      s.play(made);
    });
    const looped = await play((s) => {
      s.add(m.Loop(animation()));
      s.wait(2 * seconds);
    });
    const count = Math.round(seconds * FPS);
    // The last frame of the play is the start of the next round.
    for (let k = 0; k < count - 1; k++) {
      for (const round of [0, count]) {
        const [right = [], seen = []] = [played[k], looped[k + round]];
        expect(seen.map((s) => s.color)).toEqual(right.map((s) => s.color));
        seen.forEach((s, i) => {
          expect(away(s, right[i]?.at ?? m.ORIGIN)).toBeLessThan(0.01);
          expect(Math.abs(s.opacity - (right[i]?.opacity ?? 0))).toBeLessThan(0.01);
        });
      }
    }
  }
});

test.each(["breathe", "drift"] as const)(
  "the ambient motion %s moves a loop as the rest of the picture",
  async (ambientMotion) => {
    await using _opened = await videoRun(await pageEngine());
    const { frames } = await framesOf(
      await projectOf(
        () => [
          paragraph({}, {}),
          say`A dot goes around the middle of the screen, and it continues for a long time.`,
          show`two dots that stand still, and a loop``50%`((s) => {
            s.add(dot([-5, -2], GREEN), dot([5, 2], BLUE), m.Loop(around(1)));
          }),
          say`The camera moves so slowly that nobody sees it, but after some seconds the place of each thing is another one.`,
          say`So the loop must have the place that the camera gives to all the other things of the picture.`,
        ],
        null,
        ambientMotion,
      ),
    );
    // The two dots that stand still give the map of the ambient motion, and its inverse gives the place of the loop.
    const seen = frames.flatMap((shapes, k) => {
      const [red, green, blue] = [RED, GREEN, BLUE].map((color) => shapes.find((s) => s.color === color));
      if (red == null || green == null || blue == null) return [];
      const zoom = (blue.at[0] - green.at[0]) / 10;
      const move: m.Point = [(blue.at[0] + green.at[0]) / 2, (blue.at[1] + green.at[1]) / 2];
      return [{ k, red, zoom, move }];
    });
    const [first] = seen;
    if (first == null) throw new Error("the loop does not show");
    const start = Math.atan2(first.red.at[1] - first.move[1], first.red.at[0] - first.move[0]) / m.TAU;
    expect(start).toBeLessThan(2 / FPS);
    let most = 0;
    for (const { k, red, zoom, move } of seen) {
      const [x, y] = turned(start + (k - first.k) / FPS);
      expect(away(red, [x * zoom + move[0], y * zoom + move[1]])).toBeLessThan(0.002);
      most = Math.max(most, away(red, [x, y]));
    }
    // The ambient motion did move.
    expect(most).toBeGreaterThan(0.01);
  },
);

test("each picture of an export at 30 a second has the loop at the place of its time", async () => {
  await using _opened = await videoRun(await pageEngine());
  const engine = await pageEngine();
  const { frames, timeline } = await framesOf(
    await projectOf(still, (s) => {
      s.add(m.Loop(around(0.7)));
      s.wait(3);
    }),
  );
  // The frames that `aula export --fps 30` reads of the scene.
  const { chapters } = getEngine(engine).engine.videoTimeline([{ tag: "drawn", val: timeline }], 30, "en");
  const read = [...(chapters[0]?.frames ?? [])];
  const shown = read.filter((k) => k < 3 * FPS);
  expect(shown).toHaveLength(90);
  for (const [j, k] of shown.entries()) {
    expect(Math.abs(k - 2 * j)).toBeLessThanOrEqual(1);
    expect(away(one(frames, (k + 1) / FPS, RED), turned((k + 1) / FPS / 0.7))).toBeLessThan(0.002);
  }
});

test("a picture file in a loop turns, moves and fades with it", async () => {
  await using _opened = await videoRun(await pageEngine());
  const logo = new Uint8Array(
    readFileSync(new URL("../../../fixtures/image-scene/pictures/logo.svg", import.meta.url)),
  );
  const engine = await pageEngine();
  const host: Host = {
    frames: (made: Error) => stackFrames(engine, made),
    name: (file) => file,
    exists: () => true,
    media: () => ({ size: logo.length, read: () => logo }),
  };
  let width = 0;
  const frames = await play((s) => {
    const picture = m.Image(fileAsset("logo.svg"), { height: 1 }).shift([2, 0]);
    ({ width } = picture);
    const loop = m.Loop(m.Rotating(picture, { aboutPoint: m.ORIGIN, runTime: 1 }));
    s.add(loop);
    s.wait(1);
    s.play(loop.animate({ rateFunc: m.linear }).shift([3, 0]));
    s.play(loop.animate({ rateFunc: m.linear }).scale(0.5));
    s.play(m.FadeOut(loop, { rateFunc: m.linear }));
  }, host);
  const cases: [time: number, turns: number, scale: number, x: number, opacity: number][] = [
    [0.1, 0.1, 1, 0, 1],
    [0.75, 0.75, 1, 0, 1],
    [1.6, 0.6, 1, 1.8, 1],
    [2.5, 0.5, 0.75, 3, 1],
    [3.25, 0.25, 0.5, 3, 0.75],
  ];
  for (const [time, turns, scale, x, opacity] of cases) {
    const picture = one(frames, time, PICTURE);
    expect(away(picture, turned(turns, 2 * scale, [x, 0]))).toBeLessThan(0.002);
    const side = turned(turns, width * scale);
    expect(Math.hypot((picture.side?.[0] ?? 0) - side[0], (picture.side?.[1] ?? 0) - side[1])).toBeLessThan(0.002);
    expect(picture.opacity).toBeCloseTo(opacity, 2);
  }
});

/** The errors of `aula check` for a move. */
async function errorsOf(move: (s: m.Scene) => void): Promise<string[]> {
  const project = await projectOf(() => [
    paragraph({}, {}),
    say`A shape moves.`,
    show`a loop``50%`(move),
    say`It stays.`,
  ]);
  return checkChapter(project, 1, {}).diagnostics.map((d) => d.code ?? d.message);
}

test("another place, a fade and a copy of the same loop are no error", async () => {
  await using _opened = await videoRun(await pageEngine());
  const errors = await errorsOf((s) => {
    const loop = m.Loop(around(1));
    const start = loop.copy();
    loop.saveState();
    s.play(m.FadeIn(loop));
    s.play(loop.animate.shift([1, 0]).scale(0.5).rotate(1).setOpacity(0.5));
    s.play(m.Restore(loop));
    loop.shift([1, 1]);
    loop.become(start);
    s.play(m.Rotate(loop, 1), m.GrowFromCenter(start.shift([0, 1])));
    s.play(m.Transform(loop, loop.copy().shift([-1, 0])));
  });
  expect(errors).toEqual([]);
});

const box = () => m.Square({ fillOpacity: 1 });
test.each<[string, (s: m.Scene, loop: m.Mobject) => void]>([
  ["m.Transform(loop, box)", (s, loop) => s.play(m.Transform(loop, box()))],
  ["m.ReplacementTransform(box, loop)", (s, loop) => s.play(m.ReplacementTransform(box(), loop))],
  ["m.Create(loop)", (s, loop) => s.play(m.Create(loop))],
  ["m.Write(loop)", (s, loop) => s.play(m.Write(loop))],
  ["m.Indicate(loop)", (s, loop) => s.play(m.Indicate(loop))],
  ["m.Indicate of a group", (s, loop) => s.play(m.Indicate(m.VGroup(box(), loop)))],
  [
    "m.TransformMatchingShapes(loop, box)",
    (s, loop) => s.play(m.TransformMatchingShapes(m.VGroup(loop), m.VGroup(box()))),
  ],
  ["loop.setColor", (s, loop) => s.add(loop.setColor(m.BLUE))],
  ["group.setFill", (s, loop) => s.add(m.VGroup(box(), loop).setFill(m.BLUE))],
  ["loop.become(box)", (s, loop) => s.add(loop.become(box()))],
  ["loop.applyFunction", (s, loop) => s.add(loop.applyFunction(([x, y]) => [x + y * y, y]))],
])("%s is the error loop-shape", async (_name, change) => {
  await using _opened = await videoRun(await pageEngine());
  expect(await errorsOf((s) => change(s, m.Loop(around(1))))).toContain("loop-shape");
});

/** An animation that a function computes. */
const computed = () => m.UpdateFromAlphaFunc(dot([0, 0]), (d, alpha) => d.moveTo([alpha, 0]));

test("an animation with no formula, a loop in a function and a wrong startAt are errors", async () => {
  await using _opened = await videoRun(await pageEngine());
  expect(await errorsOf((s) => s.add(m.Loop(computed())))).toEqual(["loop-no-formula"]);
  expect(await errorsOf((s) => s.add(m.Loop(m.AnimationGroup(around(1), computed()))))).toEqual(["loop-no-formula"]);
  expect(await errorsOf((s) => s.add(m.alwaysRedraw(() => m.Loop(around(1)))))).toContain("loop-in-function");
  expect(
    await errorsOf((s) => {
      s.add(dot([0, 0]).addUpdater((d) => d.become(m.Loop(around(1)))));
      s.play(m.FadeIn(dot([1, 0])));
    }),
  ).toContain("loop-in-function");
  expect(() => m.Loop(around(1), { startAt: 1.5 })).toThrow("Loop: startAt is 1.5, and it must be from 0 to 1");
});

test("a function can move a loop", async () => {
  await using _opened = await videoRun(await pageEngine());
  const frames = await play((s) => {
    const guide = dot([0, 0], GREEN);
    const loop = m.Loop(around(1));
    loop.addUpdater((l) => l.moveTo(guide.getCenter()));
    s.add(guide, loop);
    s.play(guide.animate({ rateFunc: m.linear }).shift([2, 0]));
  });
  expect(away(one(frames, 0.5, RED), turned(0.5, 2, [1, 0]))).toBeLessThan(0.01);
});

test("aula check reads the texts, the regions and the arrows of a loop at the start of a round", async () => {
  await using _opened = await videoRun(await pageEngine());
  const seen: string[] = [];
  const facts: Rule = {
    summary: "A test reads the stage.",
    options: {},
    create: () => ({
      play: ({ texts, regions, arrows }) => {
        for (const t of texts)
          if (!t.fixedInFrame) seen.push(`${t.text} ${t.fontSize.toFixed(0)} ${t.opacity.toFixed(1)}`);
        seen.push(`${String(regions.filter((r) => !r.fixedInFrame && !r.inArrow).length)} regions`);
        seen.push(`${String(arrows.length)} arrows`);
      },
    }),
  };
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "facts",
      music: false,
      title: say`Facts`,
      theme: { rules: { facts } },
      chapters: [
        lazy(
          AulaChapter({
            id: "facts",
            heading: say`Facts`,
            metaphor: "a loop",
            ambientMotion: "off",
            timeline: () => [
              paragraph({}, {}),
              say`A label turns.`,
              show`a loop``50%`((s) => {
                const label = m.VGroup(m.Text("cash", { fontSize: 40 }), m.Square(), m.Arrow(m.LEFT, m.RIGHT));
                const loop = m.Loop(m.Rotating(label));
                s.play(m.FadeIn(loop));
                s.play(loop.animate.scale(0.5).setOpacity(0.5));
              }),
              say`It stays.`,
            ],
          }),
        ),
      ],
    }),
  );
  checkChapter(project, 1, {});
  expect(seen.slice(-6)).toEqual(["cash 40 1.0", "1 regions", "1 arrows", "cash 20 0.5", "1 regions", "1 arrows"]);
});

test("the last picture fades while its loops continue", async () => {
  await using _opened = await videoRun(await pageEngine());
  const { frames, kinds } = await framesOf(
    await projectOf(() => [
      paragraph({}, {}),
      say`A dot goes around.`,
      show`a loop``50%`((s) => s.add(m.Loop(around(1)))),
    ]),
  );
  const last = frames.slice(-20).flatMap((f) => f.filter((s) => s.color === RED).map((s) => s.at.join()));
  expect(new Set(last).size).toBe(20);
  expect(kinds).not.toContain(KIND.KEYS);
});
