import { loadEngine, m, renderScene } from "@beff/aula-core";
import { loadSampler } from "@beff/aula-core/sampler";
import { expect, test } from "vitest";

import { type ContextLike, type PathLike } from "./paint.ts";
import { paintStills, type StillSurface } from "./still.ts";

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
function surface(): { made: StillSurface<Path, string>; painted: string[][]; closed: string[] } {
  const painted: string[][] = [];
  const closed: string[] = [];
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
    close: (image) => closed.push(image),
  };
  return { made, painted, closed };
}

test("paintStills paints each frame of a scene on its canvas, a frame two times one time, and a frame past the end as the last (#1265)", async () => {
  await loadEngine();
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  });
  const { made, painted, closed } = surface();
  const blobs = await paintStills(await loadSampler(), run.scene, [0, 0, 9999], made);
  expect(blobs).toHaveLength(3);
  const [first, again, past] = blobs;
  expect(first?.type).toBe("image/png");
  expect((await first?.text())?.split("\n")[0]).toBe("clear rgb(0 0 0)");
  // The same frame again: the same blob, painted one time.
  expect(again).toBe(first);
  expect(painted).toHaveLength(2);
  // A frame past the end paints the last frame: the circle in full.
  expect((await past?.text())?.split("\n").at(-1)).toMatch(/ 1\.00$/);
  // No picture: no bitmap to free.
  expect(closed).toEqual([]);
});
