// Test 7 of #901: an `alwaysRedraw` keeps no JS objects of the frames before (#885).
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { draw, redrawnWave } from "../stress-cases.ts";
import { videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

/** The root bag of the tests. */
const tested = await pageEngine();

setFlagsFromString("--expose-gc");
// oxlint-disable-next-line typescript/no-unsafe-type-assertion -- the `gc` of `--expose-gc`
const gc = runInNewContext("gc") as () => void;

test("the JS heap of an alwaysRedraw of 2 500 points is the same at 2 s and at 8 s", async () => {
  await using _run = await videoRun(await pageEngine());
  const heap = new Map<number, number>();
  const at = (phase: number): void => {
    // The phase goes from 0 to 5 in 10 s.
    for (const mark of [1, 4]) {
      if (phase >= mark && !heap.has(mark)) {
        gc();
        heap.set(mark, process.memoryUsage().heapUsed);
      }
    }
  };
  const drawn = draw(
    tested,
    redrawnWave(2500, at),
    10,
    () => performance.now(),
    () => undefined,
  );
  expect(drawn.error).toBeUndefined();
  const [early, late] = [heap.get(1) ?? 0, heap.get(4) ?? 0];
  expect(early).toBeGreaterThan(0);
  expect(late).toBeLessThan(early * 1.1);
}, 60_000);
