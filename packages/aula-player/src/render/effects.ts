// The effects on a picture that is on a canvas: `focus` blurs it and `light` darkens it, each where its mask is 0, and
// `lay` puts the blurred picture over it. The export does the same steps (crates/aula-render/src/effects.rs): a change
// here is a change there.
//
// It is the blur of a game: a small copy of the picture gets smaller, soft, and larger again. A strong blur has no
// detail, so its copy has about 480×270 pixels, at each size of the screen. The pixels of that copy show in a weak blur,
// for example at the start of a transition: its copy has about 960×540 pixels. A mask is always soft, and it has the
// small size. The large picture is read by two draws, and written one time for all the effects together. A mask changes
// nothing outside a box around its areas. A light alone is one flat colour there, and it reads and stretches nothing.
//
// There is no `filter`: Safari does not have it. The canvas of the picture gets only rectangles and copies of another
// canvas. No shape is drawn on it, so it can be as large as the screen (docs/adr/73-a-slow-computer-gets-fewer-pixels.md).

import type { ContextLike, PathLike, Scratch } from "./paint.ts";

/** The hidden canvases of the painter, by their number. */
export const CANVAS = {
  /** The levels of the pictures are blended on it. */
  BLEND: 0,
  /** The mask of an effect, and one area of it. */
  MASK: 1,
  AREA: 2,
  /** The light over the picture. */
  LIGHT: 3,
  /** What goes over the picture, at two times its small size. */
  MIDDLE: 4,
  /** The small blurred copy of the picture, and then the light on it. */
  BLURRED: 5,
  /** Half the small copy, and a pass on it. */
  HALF: 6,
  PASSED: 7,
  /** The smaller copies of a mask: each has half the size of the one before it. */
  LEVELS: 8,
} as const;

/** The rows of a mask and of the small copy for a strong blur, about: the width and the height are a multiple of
 * `BLOCK`. The copy for a weak blur is two times as large. */
const ROWS = 270;

/** A box in a small copy starts and ends at a multiple of this, so its halves have no part of a pixel. */
const BLOCK = 16;

/** The variance of a small copy that is large again, in pixels of the small copy. */
const OWN = 0.3;

/** The variance of the step to half the small size and back, and that of the two passes on it with a reach of 1. */
const HALF = 2.6;
const PASSES = 8;

/** A box in a picture, in pixels. The effects use no lists of numbers: they make objects for each picture. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The size of a canvas, in pixels. */
type Size = Pick<Box, "width" | "height">;

type Canvases<P extends PathLike, I> = (canvas: number, width: number, height: number) => Scratch<P, I>;

/** A picture that the effects change: its canvases, the size of the picture, that of a mask, and how many times as large
 * the copy for the blur is. */
export interface Effects<P extends PathLike, I> {
  canvases: Canvases<P, I>;
  width: number;
  height: number;
  small: Size;
  times: 1 | 2;
}

/** The effects of a picture of `width`×`height` pixels, in which the frame of the video has `rows` rows. `blur` is the
 * size of the `focus` that comes, 0 for none. */
export function effectsOf<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  width: number,
  height: number,
  rows: number,
  blur: number,
): Effects<P, I> {
  const small = (size: number): number => BLOCK * Math.ceil((size * ROWS) / rows / BLOCK);
  // The large copy takes each blur that its two passes can make.
  const weak = blur > 0 && ((blur * 2 * ROWS) / rows) ** 2 <= OWN + HALF + PASSES;
  return { canvases, width, height, small: { width: small(width), height: small(height) }, times: weak ? 2 : 1 };
}

/** One shape of a mask: `fill` fills it on a context that has `transform`, its own pixels to those of the picture. */
export interface SoftArea<P extends PathLike, I> {
  transform: [number, number, number, number, number, number];
  /** The box around the shape, in the pixels of the picture. */
  box: Box;
  /** The width of the soft edge, in pixels of the picture. */
  softEdge: number;
  /** How much of the mask it is. */
  share: number;
  fill: (context: ContextLike<P, I>) => void;
}

/** A mask: an opacity in `box`, in pixels of the small copy. It is 0 around the box. */
export interface Mask<I> {
  image: I;
  box: Box;
}

const clamp = (x: number): number => Math.min(Math.max(x, 0), 1);

const whole = (width: number, height: number): Box => ({ x: 0, y: 0, width, height });

const times = ({ x, y, width, height }: Box, by: number): Box => ({
  x: x * by,
  y: y * by,
  width: width * by,
  height: height * by,
});

/** All of the copy of the picture for the blur. */
const copyOf = <P extends PathLike, I>({ small, times: by }: Effects<P, I>): Box =>
  whole(small.width * by, small.height * by);

/** `box` with `BORDER` pixels more on each side: the browser smooths the edge of a copy, and the edge is then outside. */
const BORDER = 2;
const bordered = ({ x, y, width, height }: Box): Box => ({
  x: x - BORDER,
  y: y - BORDER,
  width: width + 2 * BORDER,
  height: height + 2 * BORDER,
});

/** Clears the box of `context`. */
function clear<P extends PathLike, I>(context: ContextLike<P, I>, { x, y, width, height }: Box): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.clearRect(x, y, width, height);
}

/** Draws the box `from` of `image` on the box `onto` of `context`, with `alpha`. */
function put<P extends PathLike, I>(
  context: ContextLike<P, I>,
  image: I,
  from: Box,
  onto: Box,
  alpha: number,
  operation: GlobalCompositeOperation,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = alpha;
  context.globalCompositeOperation = operation;
  context.imageSmoothingQuality = "low";
  context.drawImage(image, from.x, from.y, from.width, from.height, onto.x, onto.y, onto.width, onto.height);
}

/** Fills a rectangle of `context` with `color`. */
function flat<P extends PathLike, I>(
  context: ContextLike<P, I>,
  color: string,
  alpha: number,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = alpha;
  context.globalCompositeOperation = "source-over";
  context.fillStyle = color;
  context.fillRect(x, y, width, height);
}

/** Fills all of a canvas of `width`×`height` pixels with `color`, but not its box. */
function around<P extends PathLike, I>(
  context: ContextLike<P, I>,
  color: string,
  strength: number,
  width: number,
  height: number,
  box: Box,
): void {
  const right = box.x + box.width;
  const bottom = box.y + box.height;
  flat(context, color, strength, 0, 0, width, box.y);
  flat(context, color, strength, 0, bottom, width, height - bottom);
  flat(context, color, strength, 0, box.y, box.x, box.height);
  flat(context, color, strength, right, box.y, width - right, box.height);
}

/** Makes `to` (`width`×`height`) the mean of two copies of `image`: one moved by `x` and `y` pixels of `to`, and one to
 * the other side. One copy has only 4 pixels of a larger picture for each new one, and a thin line would then flicker
 * when it moves. It adds two halves: a half that goes over a full copy loses a little light each time, because the browser
 * rounds down. The halves are 128 and 127 steps of a channel, so their sum is 1. */
function mean<P extends PathLike, I>(
  { context }: Scratch<P, I>,
  image: I,
  from: Box,
  width: number,
  height: number,
  x: number,
  y: number,
): void {
  put(context, image, from, { x, y, width, height }, 128 / 255, "copy");
  put(context, image, from, { x: -x, y: -y, width, height }, 127 / 255, "lighter");
  borders(context, image, from, width, height);
}

/** Fills the borders of `context` (`width`×`height`) with `image`, 2 pixels wide. Copies that are moved do not cover them. */
function borders<P extends PathLike, I>(
  context: ContextLike<P, I>,
  image: I,
  from: Box,
  width: number,
  height: number,
): void {
  const across = from.width / width;
  const down = from.height / height;
  const border = (x: number, y: number, w: number, h: number): void => {
    const part = { x: x * across, y: y * down, width: w * across, height: h * down };
    put(context, image, part, { x, y, width: w, height: h }, 1, "destination-over");
  };
  border(0, 0, width, 2);
  border(0, height - 2, width, 2);
  border(0, 0, 2, height);
  border(width - 2, 0, 2, height);
}

/** Takes `part` of all that is on a canvas of `width`×`height` pixels away. */
function fade<P extends PathLike, I>(context: ContextLike<P, I>, part: number, width: number, height: number): void {
  if (part === 0) return;
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = part;
  context.globalCompositeOperation = "destination-out";
  context.fillRect(0, 0, width, height);
}

/** Blurs the picture `picture` where `mask` is 0, with the standard deviation `size`, in pixels of the picture. The
 * result is not yet over the picture: see `lay`. */
export function focus<P extends PathLike, I>(effects: Effects<P, I>, picture: I, mask: Mask<I>, size: number): void {
  const { canvases, width, height } = effects;
  const { width: w, height: h } = copyOf(effects);
  const half = whole(w / 2, h / 2);
  const copy = canvases(CANVAS.BLURRED, w, h);
  const smaller = canvases(CANVAS.HALF, half.width, half.height);
  const passed = canvases(CANVAS.PASSED, half.width, half.height);
  // Each mean is across the other diagonal, so the blur is as wide in each direction.
  mean(copy, picture, whole(width, height), w, h, -h / height, -h / height);
  mean(smaller, copy.image, whole(w, h), half.width, half.height, 0.5, -0.5);
  const variance = ((size * h) / height) ** 2;
  const left = variance - OWN;
  // The reach of the passes gives the size of the blur, and a part of the way back gives a smaller one.
  const reach = clamp((left - HALF) / PASSES);
  mean(passed, smaller.image, half, half.width, half.height, -reach, -reach);
  mean(smaller, passed.image, half, half.width, half.height, reach, -reach);
  // The shares are whole steps of a channel, and their sum is 1: the browser rounds each one, and a flat colour stays.
  const steps = Math.round(255 * clamp(left / HALF));
  const part = steps / 255;
  const first = Math.ceil(steps / 2) / 255;
  fade(copy.context, part, w, h);
  put(copy.context, smaller.image, half, { x: -1, y: -1, width: w, height: h }, first, "lighter");
  put(copy.context, smaller.image, half, { x: 1, y: 1, width: w, height: h }, part - first, "lighter");
  borders(copy.context, smaller.image, half, w, h);
  // A size below that of the small copy shows only a part of it.
  fade(copy.context, 1 - clamp(variance / OWN), w, h);
  put(copy.context, mask.image, mask.box, times(mask.box, effects.times), 1, "destination-out");
}

/** Puts `strength` of `color` over the picture where `mask` is 0. With `blurred`, it goes over the `focus`, and `lay` puts
 * the two over the picture. */
export function light<P extends PathLike, I>(
  effects: Effects<P, I>,
  picture: ContextLike<P, I>,
  mask: Mask<I>,
  color: string,
  strength: number,
  blurred: boolean,
): void {
  const { canvases, width, height, small } = effects;
  const { box } = mask;
  const part = canvases(CANVAS.LIGHT, small.width, small.height);
  const more = bordered(box);
  clear(part.context, more);
  flat(part.context, color, strength, more.x, more.y, more.width, more.height);
  put(part.context, mask.image, box, box, 1, "destination-out");
  if (blurred) {
    const copy = copyOf(effects);
    const { context } = canvases(CANVAS.BLURRED, copy.width, copy.height);
    const large = times(box, effects.times);
    around(context, color, strength, copy.width, copy.height, large);
    put(context, part.image, box, large, 1, "source-over");
  } else {
    around(picture, color, strength, width, height, pixelsOf(width, height, small, box));
    stretch(effects, picture, part.image, small, box);
  }
}

/** Lays the `focus`, and the `light` on it, over `picture`. A picture of two times the copy or less needs only the smooth
 * step of `stretch`. */
export function lay<P extends PathLike, I>(effects: Effects<P, I>, picture: ContextLike<P, I>): void {
  const copy = copyOf(effects);
  const { image } = effects.canvases(CANVAS.BLURRED, copy.width, copy.height);
  const { width, height } = effects;
  if (height <= 2 * copy.height) put(picture, image, copy, whole(width, height), 1, "source-over");
  else stretch(effects, picture, image, copy, copy);
}

/** Draws the box of `image`, a small copy of the size `size`, over `picture`. The smooth step ends at two times that
 * size, and each pixel of it is then a square: nobody sees it in a soft picture, and it takes a third of the time with
 * no graphics card. */
function stretch<P extends PathLike, I>(
  { canvases, width, height }: Effects<P, I>,
  picture: ContextLike<P, I>,
  image: I,
  size: Size,
  box: Box,
): void {
  const onto = pixelsOf(width, height, size, box);
  // A copy of no pixel is an error.
  if (onto.width === 0 || onto.height === 0) return;
  const middle = canvases(CANVAS.MIDDLE, 2 * size.width, 2 * size.height);
  const more = bordered(box);
  const large = times(more, 2);
  clear(middle.context, large);
  put(middle.context, image, more, large, 1, "source-over");
  const across = (2 * size.width) / width;
  const down = (2 * size.height) / height;
  const from = { x: onto.x * across, y: onto.y * down, width: onto.width * across, height: onto.height * down };
  picture.imageSmoothingEnabled = false;
  put(picture, middle.image, from, onto, 1, "source-over");
  picture.imageSmoothingEnabled = true;
}

/** A box of a small copy of the size `size` in whole pixels of a picture of `width`×`height` pixels. */
function pixelsOf(width: number, height: number, size: Size, box: Box): Box {
  const across = width / size.width;
  const down = height / size.height;
  const x = Math.round(box.x * across);
  const y = Math.round(box.y * down);
  return {
    x,
    y,
    width: Math.round((box.x + box.width) * across) - x,
    height: Math.round((box.y + box.height) * down) - y,
  };
}

/** Makes the box of the mask `from` soft by the variance `left`, in its pixels: it gets half the size, and then its own
 * size again. The next step does the same with the half. */
function soften<P extends PathLike, I>(
  effects: Effects<P, I>,
  from: Scratch<P, I>,
  box: Box,
  level: number,
  left: number,
): void {
  if (left <= 0) return;
  const { canvases, small } = effects;
  const side = (size: number): number => Math.ceil(size / 2 ** (level + 1));
  const to = canvases(CANVAS.LEVELS + level, side(small.width), side(small.height));
  const half = times(box, 0.5);
  clear(to.context, half);
  put(to.context, from.image, box, half, 1, "source-over");
  soften(effects, to, half, level + 1, (left - 1) / 4);
  // The sum of the two parts: `source-over` is not a sum when there is an opacity.
  const part = Math.min(left, 1);
  from.context.globalAlpha = part;
  from.context.globalCompositeOperation = "destination-out";
  from.context.fillRect(box.x, box.y, box.width, box.height);
  put(from.context, to.image, half, box, part, "lighter");
}

/** A side of the box of a mask of `most` pixels, for areas that go from `from` to `to`: its start and its end. */
const startOf = (from: number, most: number): number => Math.min(Math.max(BLOCK * Math.floor(from / BLOCK), 0), most);
const endOf = (to: number, start: number, most: number): number =>
  Math.min(Math.max(BLOCK * Math.ceil(to / BLOCK), start), most);

/** The mask with the sum of `areas`, each with its soft edge. */
export function softMask<P extends PathLike, I>(effects: Effects<P, I>, areas: readonly SoftArea<P, I>[]): Mask<I> {
  const { canvases, width, height, small } = effects;
  const across = small.width / width;
  const down = small.height / height;
  let left = Infinity;
  let top = Infinity;
  let right = -Infinity;
  let bottom = -Infinity;
  for (const { box, softEdge } of areas) {
    // The soft edge ends before its own width from the outline. The smaller copies need some pixels more.
    const more = softEdge * down + 4;
    left = Math.min(left, box.x * across - more);
    top = Math.min(top, box.y * down - more);
    right = Math.max(right, (box.x + box.width) * across + more);
    bottom = Math.max(bottom, (box.y + box.height) * down + more);
  }
  const x = startOf(left, small.width);
  const y = startOf(top, small.height);
  const box: Box = {
    x,
    y,
    width: endOf(right, x, small.width) - x,
    height: endOf(bottom, y, small.height) - y,
  };
  const mask = canvases(CANVAS.MASK, small.width, small.height);
  clear(mask.context, box);
  // A shape out of the picture has no pixel in it, and a copy of no pixel is an error.
  if (box.width === 0 || box.height === 0) return { image: mask.image, box };
  for (const { transform, softEdge, share, fill } of areas) {
    const area = canvases(CANVAS.AREA, small.width, small.height);
    const { context } = area;
    clear(context, box);
    const [a, b, c, d, e, f] = transform;
    context.setTransform(a * across, b * down, c * across, d * down, e * across, f * down);
    context.globalAlpha = 1;
    context.globalCompositeOperation = "source-over";
    context.fillStyle = "#fff";
    fill(context);
    // The outline is in the middle of the edge, which is 4 standard deviations.
    context.setTransform(1, 0, 0, 1, 0, 0);
    soften(effects, area, box, 0, ((softEdge * down) / 4) ** 2);
    put(mask.context, area.image, box, box, share, "lighter");
  }
  return { image: mask.image, box };
}
