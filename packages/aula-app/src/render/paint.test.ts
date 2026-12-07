import { loadEngine, m, renderScene } from "@beff/aula-core";
import { loadSampler, sceneInfo } from "@beff/aula-core/sampler";
import { expect, test } from "vitest";

import { type ContextLike, fitOf, paint, type PaintedScene, type PathLike } from "./paint.ts";

/** A path that records its calls. */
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

/** A context that records what it paints. */
function context() {
  const painted: string[] = [];
  const ctx: ContextLike<Path, string> = {
    setTransform: () => undefined,
    fillStyle: "",
    strokeStyle: "",
    globalAlpha: 1,
    lineWidth: 1,
    lineCap: "butt",
    lineJoin: "miter",
    miterLimit: 10,
    fillRect: () => painted.push(`clear ${String(ctx.fillStyle)}`),
    fill: (path, rule) => painted.push(`fill ${String(ctx.fillStyle)} ${rule} ${String(path.calls.length)}`),
    stroke: () => painted.push(`stroke ${String(ctx.strokeStyle)} ${ctx.lineCap} ${ctx.globalAlpha.toFixed(2)}`),
    drawImage: (image) => painted.push(`picture ${image}`),
  };
  return { ctx, painted };
}

test("the painter clears the frame, then strokes a circle that fades in, and keeps its path", async () => {
  await loadEngine();
  const run = renderScene((s) => {
    s.play(m.FadeIn(m.Circle({ radius: 1, color: m.RED })), { runTime: 1 });
  });
  const sampler = (await loadSampler()).load(run.scene);
  const info = sceneInfo(run.scene);
  const scene: PaintedScene<Path, string> = { info, paths: new Map(), pictures: [] };
  const fit = fitOf(info.width, info.height, 1280, 720);
  expect(fit.scale).toBeCloseTo(1280 / 854);
  const made: Path[] = [];
  const newPath = (): Path => {
    const path = new Path();
    made.push(path);
    return path;
  };
  const { ctx, painted } = context();
  paint(ctx, sampler.frame(30), scene, fit, newPath);
  expect(painted[0]).toBe("clear rgb(0 0 0)");
  expect(painted[1]).toMatch(/^stroke rgb\(252 98 85\) butt 0\.[3-7]\d$/);
  // A circle: one closed path of cubics.
  const path = made[0];
  expect(path?.calls[0]).toMatch(/^M /);
  expect(path?.calls.at(-1)).toBe("Z");
  // The last frame: the circle is opaque, and its path is the kept one when it is the same key.
  const before = made.length;
  paint(ctx, sampler.frame(59), scene, fit, newPath);
  paint(ctx, sampler.frame(59), scene, fit, newPath);
  expect(painted.at(-1)).toMatch(/ 1\.00$/);
  expect(made.length - before).toBeLessThanOrEqual(1);
  sampler.release();
});
