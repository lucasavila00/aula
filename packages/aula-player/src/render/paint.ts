// The painter of the render worker: the commands of one frame of a scene (the sampler of
// aula-engine) on a Canvas 2D context. The export draws the same commands with
// vello_cpu (crates/aula-render).
//
// A path whose id is not 0 is an outline of the scene, and it is the same on each frame that shows
// that outline, which the transform of the command places: the painter makes its Path2D one time
// and keeps it. A path between two outlines (id 0) is new on each frame: the painter draws it on the context, with no
// Path2D. The colours of the commands are kept as CSS strings, so a frame of a scene that played before makes no new
// string.
//
// The painter makes no new object for each frame, because a garbage collection stops the video: it keeps its records of
// the pictures (`Placed`), and writes the next frame in them.
//
// A picture is a texture with a mip chain (crates/aula-scene/src/texture.rs, #896), which the render worker
// made before playback. The painter takes the level of the draw from the same Rust code as the
// export (`pick`): the level at or above the size on screen, and the share of the next level. It
// draws one level, or blends the two (trilinear filtering) on a scratch canvas: (1 − share) × the
// larger level, plus share × the smaller one ("lighter"), then that at the opacity of the picture.
// The pictures of a frame share one scratch canvas of the size of the canvas, each in its own box: a scratch canvas
// that got a new size for each picture was the largest cost of a frame (#3342). When the next picture has no room, the
// painter draws the ones before it first, and then uses the scratch canvas again.
// The export blends them the same way, in a layer of vello_cpu.

import { type FrameCommands, OP, OP_WORDS, type SamplerModule, type SceneInfo } from "aula-engine";

import { type Box, CANVAS, effectsOf, focus, lay, light, type SoftArea, softMask } from "./effects.ts";

/** The part of a Path2D that the painter uses. */
export interface PathLike {
  moveTo(x: number, y: number): void;
  bezierCurveTo(x1: number, y1: number, x2: number, y2: number, x: number, y: number): void;
  closePath(): void;
}

/** The part of a Canvas 2D context that the painter uses. */
export interface ContextLike<P extends PathLike, I> extends PathLike {
  readonly canvas: I;
  setTransform(a: number, b: number, c: number, d: number, e: number, f: number): void;
  fillStyle: unknown;
  strokeStyle: unknown;
  globalAlpha: number;
  lineWidth: number;
  lineCap: CanvasLineCap;
  lineJoin: CanvasLineJoin;
  miterLimit: number;
  globalCompositeOperation: GlobalCompositeOperation;
  imageSmoothingEnabled: boolean;
  imageSmoothingQuality: ImageSmoothingQuality;
  fillRect(x: number, y: number, w: number, h: number): void;
  clearRect(x: number, y: number, w: number, h: number): void;
  fill(rule: CanvasFillRule): void;
  fill(path: P, rule: CanvasFillRule): void;
  stroke(): void;
  stroke(path: P): void;
  save(): void;
  restore(): void;
  beginPath(): void;
  rect(x: number, y: number, w: number, h: number): void;
  clip(): void;
  clip(rule: CanvasFillRule): void;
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

/** A hidden canvas of the painter, and its context. */
export interface Scratch<P extends PathLike, I> {
  context: ContextLike<P, I>;
  image: I;
}

/** What the painter makes and computes: an empty path, the level of a draw of a texture
 * (`SamplerModule.pick`), and the hidden canvas `canvas` (`CANVAS`), of `width`×`height` pixels: the same one while the
 * size is the same. */
export interface Tools<P extends PathLike, I> {
  newPath: () => P;
  pick: SamplerModule["pick"];
  canvas: (canvas: number, width: number, height: number) => Scratch<P, I>;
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

/** A picture of a frame on the canvas. It has only numbers, so a record that stays holds no texture. */
interface Placed {
  /** The word of its command, and its index in the scene. */
  word: number;
  picture: number;
  /** Its transform: its own pixels to the pixels of the canvas. */
  a: number;
  b: number;
  c: number;
  d: number;
  e: number;
  f: number;
  /** Its larger level, and the share of the next one. */
  level: number;
  share: number;
  /** A blend of two levels: its box on the canvas in whole pixels, and the place of that box on the scratch canvas. */
  boxX: number;
  boxY: number;
  boxWidth: number;
  boxHeight: number;
  x: number;
  y: number;
}

const newPlaced = (): Placed => ({
  word: 0,
  picture: 0,
  a: 0,
  b: 0,
  c: 0,
  d: 0,
  e: 0,
  f: 0,
  level: 0,
  share: 0,
  boxX: 0,
  boxY: 0,
  boxWidth: 0,
  boxHeight: 0,
  x: 0,
  y: 0,
});

/** The records of `paint`, which every frame uses again: a picture that shows one level, and the pictures that are
 * blended on the scratch canvas now, in the order of their commands. */
const single = newPlaced();
const blends: Placed[] = [];

/** Puts in `into` the picture of the command at word `i` of `frame`. False: its texture is not made. */
function place<P extends PathLike, I>(
  into: Placed,
  frame: FrameCommands,
  i: number,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): boolean {
  const { floats } = frame;
  const { scale } = fit;
  const picture = frame.words[i + 1] ?? 0;
  const texture = scene.textures[picture];
  const own = scene.info.pictures[picture];
  if (texture == null || own == null) return false;
  into.word = i;
  into.picture = picture;
  into.a = scale * (floats[i + 2] ?? 0);
  into.b = scale * (floats[i + 3] ?? 0);
  into.c = scale * (floats[i + 4] ?? 0);
  into.d = scale * (floats[i + 5] ?? 0);
  into.e = scale * (floats[i + 6] ?? 0) + fit.x;
  into.f = scale * (floats[i + 7] ?? 0) + fit.y;
  const { width, height, levels } = texture;
  const lod = tools.pick(width, height, own.width, own.height, into.a, into.b, into.c, into.d, levels.length);
  into.level = Math.floor(lod);
  into.share = lod - into.level;
  return true;
}

/** Puts in `into` its box on the canvas. False: it needs no blend, because it shows one level, or nothing of it is on
 * the canvas. */
function box<P extends PathLike, I>(into: Placed, scene: PaintedScene<P, I>, fit: Fit): boolean {
  const own = scene.info.pictures[into.picture];
  const smaller = scene.textures[into.picture]?.levels[into.level + 1];
  if (into.share === 0 || own == null || smaller == null) return false;
  const { width: w, height: h } = own;
  const { a, b, c, d, e, f } = into;
  into.boxX = Math.max(0, Math.floor(Math.min(e, a * w + e, c * h + e, a * w + c * h + e)));
  into.boxY = Math.max(0, Math.floor(Math.min(f, b * w + f, d * h + f, b * w + d * h + f)));
  into.boxWidth = Math.min(fit.width, Math.ceil(Math.max(e, a * w + e, c * h + e, a * w + c * h + e))) - into.boxX;
  into.boxHeight = Math.min(fit.height, Math.ceil(Math.max(f, b * w + f, d * h + f, b * w + d * h + f))) - into.boxY;
  return into.boxWidth > 0 && into.boxHeight > 0;
}

/** Draws the level `level` of `blend` in its box on the scratch canvas `context`. The box is the clip: a picture that is
 * partly outside the canvas does not draw on the box next to it. */
function drawLevel<P extends PathLike, I>(
  context: ContextLike<P, I>,
  scene: PaintedScene<P, I>,
  blend: Placed,
  level: number,
): void {
  const own = scene.info.pictures[blend.picture];
  const image = scene.textures[blend.picture]?.levels[level];
  if (own == null || image == null) return;
  const { x, y, boxX, boxY } = blend;
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.beginPath();
  context.rect(x, y, blend.boxWidth, blend.boxHeight);
  context.clip();
  context.setTransform(blend.a, blend.b, blend.c, blend.d, blend.e + x - boxX, blend.f + y - boxY);
  context.drawImage(image, 0, 0, own.width, own.height);
  context.restore();
}

/** Blends on the scratch canvas the pictures of `frame` from the command at word `first`, side by side in rows, until
 * the next one has no room. Puts them in `blends`, and gives how many. The scratch canvas has the size of the canvas, so
 * the first one always has room. */
function blendFrom<P extends PathLike, I>(
  frame: FrameCommands,
  first: number,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): number {
  const end = frame.commands + frame.length;
  let count = 0;
  let x = 0;
  let y = 0;
  let row = 0;
  for (let i = first; i < end; i += wordsOf(frame.words[i])) {
    if (frame.words[i] !== OP.PICTURE) continue;
    const blend = (blends[count] ??= newPlaced());
    if (!place(blend, frame, i, scene, fit, tools) || !box(blend, scene, fit)) continue;
    if (x + blend.boxWidth > fit.width) {
      x = 0;
      y += row;
      row = 0;
    }
    if (y + blend.boxHeight > fit.height) break;
    blend.x = x;
    blend.y = y;
    count += 1;
    x += blend.boxWidth;
    row = Math.max(row, blend.boxHeight);
  }
  const { context } = tools.canvas(CANVAS.BLEND, fit.width, fit.height);
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalCompositeOperation = "source-over";
  context.clearRect(0, 0, fit.width, fit.height);
  context.imageSmoothingQuality = "low";
  for (let k = 0; k < count; k++) {
    const blend = blends[k];
    if (blend == null) continue;
    context.globalAlpha = 1 - blend.share;
    drawLevel(context, scene, blend, blend.level);
  }
  context.globalCompositeOperation = "lighter";
  for (let k = 0; k < count; k++) {
    const blend = blends[k];
    if (blend == null) continue;
    context.globalAlpha = blend.share;
    drawLevel(context, scene, blend, blend.level + 1);
  }
  return count;
}

/** Draws the one level that `picture` shows. */
function drawOne<P extends PathLike, I>(
  context: ContextLike<P, I>,
  scene: PaintedScene<P, I>,
  picture: Placed,
  opacity: number,
): void {
  const own = scene.info.pictures[picture.picture];
  const image = scene.textures[picture.picture]?.levels[picture.level];
  if (own == null || image == null) return;
  context.setTransform(picture.a, picture.b, picture.c, picture.d, picture.e, picture.f);
  context.globalAlpha = opacity;
  context.imageSmoothingQuality = "low";
  context.drawImage(image, 0, 0, own.width, own.height);
}

/** Copies the box of `blend` from the scratch canvas `image` to its place. */
function drawBlend<P extends PathLike, I>(context: ContextLike<P, I>, blend: Placed, image: I, opacity: number): void {
  const { boxWidth, boxHeight } = blend;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = opacity;
  context.drawImage(image, blend.x, blend.y, boxWidth, boxHeight, blend.boxX, blend.boxY, boxWidth, boxHeight);
}

/** The words of a command `op`. */
function wordsOf(op: number | null | undefined): number {
  if (op === OP.CLEAR) return OP_WORDS.CLEAR;
  if (op === OP.FILL) return OP_WORDS.FILL;
  if (op === OP.STROKE) return OP_WORDS.STROKE;
  if (op === OP.PICTURE) return OP_WORDS.PICTURE;
  if (op === OP.AREA) return OP_WORDS.AREA;
  if (op === OP.FOCUS) return OP_WORDS.FOCUS;
  if (op === OP.LIGHT) return OP_WORDS.LIGHT;
  if (op === OP.CLIP) return OP_WORDS.CLIP;
  if (op === OP.UNCLIP) return OP_WORDS.UNCLIP;
  if (op === OP.EMPTY) return OP_WORDS.EMPTY;
  throw new Error(`the sampler gave the unknown op ${String(op)}`);
}

/** The commands of a frame with an effect: `world` is before the effects, `effects` are the effects, and `after` is what
 * is drawn after them: the zoomed display, the fade at the end and screen space. */
export interface FrameParts {
  world: FrameCommands;
  effects: FrameCommands;
  after: FrameCommands;
}

/** The parts of `frame`, or null when it has no effect. */
export function partsOf(frame: FrameCommands): FrameParts | null | undefined {
  const end = frame.commands + frame.length;
  let first = end;
  let last = end;
  for (let i = frame.commands; i < end; i += wordsOf(frame.words[i])) {
    const op = frame.words[i];
    const effect = op === OP.AREA || op === OP.FOCUS || op === OP.LIGHT;
    if (effect && first === end) first = i;
    if (effect) last = i + wordsOf(op);
  }
  if (first === end) return null;
  const part = (from: number, to: number): FrameCommands => ({ ...frame, commands: from, length: to - from });
  return { world: part(frame.commands, first), effects: part(first, last), after: part(last, end) };
}

/** The box around the points that it gets, each with the transform `a` to `f`. */
class Around implements PathLike {
  left = 0;
  top = 0;
  right = 0;
  bottom = 0;
  #a = 1;
  #b = 0;
  #c = 0;
  #d = 1;
  #e = 0;
  #f = 0;

  start(a: number, b: number, c: number, d: number, e: number, f: number): void {
    this.#a = a;
    this.#b = b;
    this.#c = c;
    this.#d = d;
    this.#e = e;
    this.#f = f;
    this.left = this.top = Infinity;
    this.right = this.bottom = -Infinity;
  }

  moveTo(px: number, py: number): void {
    const x = this.#a * px + this.#c * py + this.#e;
    const y = this.#b * px + this.#d * py + this.#f;
    this.left = Math.min(this.left, x);
    this.right = Math.max(this.right, x);
    this.top = Math.min(this.top, y);
    this.bottom = Math.max(this.bottom, y);
  }

  bezierCurveTo(ax: number, ay: number, bx: number, by: number, x: number, y: number): void {
    this.moveTo(ax, ay);
    this.moveTo(bx, by);
    this.moveTo(x, y);
  }

  closePath(): void {}
}

/** The one that every frame uses again: an outline can have thousands of points. */
const around = new Around();

/** The box around the shape of the command at word `i` of `frame`, a fill or an area, in the pixels of the canvas. */
function boxOf(frame: FrameCommands, i: number, { scale, x, y }: Fit): Box {
  const { words, floats } = frame;
  const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = floats.subarray(i + 3, i + 9);
  around.start(scale * a, scale * b, scale * c, scale * d, scale * e + x, scale * f + y);
  outline(words, floats, (words[i + 1] === 0 ? frame.geometry : frame.scene) + (words[i + 2] ?? 0), around);
  const { left, top, right, bottom } = around;
  return { x: left, y: top, width: right - left, height: bottom - top };
}

/** The rows of the canvas of the first shape of `frame`, in whole pixels. */
export function rowsOf(frame: FrameCommands, fit: Fit): { top: number; height: number } {
  const { y, height } = boxOf(frame, frame.commands, fit);
  const top = Math.floor(y);
  return { top, height: Math.ceil(y + height) - top };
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

/** The Path2D of the outline `id` of `scene`, at word `at` of its words. */
function keptPath<P extends PathLike, I>(
  frame: FrameCommands,
  id: number,
  at: number,
  scene: PaintedScene<P, I>,
  tools: Tools<P, I>,
): P {
  let path = scene.paths.get(id);
  if (path == null) {
    path = tools.newPath();
    outline(frame.words, frame.floats, frame.scene + at, path);
    scene.paths.set(id, path);
  }
  return path;
}

/** The areas of the effect whose first area is the command at word `first` of `frame`. */
function areasFrom<P extends PathLike, I>(
  frame: FrameCommands,
  first: number,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): SoftArea<P, I>[] {
  const { scale, x, y } = fit;
  const { words, floats } = frame;
  const areas: SoftArea<P, I>[] = [];
  for (let i = first; words[i] === OP.AREA; i += OP_WORDS.AREA) {
    const id = words[i + 1] ?? 0;
    const at = words[i + 2] ?? 0;
    const [a = 0, b = 0, c = 0, d = 0, e = 0, f = 0] = floats.subarray(i + 3, i + 9);
    areas.push({
      transform: [scale * a, scale * b, scale * c, scale * d, scale * e + x, scale * f + y],
      box: boxOf(frame, i, fit),
      softEdge: scale * (floats[i + 9] ?? 0),
      share: floats[i + 10] ?? 0,
      fill: (context: ContextLike<P, I>) => {
        if (id !== 0) {
          context.fill(keptPath(frame, id, at, scene, tools), "nonzero");
          return;
        }
        context.beginPath();
        outline(words, floats, frame.geometry + at, context);
        context.fill("nonzero");
      },
    });
  }
  return areas;
}

/** Sets the place of the path of the command at word `i` on the canvas at `fit`. */
function setPlace<P extends PathLike, I>(context: ContextLike<P, I>, floats: Float32Array, i: number, fit: Fit): void {
  const { scale, x, y } = fit;
  context.setTransform(
    scale * (floats[i + 3] ?? 0),
    scale * (floats[i + 4] ?? 0),
    scale * (floats[i + 5] ?? 0),
    scale * (floats[i + 6] ?? 0),
    scale * (floats[i + 7] ?? 0) + x,
    scale * (floats[i + 8] ?? 0) + y,
  );
}

/** Paints `frame` of `scene` on `context` at `fit`, with `tools`. An effect changes all that is on the canvas. */
export function paint<P extends PathLike, I>(
  context: ContextLike<P, I>,
  frame: FrameCommands,
  scene: PaintedScene<P, I>,
  fit: Fit,
  tools: Tools<P, I>,
): void {
  const { words, floats } = frame;
  const end = frame.commands + frame.length;
  const { scale } = fit;
  /** How many of `blends` are on the scratch canvas, and the next one to draw. */
  let blended = 0;
  let next = 0;
  let i = frame.commands;
  while (i < end) {
    const op = words[i];
    if (op === OP.CLEAR) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.globalAlpha = 1;
      context.fillStyle = color(floats[i + 1] ?? 0, floats[i + 2] ?? 0, floats[i + 3] ?? 0);
      context.fillRect(0, 0, fit.width, fit.height);
      i += OP_WORDS.CLEAR;
    } else if (op === OP.EMPTY) {
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, fit.width, fit.height);
      i += OP_WORDS.EMPTY;
    } else if (op === OP.FILL || op === OP.STROKE) {
      const id = words[i + 1] ?? 0;
      const at = words[i + 2] ?? 0;
      setPlace(context, floats, i, fit);
      const path = id === 0 ? null : keptPath(frame, id, at, scene, tools);
      if (path == null) {
        context.beginPath();
        outline(words, floats, frame.geometry + at, context);
      }
      const style = color(floats[i + 9] ?? 0, floats[i + 10] ?? 0, floats[i + 11] ?? 0);
      context.globalAlpha = floats[i + 12] ?? 1;
      if (op === OP.FILL) {
        context.fillStyle = style;
        if (path == null) context.fill("nonzero");
        else context.fill(path, "nonzero");
        i += OP_WORDS.FILL;
      } else {
        const ends = words[i + 14] ?? 0;
        context.strokeStyle = style;
        context.lineWidth = floats[i + 13] ?? 0;
        context.lineCap = CAPS[(ends & 0xff) - 1] ?? "butt";
        context.lineJoin = JOINS[(ends >> 8) - 1] ?? "miter";
        context.miterLimit = 10;
        if (path == null) context.stroke();
        else context.stroke(path);
        i += OP_WORDS.STROKE;
      }
    } else if (op === OP.PICTURE) {
      const opacity = floats[i + 8] ?? 1;
      if (next === blended || blends[next]?.word !== i) {
        if (place(single, frame, i, scene, fit, tools)) {
          if (box(single, scene, fit)) {
            blended = blendFrom(frame, i, scene, fit, tools);
            next = 0;
          } else drawOne(context, scene, single, opacity);
        }
      }
      const blend = next < blended ? blends[next] : null;
      if (blend?.word === i) {
        drawBlend(context, blend, tools.canvas(CANVAS.BLEND, fit.width, fit.height).image, opacity);
        next += 1;
      }
      i += OP_WORDS.PICTURE;
    } else if (op === OP.AREA) {
      let first = i;
      while (words[first] === OP.AREA) first += OP_WORDS.AREA;
      const blur = words[first] === OP.FOCUS ? scale * (floats[first + 1] ?? 0) : 0;
      const effects = effectsOf(tools.canvas, fit.width, fit.height, scale * scene.info.height, blur);
      let blurred = false;
      while (words[i] === OP.AREA) {
        const areas = areasFrom(frame, i, scene, fit, tools);
        i += areas.length * OP_WORDS.AREA;
        const mask = softMask(effects, areas);
        if (words[i] === OP.FOCUS) {
          focus(effects, context.canvas, mask, scale * (floats[i + 1] ?? 0));
          blurred = true;
          i += OP_WORDS.FOCUS;
        } else {
          const over = color(floats[i + 1] ?? 0, floats[i + 2] ?? 0, floats[i + 3] ?? 0);
          light(effects, context, mask, over, floats[i + 4] ?? 0, blurred);
          i += OP_WORDS.LIGHT;
        }
      }
      if (blurred) lay(effects, context);
    } else if (op === OP.CLIP) {
      const at = words[i + 2] ?? 0;
      context.save();
      setPlace(context, floats, i, fit);
      context.beginPath();
      outline(words, floats, (words[i + 1] === 0 ? frame.geometry : frame.scene) + at, context);
      context.clip("nonzero");
      i += OP_WORDS.CLIP;
    } else if (op === OP.UNCLIP) {
      context.restore();
      i += OP_WORDS.UNCLIP;
    } else {
      throw new Error(`the sampler gave the unknown op ${String(op)}`);
    }
  }
}
