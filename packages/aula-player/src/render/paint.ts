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
// The pictures of a frame share one scratch canvas of the size of the canvas, each in its own box: a scratch canvas
// that got a new size for each picture was the largest cost of a frame (#3342). When the next picture has no room, the
// painter draws the ones before it first, and then uses the scratch canvas again.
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
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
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

/** The canvas on which the painter blends levels, and its context. */
export interface Scratch<P extends PathLike, I> {
  context: ContextLike<P, I>;
  image: I;
}

/** What the painter makes and computes: an empty path, the level of a draw of a texture
 * (`SamplerModule.pick`), and the scratch canvas, of `width`×`height` pixels: the same one while the size is the same. */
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

/** A picture of a frame on the canvas: its texture, its size in its own pixels, its transform (its pixels to the
 * canvas's), its larger level, and the share of the next one. */
interface PlacedPicture<I> {
  texture: PaintTexture<I>;
  own: { width: number; height: number };
  at: [number, number, number, number, number, number];
  level: number;
  share: number;
}

/** A blend of two levels of a picture: its box on the canvas in whole pixels, and the place of that box on the scratch
 * canvas. */
interface Blend<I> extends PlacedPicture<I> {
  larger: I;
  smaller: I;
  box: { x: number; y: number; width: number; height: number };
  x: number;
  y: number;
}

/** The picture of the command at word `i` of `frame`, or null when its texture is not made. */
function placed<P extends PathLike, I>(
  frame: FrameCommands,
  i: number,
  scene: PaintedScene<P, I>,
  { scale, x, y }: Fit,
  tools: Tools<P, I>,
): PlacedPicture<I> | null | undefined {
  const index = frame.words[i + 1] ?? 0;
  const texture = scene.textures[index];
  const own = scene.info.pictures[index];
  if (texture == null || own == null) return null;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = frame.floats.subarray(i + 2, i + 8);
  const at: PlacedPicture<I>["at"] = [scale * a, scale * b, scale * c, scale * d, scale * e + x, scale * f + y];
  const [ta, tb, tc, td] = at;
  const lod = tools.pick(texture.width, texture.height, own.width, own.height, ta, tb, tc, td, texture.levels.length);
  const level = Math.floor(lod);
  return { texture, own, at, level, share: lod - level };
}

/** The blend of `picture` with its box at the corner of the scratch canvas, or null when it needs none: it shows one
 * level, or nothing of it is on the canvas. */
function blendOf<I>(picture: PlacedPicture<I>, fit: Fit): Blend<I> | null | undefined {
  const larger = picture.texture.levels[picture.level];
  const smaller = picture.texture.levels[picture.level + 1];
  if (picture.share === 0 || larger == null || smaller == null) return null;
  const { width: w, height: h } = picture.own;
  const [a, b, c, d, e, f] = picture.at;
  const xs = [e, a * w + e, c * h + e, a * w + c * h + e];
  const ys = [f, b * w + f, d * h + f, b * w + d * h + f];
  const x = Math.max(0, Math.floor(Math.min(...xs)));
  const y = Math.max(0, Math.floor(Math.min(...ys)));
  const width = Math.min(fit.width, Math.ceil(Math.max(...xs))) - x;
  const height = Math.min(fit.height, Math.ceil(Math.max(...ys))) - y;
  if (width <= 0 || height <= 0) return null;
  return { ...picture, larger, smaller, box: { x, y, width, height }, x: 0, y: 0 };
}

/** Draws one level of `blend` in its box on the scratch canvas `context`. The box is the clip: a picture that is
 * partly outside the canvas does not draw on the box next to it. */
function drawLevel<P extends PathLike, I>(context: ContextLike<P, I>, blend: Blend<I>, level: I): void {
  const { x, y, box, own } = blend;
  const [a, b, c, d, e, f] = blend.at;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginPath();
  context.rect(x, y, box.width, box.height);
  context.clip();
  context.setTransform(a, b, c, d, e + x - box.x, f + y - box.y);
  context.drawImage(level, 0, 0, own.width, own.height);
  context.restore();
}

/** Blends on the scratch canvas the pictures of `frame` from the command at word `first`, side by side in rows, until
 * the next one has no room. Gives the blend of each, by the word of its command. The scratch canvas has the size of the
 * canvas, so the first one always has room. */
function blendFrom<P extends PathLike, I>(
  frame: FrameCommands,
  first: number,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): Map<number, Blend<I>> {
  const blends = new Map<number, Blend<I>>();
  const end = frame.commands + frame.length;
  let [x, y, row] = [0, 0, 0];
  for (let i = first; i < end; i += wordsOf(frame.words[i])) {
    if (frame.words[i] !== OP.PICTURE) continue;
    const picture = placed(frame, i, scene, fit, tools);
    const blend = picture == null ? null : blendOf(picture, fit);
    if (blend == null) continue;
    if (x + blend.box.width > fit.width) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + blend.box.height > fit.height) break;
    blends.set(i, { ...blend, x, y });
    x += blend.box.width;
    row = Math.max(row, blend.box.height);
  }
  const { context } = tools.scratch(fit.width, fit.height);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, fit.width, fit.height);
  context.imageSmoothingQuality = "low";
  for (const blend of blends.values()) {
    context.globalAlpha = 1 - blend.share;
    drawLevel(context, blend, blend.larger);
  }
  context.globalCompositeOperation = "lighter";
  for (const blend of blends.values()) {
    context.globalAlpha = blend.share;
    drawLevel(context, blend, blend.smaller);
  }
  return blends;
}

/** Draws the one level that `picture` shows. */
function drawOne<P extends PathLike, I>(context: ContextLike<P, I>, picture: PlacedPicture<I>, opacity: number): void {
  const level = picture.texture.levels[picture.level];
  if (level == null) return;
  context.setTransform(...picture.at);
  context.globalAlpha = opacity;
  context.imageSmoothingQuality = "low";
  context.drawImage(level, 0, 0, picture.own.width, picture.own.height);
}

/** Copies the box of `blend` from the scratch canvas `image` to its place. */
function drawBlend<P extends PathLike, I>(
  context: ContextLike<P, I>,
  { x, y, box }: Blend<I>,
  image: I,
  opacity: number,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = opacity;
  context.drawImage(image, x, y, box.width, box.height, box.x, box.y, box.width, box.height);
}

/** The words of a command `op`. */
function wordsOf(op: number | null | undefined): number {
  if (op === OP.CLEAR) return OP_WORDS.CLEAR;
  if (op === OP.FILL) return OP_WORDS.FILL;
  if (op === OP.STROKE) return OP_WORDS.STROKE;
  if (op === OP.PICTURE) return OP_WORDS.PICTURE;
  throw new Error(`the sampler gave the unknown op ${String(op)}`);
}

/** The rows of the canvas of the first shape of `frame`, in whole pixels. */
export function rowsOf(frame: FrameCommands, { scale, y }: Fit): { top: number; height: number } {
  const { words, floats, commands } = frame;
  const [, b = 0, , d = 0, , f = 0] = floats.subarray(commands + 3, commands + 9);
  const ys: number[] = [];
  const take = (...points: number[]): void => {
    for (let i = 0; i < points.length; i += 2) {
      ys.push(scale * (b * (points[i] ?? 0) + d * (points[i + 1] ?? 0) + f) + y);
    }
  };
  const at = frame.geometry + (words[commands + 2] ?? 0);
  outline(words, floats, at, { moveTo: take, bezierCurveTo: take, closePath: () => undefined });
  const top = Math.floor(Math.min(...ys));
  return { top, height: Math.ceil(Math.max(...ys)) - top };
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
  /** The pictures that are blended on the scratch canvas now. */
  let blends = new Map<number, Blend<I>>();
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
      const opacity = floats[i + 8] ?? 1;
      let blend = blends.get(i);
      if (blend == null) {
        const picture = placed(frame, i, scene, fit, tools);
        if (picture != null && blendOf(picture, fit) != null) {
          blends = blendFrom(frame, i, scene, fit, tools);
          blend = blends.get(i);
        } else if (picture != null) drawOne(context, picture, opacity);
      }
      if (blend != null) drawBlend(context, blend, tools.scratch(fit.width, fit.height).image, opacity);
      i += OP_WORDS.PICTURE;
    } else {
      throw new Error(`the sampler gave the unknown op ${String(op)}`);
    }
  }
}
