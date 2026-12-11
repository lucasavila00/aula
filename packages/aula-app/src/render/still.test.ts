import { loadEngine, m, renderScene } from "@beff/aula-core";
import { expect, test } from "vitest";

import { type ContextLike, type PathLike } from "./paint.ts";
import { StillPainter, type StillSurface } from "./still.ts";

/** A path that records its calls, as in paint.test.ts. */
class Path implements PathLike {
  calls: string[] = [];
  moveTo(x: number, y: number): void {
    this.calls.push(`M ${x.toFixed(1)} ${y.toFixed(1)}`);
  }
  bezierCurveTo(): void {
    this.calls.push("C");
  }
  closePath(): void {
    this.calls.push("Z");
  }
}

/** A fake surface: canvases whose context records what it paints, and whose blob is the record. */
function surface(): { made: StillSurface<Path, string>; painted: string[][] } {
  const painted: string[][] = [];
  const made: StillSurface<Path, string> = {
    makeCanvas: () => {
      const ops: string[] = [];
      painted.push(ops);
      const ctx: ContextLike<Path, string> = {
        setTransform: () => undefined,
        fillStyle: "",
        strokeStyle: "",
        globalAlpha: 1,
        globalCompositeOperation: "source-over",
        imageSmoothingQuality: "low",
        lineWidth: 1,
        lineCap: "butt",
        lineJoin: "miter",
        miterLimit: 10,
        fillRect: () => ops.push(`clear ${String(ctx.fillStyle)}`),
        clearRect: () => ops.push("clear"),
        fill: (path) => ops.push(`fill ${String(ctx.fillStyle)} ${String(path.calls.length)}`),
        stroke: () => ops.push(`stroke ${String(ctx.strokeStyle)} ${ctx.globalAlpha.toFixed(2)}`),
        drawImage: (image: string) => ops.push(`picture ${image}`),
      };
      return {
        context: ctx,
        image: "canvas",
        blob: () => Promise.resolve(new Blob([ops.join("\n")], { type: "image/png" })),
      };
    },
    newPath: () => new Path(),
    bitmap: () => Promise.resolve("bitmap"),
  };
  return { made, painted };
}

test("stillBlob paints a frame of a scene on its canvas, and never paints the same still twice (#1265)", async () => {
  await loadEngine();
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  });
  const { made, painted } = surface();
  const painter = new StillPainter([run.scene], made);
  const first = painter.blob(0, 59);
  const blob = await first;
  expect(blob.type).toBe("image/png");
  const ops = await blob.text();
  expect(ops.split("\n")[0]).toBe("clear rgb(0 0 0)");
  expect(ops.split("\n").at(-1)).toMatch(/ 1\.00$/);
  // The same still again: the kept promise, and no new paint.
  const before = painted.flat().length;
  expect(painter.blob(0, 59)).toBe(first);
  await painter.blob(0, 59);
  expect(painted.flat().length).toBe(before);
  // A frame past the end paints the last frame.
  const clamped = await (await painter.blob(0, 9999)).text();
  expect(clamped.split("\n").at(-1)).toMatch(/ 1\.00$/);
});
