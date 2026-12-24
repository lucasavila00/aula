// The painter of the render worker: the commands of one frame of a scene (the sampler of
// aula-engine) on a Canvas 2D context. The export draws the same commands with
// vello_cpu (crates/aula-render).
//
// A path whose id is not 0 is an outline of the scene, and it is the same on each frame that shows
// that outline, which the transform of the command places: the painter makes its Path2D one time
// and keeps it. A path between two outlines (id 0) is new on each frame. The colours of the commands are kept as CSS strings, so a frame of a scene that
// played before makes no new string.
//
// A picture is a texture with a mip chain (crates/aula-texture, #896), which the render worker
// made before playback. The painter takes the level of the draw from the same Rust code as the
// export (`pick`): the level at or above the size on screen, and the share of the next level. It
// draws one level, or blends the two (trilinear filtering) on a scratch canvas: (1 − share) × the
// larger level, plus share × the smaller one ("lighter"), then that at the opacity of the picture.
// The export blends them the same way, in a layer of vello_cpu.

import { type FrameCommands, OP, OP_WORDS, type SceneInfo } from "aula-engine";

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
  globalCompositeOperation: GlobalCompositeOperation;
  imageSmoothingQuality: ImageSmoothingQuality;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fill(path: P, rule: CanvasFillRule): void;
  stroke(path: P): void;
  drawImage(image: I, x: number, y: number, w: number, h: number): void;
  drawImage(
    image: I,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void;
}

/** The texture of a picture: its levels (level 0 first, each half as large), and the size of
 * level 0 in pixels. */
interface PaintTexture<I> {
  levels: I[];
  width: number;
  height: number;
}

/** A scene that the painter draws: what it read of the scene, its kept paths, and the textures
 * of its pictures once they are made. */
export interface PaintedScene<P, I> {
  info: SceneInfo;
  /** The Path2D of each outline of the scene that a frame drew, by path id. */
  paths: Map<number, P>;
  /** The texture of each picture, by index; undefined until it is made. */
  textures: (PaintTexture<I> | undefined | null)[];
}

/** A canvas to blend two levels on, of at least the size asked for, and its context. */
export interface Scratch<P extends PathLike, I> {
  context: ContextLike<P, I>;
  image: I;
}

/** What the painter makes and computes: an empty path, the level of a draw of a texture
 * (`SamplerModule.pick`), and a scratch canvas of `width`×`height` pixels or more. */
export interface Tools<P extends PathLike, I> {
  newPath: () => P;
  pick: (
    width: number,
    height: number,
    ownWidth: number,
    ownHeight: number,
    a: number,
    b: number,
    c: number,
    d: number,
    levels: number,
  ) => number;
  scratch: (width: number, height: number) => Scratch<P, I>;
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
  if (found == null) {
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

/** Draws `texture` of a picture of `w`×`h` pixels with the transform `m` (its pixels to the
 * canvas's) at `opacity` on `context`, from the levels that `tools.pick` gives. */
function picture<P extends PathLike, I>(
  context: ContextLike<P, I>,
  texture: PaintTexture<I>,
  [w, h]: [number, number],
  m: [number, number, number, number, number, number],
  opacity: number,
  fit: Fit,
  tools: Tools<P, I>,
): void {
  const [a, b, c, d, e, f] = m;
  const lod = tools.pick(texture.width, texture.height, w, h, a, b, c, d, texture.levels.length);
  const level = Math.floor(lod);
  const share = lod - level;
  const larger = texture.levels[level];
  if (larger == null) return;
  const smaller = texture.levels[level + 1];
  if (share === 0 || smaller == null) {
    context.setTransform(a, b, c, d, e, f);
    context.globalAlpha = opacity;
    context.imageSmoothingQuality = "low";
    context.drawImage(larger, 0, 0, w, h);
    return;
  }
  // The box of the picture on the canvas, in whole pixels.
  const xs = [e, a * w + e, c * h + e, a * w + c * h + e];
  const ys = [f, b * w + f, d * h + f, b * w + d * h + f];
  const x0 = Math.max(0, Math.floor(Math.min(...xs)));
  const y0 = Math.max(0, Math.floor(Math.min(...ys)));
  const x1 = Math.min(fit.width, Math.ceil(Math.max(...xs)));
  const y1 = Math.min(fit.height, Math.ceil(Math.max(...ys)));
  if (x1 <= x0 || y1 <= y0) return;
  const bw = x1 - x0;
  const bh = y1 - y0;
  const scratch = tools.scratch(bw, bh);
  const s = scratch.context;
  s.setTransform(1, 0, 0, 1, 0, 0);
  s.globalCompositeOperation = "source-over";
  s.clearRect(0, 0, bw, bh);
  s.imageSmoothingQuality = "low";
  s.setTransform(a, b, c, d, e - x0, f - y0);
  s.globalAlpha = 1 - share;
  s.drawImage(larger, 0, 0, w, h);
  s.globalCompositeOperation = "lighter";
  s.globalAlpha = share;
  s.drawImage(smaller, 0, 0, w, h);
  s.globalCompositeOperation = "source-over";
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = opacity;
  context.drawImage(scratch.image, 0, 0, bw, bh, x0, y0, bw, bh);
}

/** Clears the bars that `fit` leaves beside, or above and below, the picture: the canvas is
 * transparent there, and the dark box of the player shows. A bar is in whole pixels, so the edge of
 * a picture that fills the canvas stays. */
export function clearBars<P extends PathLike, I>(context: ContextLike<P, I>, fit: Fit): void {
  const { width, height } = fit;
  const x = Math.floor(fit.x);
  const y = Math.floor(fit.y);
  context.setTransform(1, 0, 0, 1, 0, 0);
  if (x > 0) {
    context.clearRect(0, 0, x, height);
    context.clearRect(width - x, 0, x, height);
  }
  if (y > 0) {
    context.clearRect(0, 0, width, y);
    context.clearRect(0, height - y, width, y);
  }
}

/** Paints `frame` of `scene` on `context` at `fit`, with `tools`. */
export function paint<P extends PathLike, I>(
  context: ContextLike<P, I>,
  frame: FrameCommands,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): void {
  const { newPath } = tools;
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
    if (path == null) {
      path = newPath();
      outline(words, floats, frame.scene + at, path);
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
      i += OP_WORDS.CLEAR;
    } else if (op === OP.FILL || op === OP.STROKE) {
      const path = pathAt(i);
      transform(i + 3);
      const style = color(floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0);
      context.globalAlpha = floats[i + 12] ?? 1;
      if (op === OP.FILL) {
        context.fillStyle = style;
        context.fill(path, "nonzero");
        i += OP_WORDS.FILL;
      } else {
        const ends = words[i + 14] ?? 0;
        context.strokeStyle = style;
        context.lineWidth = floats[i + 13] ?? 0;
        context.lineCap = CAPS[(ends & 0xff) - 1] ?? "butt";
        context.lineJoin = JOINS[(ends >> 8) - 1] ?? "miter";
        context.miterLimit = 10;
        context.stroke(path);
        i += OP_WORDS.STROKE;
      }
    } else if (op === OP.PICTURE) {
      const index = words[i + 1] ?? 0;
      const texture = scene.textures[index];
      const own = scene.info.pictures[index];
      if (texture != null && own != null) {
        const t = i + 2;
        const at = (k: number): number => floats[t + k] ?? 0;
        picture(
          context,
          texture,
          [own.width, own.height],
          [scale * at(0), scale * at(1), scale * at(2), scale * at(3), scale * at(4) + dx, scale * at(5) + dy],
          floats[i + 8] ?? 1,
          fit,
          tools,
        );
      }
      i += OP_WORDS.PICTURE;
    } else {
      throw new Error(`the sampler gave the unknown op ${String(op)}`);
    }
  }
}
