// The painter of the render worker: the commands of one frame of a scene (the sampler of
// @beff/aula-core/sampler) on a Canvas 2D context. The export draws the same commands with
// vello_cpu (crates/aula-render).
//
// A path whose id is not 0 is an outline of the scene, and it is the same on each frame that shows
// that outline, which the transform of the command places: the painter makes its Path2D one time
// and keeps it. A path between two outlines (id 0) is new on each frame. The colours of the commands are kept as CSS strings, so a frame of a scene that
// played before makes no new string.

import { type FrameCommands, OP, type SceneInfo } from "@beff/aula-core/sampler";

/** The part of a Path2D that the painter uses. */
export interface PathLike {
  moveTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  closePath(): void;
}

/** The part of a Canvas 2D context that the painter uses. */
export interface ContextLike<P extends PathLike, I> {
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  fillRect(x: number, y: number, w: number, h: number): void;
  fill(path: P, rule: CanvasFillRule): void;
  stroke(path: P): void;
  drawImage(image: I, x: number, y: number, w: number, h: number): void;
}

/** A scene that the painter draws: what it read of the scene, its kept paths, and its pictures
 * once they are decoded. */
export interface PaintedScene<P, I> {
  info: SceneInfo;
  /** The Path2D of each outline of the scene that a frame drew, by path id. */
  paths: Map<number, P>;
  /** The decoded pictures, by index; undefined until they are decoded. */
  pictures: (I | undefined)[];
}

/** Where the frame of the scene goes on the canvas: its scale and its offset. */
export interface Fit {
  width: number;
  height: number;
  scale: number;
  x: number;
  y: number;
}

/** The fit of a `width`×`height` scene in a canvas of `canvasWidth`×`canvasHeight`: as large as
 * it can be, in the middle. */
export function fitOf(width: number, height: number, canvasWidth: number, canvasHeight: number): Fit {
  const scale = Math.min(canvasWidth / width, canvasHeight / height);
  return {
    width: canvasWidth,
    height: canvasHeight,
    scale,
    x: (canvasWidth - width * scale) / 2,
    y: (canvasHeight - height * scale) / 2,
  };
}

const CAPS: readonly CanvasLineCap[] = ["butt", "round", "square"];
const JOINS: readonly CanvasLineJoin[] = ["miter", "round", "bevel"];

/** The CSS colours of the frames, by their 8-bit red, green and blue. */
const colors = new Map<number, string>();

/** A colour channel (0..=1) in 8 bits. */
const byte = (x: number): number => Math.round(Math.min(Math.max(x, 0), 1) * 255);

/** The CSS colour of `r`, `g`, `b` (each 0..=1). */
function color(r: number, g: number, b: number): string {
  const R = byte(r);
  const G = byte(g);
  const B = byte(b);
  const key = (R << 16) | (G << 8) | B;
  let found = colors.get(key);
  if (found === undefined) {
    found = `rgb(${String(R)} ${String(G)} ${String(B)})`;
    colors.set(key, found);
  }
  return found;
}

/** Adds the outline at word `at` of `words`/`floats` to `path`. An outline is the number of paths,
 * then for each path the number of points, 1 when it is closed, and the points (x, y): the start,
 * then the two handles and the end of each cubic. */
function outline(words: Uint32Array, floats: Float32Array, at: number, path: PathLike): void {
  const paths = words[at] ?? 0;
  let i = at + 1;
  for (let p = 0; p < paths; p++) {
    const points = words[i] ?? 0;
    const closed = words[i + 1] === 1;
    i += 2;
    if (points > 0) {
      path.moveTo(floats[i] ?? 0, floats[i + 1] ?? 0);
      for (let k = 1; k + 2 < points; k += 3) {
        const q = i + 2 * k;
        path.bezierCurveTo(
          floats[q] ?? 0,
          floats[q + 1] ?? 0,
          floats[q + 2] ?? 0,
          floats[q + 3] ?? 0,
          floats[q + 4] ?? 0,
          floats[q + 5] ?? 0,
        );
      }
      if (closed) path.closePath();
    }
    i += 2 * points;
  }
}

/** Paints `frame` of `scene` on `context` at `fit`. `newPath` makes an empty path. */
export function paint<P extends PathLike, I>(
  context: ContextLike<P, I>,
  frame: FrameCommands,
  scene: PaintedScene<P, I>,
  fit: Fit,
  newPath: () => P,
): void {
  const { words, floats } = frame;
  const end = frame.commands + frame.length;
  const { scale, x: dx, y: dy } = fit;
  /** The path of the command at word `i`: a kept key of the scene, or a new path between keys. */
  const pathAt = (i: number): P => {
    const id = words[i + 1] ?? 0;
    const at = words[i + 2] ?? 0;
    if (id === 0) {
      const path = newPath();
      outline(words, floats, frame.geometry + at, path);
      return path;
    }
    let path = scene.paths.get(id);
    if (path === undefined) {
      path = newPath();
      outline(scene.info.words, scene.info.floats, at, path);
      scene.paths.set(id, path);
    }
    return path;
  };
  /** Sets the transform at word `t`, after the fit. */
  const transform = (t: number): void => {
    context.setTransform(
      scale * (floats[t] ?? 0),
      scale * (floats[t + 1] ?? 0),
      scale * (floats[t + 2] ?? 0),
      scale * (floats[t + 3] ?? 0),
      scale * (floats[t + 4] ?? 0) + dx,
      scale * (floats[t + 5] ?? 0) + dy,
    );
  };
  let i = frame.commands;
  while (i < end) {
    const op = words[i];
    if (op === OP.CLEAR) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.fillStyle = color(floats[i + 1] ?? 0, floats[i + 2] ?? 0, floats[i + 3] ?? 0);
      context.fillRect(0, 0, fit.width, fit.height);
      i += 4;
    } else if (op === OP.FILL || op === OP.STROKE) {
      const path = pathAt(i);
      transform(i + 3);
      const style = color(floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0);
      context.globalAlpha = floats[i + 12] ?? 1;
      if (op === OP.FILL) {
        context.fillStyle = style;
        context.fill(path, "nonzero");
        i += 13;
      } else {
        const ends = words[i + 14] ?? 0;
        context.strokeStyle = style;
        context.lineWidth = floats[i + 13] ?? 0;
        context.lineCap = CAPS[(ends & 0xff) - 1] ?? "butt";
        context.lineJoin = JOINS[(ends >> 8) - 1] ?? "miter";
        context.miterLimit = 10;
        context.stroke(path);
        i += 15;
      }
    } else if (op === OP.PICTURE) {
      const index = words[i + 1] ?? 0;
      const image = scene.pictures[index];
      const picture = scene.info.pictures[index];
      if (image !== undefined && picture !== undefined) {
        transform(i + 2);
        context.globalAlpha = floats[i + 8] ?? 1;
        context.drawImage(image, 0, 0, picture.width, picture.height);
      }
      i += 9;
    } else {
      throw new Error(`the sampler gave the unknown op ${String(op)}`);
    }
  }
}
