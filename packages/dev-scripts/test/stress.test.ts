// The stress bench (stress.ts) in CI, in a few seconds: its verdict on made-up points, and each
// case at a small size, so that a case cannot break without notice. The bench itself runs only by
// hand (`.github/workflows/stress.yml`).
import { expect, test } from "vitest";

import { CASES, draw } from "../stress-cases.ts";
import { type Expected, type Outcome, type Point, BUDGET, pointsOf, verdict } from "../stress-verdict.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

const MIB = 1024 * 1024;

const linear: Expected = { sizes: [100, 200, 400], lengths: [5, 10, 20], order: { n: 1, t: 0 }, sceneBudget: 32 * MIB };

/** A passed point at `(n, t)` with `memory`, `scene` and `seconds`. */
const at = (n: number, t: number, memory: number, scene: number, seconds: number, outcome: Outcome): Point => ({
  n,
  t,
  above: false,
  outcome,
  memory,
  scene,
  seconds,
});

/** The points of `linear` where the memory and the scene grow as `fn(n)` and `ft(t)`. */
function grid(fn: (n: number) => number, ft: (t: number) => number, seconds: number): Point[] {
  return pointsOf(linear).map((p) =>
    at(p.n, p.t, fn(p.n) * ft(p.t) * MIB, (fn(p.n) * ft(p.t) * MIB) / 16, seconds, { kind: "ok" }),
  );
}

test("a growth in a straight line with the size passes", async () => {
  await using _run = await videoRun(await pageEngine());
  const v = verdict(
    grid(
      (n) => n / 4,
      () => 1,
      1,
    ),
    linear,
  );
  expect(v.causes).toEqual([]);
  expect(v.n.memory?.value).toBeCloseTo(1);
  expect(v.t?.memory?.value).toBeCloseTo(0);
});

test("a growth of n × n fails", async () => {
  await using _run = await videoRun(await pageEngine());
  const v = verdict(
    grid(
      (n) => (n * n) / 1000,
      () => 1,
      1,
    ),
    linear,
  );
  expect(v.n.memory?.value).toBeCloseTo(2);
  expect(v.causes).toContain("memory grows with order 2.00 along n > 1.3");
});

test("a flat growth passes where the order is 0, and a linear one fails there", async () => {
  await using _run = await videoRun(await pageEngine());
  const flat = verdict(
    grid(
      (n) => n / 4,
      () => 1,
      1,
    ),
    linear,
  );
  expect(flat.causes).toEqual([]);
  const along = verdict(
    grid(
      (n) => n / 4,
      (t) => t / 5,
      1,
    ),
    linear,
  );
  expect(along.t?.memory?.value).toBeCloseTo(1);
  expect(along.causes).toContain("memory grows with order 1.00 along t > 0.3");
});

test("a fixed step between ×1 and ×2 is not a growth, and a growth over the last doubling fails", async () => {
  await using _run = await videoRun(await pageEngine());
  // #876: 20.1, 31.1 and 31.2 MiB at t = 4, 8 and 16.
  const step = verdict(
    grid(
      (n) => n / 100,
      (t) => (t === 5 ? 20 : 31),
      1,
    ),
    linear,
  );
  expect(step.t?.memory?.value).toBeCloseTo(0);
  expect(step.causes).toEqual([]);
  // The same values at ×1 and ×2, then twice as much at ×4.
  const late = verdict(
    grid(
      (n) => n / 100,
      (t) => (t === 20 ? 40 : 20),
      1,
    ),
    linear,
  );
  expect(late.t?.memory?.value).toBeCloseTo(1);
  expect(late.causes).toContain("memory grows with order 1.00 along t > 0.3");
});

test("a trap, an exit and a timeout fail", async () => {
  await using _run = await videoRun(await pageEngine());
  const failures: Outcome[] = [
    { kind: "trap", message: "wasm trap: out of bounds memory access" },
    { kind: "exit", message: "signal SIGKILL" },
    { kind: "timeout" },
  ];
  for (const outcome of failures) {
    const points = grid(
      (n) => n / 4,
      () => 1,
      1,
    );
    points[1] = at(200, 5, 0, 0, 0, outcome);
    expect(verdict(points, linear).causes).toHaveLength(1);
  }
});

test("a point over a budget fails", async () => {
  await using _run = await videoRun(await pageEngine());
  const memory = grid(
    (n) => n / 4,
    () => 1,
    1,
  );
  memory[0] = at(100, 5, BUDGET.memory + 1, 0, 1, { kind: "ok" });
  expect(verdict(memory, linear).causes.some((c) => c.includes("engine memory"))).toBe(true);
  const scene = grid(
    (n) => n / 4,
    () => 1,
    1,
  );
  scene[0] = at(100, 5, MIB, 33 * MIB, 1, { kind: "ok" });
  expect(verdict(scene, linear).causes.some((c) => c.includes("scene"))).toBe(true);
  const time = grid(
    (n) => n / 4,
    () => 1,
    1,
  );
  time[0] = at(100, 5, MIB, MIB, BUDGET.seconds + 1, { kind: "ok" });
  expect(verdict(time, linear).causes.some((c) => c.includes("renderChapter"))).toBe(true);
});

test("small values are not judged", async () => {
  await using _run = await videoRun(await pageEngine());
  // n × n, but under 16 MiB of memory, 1 MiB of scene and 2 s at ×4.
  const v = verdict(
    pointsOf(linear).map((p) =>
      at(p.n, p.t, (p.n * p.n) / 100_000, (p.n * p.n) / 1_000_000, (p.n * p.n) / 100_000, { kind: "ok" }),
    ),
    linear,
  );
  expect(v.n.memory?.judged).toBe(false);
  expect(v.causes).toEqual([]);
});

/** The point above a limit of depth 500, with `outcome`. */
const above = (outcome: Outcome): Point => ({ n: 501, t: 0, above: true, outcome });

test("a point above the limit passes only with the error of the limit", async () => {
  await using _run = await videoRun(await pageEngine());
  const limited: Expected = {
    sizes: [125, 250, 500],
    order: { n: 1 },
    sceneBudget: 32 * MIB,
    limit: "the limit is 500",
  };
  const plain = pointsOf(limited).map((p) => at(p.n, p.t, p.n * 1000, p.n * 100, 0.1, { kind: "ok" }));
  const error = { kind: "diagnostic", message: "this VGroup is nested 501 levels deep; the limit is 500" } as const;
  expect(verdict([...plain, above(error)], limited).causes).toEqual([]);
  expect(verdict([...plain, above({ kind: "ok" })], limited).causes).toHaveLength(1);
  expect(verdict([...plain, above({ kind: "trap", message: "unreachable" })], limited).causes).toHaveLength(1);
});

test("each case renders at a small size with no diagnostic", { timeout: 120_000 }, async () => {
  await using _run = await videoRun(await pageEngine());
  for (const c of CASES) {
    const drawn = draw(
      tested,
      c.build(8, 0.5),
      0.5,
      () => 0,
      () => undefined,
    );
    expect({ name: c.name, error: drawn.error?.message }).toEqual({ name: c.name, error: undefined });
    expect(drawn.scenes.length).toBeGreaterThan(0);
  }
});
