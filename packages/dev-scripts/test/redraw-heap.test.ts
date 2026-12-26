// Test 7 of #901: an `alwaysRedraw` keeps no JS objects of the frames before (#885).
import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";

import { expect, test } from "vitest";

import { AulaChapter, AulaThumbnail, AulaVideo, m, paragraph, say, show, videoRun } from "@beff/aula";
import { pageEngine } from "aula-engine/test";

import { lazy, resolvedVideo } from "@beff/aula/test";
import { drawChapters } from "./test-inputs.ts";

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
  const project = await resolvedVideo(
    AulaVideo({
      thumbnail: () => Promise.resolve({ default: AulaThumbnail(() => m.Circle()) }),
      id: "redraw",
      music: false,
      title: say`Redraw`,
      chapters: [
        lazy(
          AulaChapter({
            id: "wave",
            heading: say`A wave that is drawn again on each frame`,
            metaphor: "a wave",
            ambientMotion: "off",
            timeline: () => {
              const phase = m.ValueTracker(0);
              const curve = m.alwaysRedraw(() => {
                at(phase.getValue());
                const points = Array.from({ length: 2500 }, (_, i): m.Point => {
                  const x = -6 + (12 * i) / 2499;
                  return [x, Math.sin(x * 3 + phase.getValue()) * 1.5];
                });
                return m.VMobject().setPointsAsCorners(points).setStroke(m.BLUE, { width: 2 });
              });
              return [
                paragraph({}, {}),
                say`The wave moves.`,
                show`the wave moves``100%`((s) => {
                  s.add(curve);
                  s.play(phase.animate({ rateFunc: m.linear }).setValue(5));
                }),
              ];
            },
          }),
        ),
      ],
    }),
  );
  await drawChapters(tested, project, 10, () => undefined);
  const [early, late] = [heap.get(1) ?? 0, heap.get(4) ?? 0];
  expect(early).toBeGreaterThan(0);
  expect(late).toBeLessThan(early * 1.1);
}, 30_000);
