// The effects on a picture that is on a canvas: `focus` blurs it and `light` darkens it, each where its mask is 0, and
// `lay` puts the blurred picture over it. The export does the same steps (crates/aula-render/src/effects.rs): a change
// here is a change there.
//
// It is the blur of a game: a small copy of the picture gets smaller, soft, and larger again. A blur has no detail, so
// all the work is on canvases of about 480×270 pixels, at each size of the screen. The large picture is read by two
// draws, and written one time for all the effects together. A mask changes nothing outside a box around its areas. A
// light alone is one flat colour there, and it reads and stretches nothing.
//
// There is no `filter`: Safari does not have it. The canvas of the picture gets only rectangles and copies of another
// canvas. No shape is drawn on it, so it can be as large as the screen (docs/adr/68-the-picture-is-drawn-in-strips.md).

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
  /** What goes over the picture, at two times the small size. */
  MIDDLE: 4,
  /** The small blurred copy of the picture, and then the light on it. */
  BLURRED: 5,
  /** Half the small copy, and a pass on it. */
  HALF: 6,
  PASSED: 7,
  /** The smaller copies of a mask: each has half the size of the one before it. */
  LEVELS: 8,
} as const;

/** The rows of a small copy, about: the width and the height are a multiple of `BLOCK`. */
const ROWS = 270;

/** A box in a small copy starts and ends at a multiple of this, so its halves have no part of a pixel. */
const BLOCK = 16;

/** The variance of a small copy that is large again, in pixels of the small copy. */
const OWN = 0.3;

/** The variance of the step to half the small size and back, and that of the two passes on it with a reach of 1. */
const HALF = 2.6;
const PASSES = 8;

/** A width and a height, in pixels. */
type Size = readonly [number, number];

/** The left, the top, the width and the height, in pixels. */
export type Box = readonly [number, number, number, number];

type Canvases<P extends PathLike, I> = (canvas: number, width: number, height: number) => Scratch<P, I>;

/** A picture that the effects change: its canvases, the size of the picture, and that of its small copy. */
export interface Effects<P extends PathLike, I> {
  canvases: Canvases<P, I>;
  width: number;
  height: number;
  small: Size;
}

/** The effects of a picture of `width`×`height` pixels, in which the frame of the video has `rows` rows. */
export function effectsOf<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  width: number,
  height: number,
  rows: number,
): Effects<P, I> {
  const small = (size: number): number => BLOCK * Math.ceil((size * ROWS) / rows / BLOCK);
  return { canvases, width, height, small: [small(width), small(height)] };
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

const whole = ([width, height]: Size): Box => [0, 0, width, height];

const times = ([x, y, width, height]: Box, by: number): Box => [x * by, y * by, width * by, height * by];

/** `box` with `BORDER` pixels more on each side: the browser smooths the edge of a copy, and the edge is then outside. */
const BORDER = 2;
const bordered = ([x, y, width, height]: Box): Box => [x - BORDER, y - BORDER, width + 2 * BORDER, height + 2 * BORDER];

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
  context.drawImage(image, ...from, ...onto);
}

/** Fills the box of `context` with `color`. */
function flat<P extends PathLike, I>(context: ContextLike<P, I>, color: string, box: Box, alpha: number): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = alpha;
  context.globalCompositeOperation = "source-over";
  context.fillStyle = color;
  context.fillRect(...box);
}

/** Fills all of a canvas of the size `size` with `color`, but not its box. */
function around<P extends PathLike, I>(
  context: ContextLike<P, I>,
  color: string,
  [width, height]: Size,
  [x, y, w, h]: Box,
  alpha: number,
): void {
  flat(context, color, [0, 0, width, y], alpha);
  flat(context, color, [0, y + h, width, height - y - h], alpha);
  flat(context, color, [0, y, x, h], alpha);
  flat(context, color, [x + w, y, width - x - w, h], alpha);
}

/** Makes `to` the mean of two copies of `image`: one moved by `x` and `y` pixels of `to`, and one to the other side.
 * One copy has only 4 pixels of a larger picture for each new one, and a thin line would then flicker when it moves. */
function mean<P extends PathLike, I>(
  { context }: Scratch<P, I>,
  image: I,
  source: Size,
  [width, height]: Size,
  x: number,
  y: number,
): void {
  put(context, image, whole(source), [x, y, width, height], 1, "copy");
  put(context, image, whole(source), [-x, -y, width, height], 0.5, "source-over");
  // The moved copies do not cover the borders: there, the copy that is not moved is under them.
  const [across, down] = [source[0] / width, source[1] / height];
  const borders: Box[] = [
    [0, 0, width, 2],
    [0, height - 2, width, 2],
    [0, 0, 2, height],
    [width - 2, 0, 2, height],
  ];
  for (const border of borders) {
    const [left, top, w, h] = border;
    put(context, image, [left * across, top * down, w * across, h * down], border, 1, "destination-over");
  }
}

/** Blurs the picture `picture` where `mask` is 0, with the standard deviation `size`, in pixels of the picture. The
 * result is not yet over the picture: see `lay`. */
export function focus<P extends PathLike, I>(effects: Effects<P, I>, picture: I, mask: Mask<I>, size: number): void {
  const { canvases, width, height, small } = effects;
  const [w, h] = small;
  const half: Size = [w / 2, h / 2];
  const copy = canvases(CANVAS.BLURRED, ...small);
  const smaller = canvases(CANVAS.HALF, ...half);
  const passed = canvases(CANVAS.PASSED, ...half);
  // Each mean is across the other diagonal, so the blur is as wide in each direction.
  mean(copy, picture, [width, height], small, -h / height, -h / height);
  mean(smaller, copy.image, small, half, 0.5, -0.5);
  const variance = ((size * h) / height) ** 2;
  const left = variance - OWN;
  // The reach of the passes gives the size of the blur, and a part of the way back gives a smaller one.
  const reach = clamp((left - HALF) / PASSES);
  mean(passed, smaller.image, half, half, -reach, -reach);
  mean(smaller, passed.image, half, half, reach, -reach);
  const part = clamp(left / HALF) / 2;
  put(copy.context, smaller.image, whole(half), [-1, -1, w, h], part / (1 - part), "source-over");
  put(copy.context, smaller.image, whole(half), [1, 1, w, h], part, "source-over");
  // A size below that of the small copy shows only a part of it.
  copy.context.setTransform(1, 0, 0, 1, 0, 0);
  copy.context.globalAlpha = 1 - clamp(variance / OWN);
  copy.context.globalCompositeOperation = "destination-out";
  copy.context.fillRect(0, 0, w, h);
  put(copy.context, mask.image, mask.box, mask.box, 1, "destination-out");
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
  const part = canvases(CANVAS.LIGHT, ...small);
  part.context.setTransform(1, 0, 0, 1, 0, 0);
  part.context.clearRect(...bordered(box));
  flat(part.context, color, bordered(box), strength);
  put(part.context, mask.image, box, box, 1, "destination-out");
  if (blurred) {
    const { context } = canvases(CANVAS.BLURRED, ...small);
    around(context, color, small, box, strength);
    put(context, part.image, box, box, 1, "source-over");
  } else {
    around(picture, color, [width, height], pixelsOf(effects, box), strength);
    stretch(effects, picture, part.image, box);
  }
}

/** Lays the `focus`, and the `light` on it, over `picture`. */
export function lay<P extends PathLike, I>(effects: Effects<P, I>, picture: ContextLike<P, I>): void {
  const { canvases, small } = effects;
  stretch(effects, picture, canvases(CANVAS.BLURRED, ...small).image, whole(small));
}

/** A box of the small copy in whole pixels of the picture. */
function pixelsOf<P extends PathLike, I>({ width, height, small }: Effects<P, I>, [x, y, w, h]: Box): Box {
  const [across, down] = [width / small[0], height / small[1]];
  const [left, top] = [Math.round(x * across), Math.round(y * down)];
  return [left, top, Math.round((x + w) * across) - left, Math.round((y + h) * down) - top];
}

/** Draws the box of `image`, a small copy, over `picture`. The smooth step ends at two times the small size, and each
 * pixel of it is then a square: nobody sees it in a soft picture, and it takes a third of the time with no graphics
 * card. */
function stretch<P extends PathLike, I>(effects: Effects<P, I>, picture: ContextLike<P, I>, image: I, box: Box): void {
  const { canvases, width, height, small } = effects;
  const middle = canvases(CANVAS.MIDDLE, 2 * small[0], 2 * small[1]);
  const large = times(bordered(box), 2);
  middle.context.setTransform(1, 0, 0, 1, 0, 0);
  middle.context.clearRect(...large);
  put(middle.context, image, bordered(box), large, 1, "source-over");
  const onto = pixelsOf(effects, box);
  const [across, down] = [(2 * small[0]) / width, (2 * small[1]) / height];
  const from: Box = [onto[0] * across, onto[1] * down, onto[2] * across, onto[3] * down];
  picture.imageSmoothingEnabled = false;
  put(picture, middle.image, from, onto, 1, "source-over");
  picture.imageSmoothingEnabled = true;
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
  const to = canvases(CANVAS.LEVELS + level, side(small[0]), side(small[1]));
  const half = times(box, 0.5);
  to.context.setTransform(1, 0, 0, 1, 0, 0);
  to.context.clearRect(...half);
  put(to.context, from.image, box, half, 1, "source-over");
  soften(effects, to, half, level + 1, (left - 1) / 4);
  // The sum of the two parts: `source-over` is not a sum when there is an opacity.
  const part = Math.min(left, 1);
  from.context.globalAlpha = part;
  from.context.globalCompositeOperation = "destination-out";
  from.context.fillRect(...box);
  put(from.context, to.image, half, box, part, "lighter");
}

/** The start and the length of a side of the box of a mask that has `from` to `to`, in a small copy of `most` pixels. */
function sideOf(from: number, to: number, most: number): readonly [number, number] {
  const start = Math.min(Math.max(BLOCK * Math.floor(from / BLOCK), 0), most);
  return [start, Math.min(Math.max(BLOCK * Math.ceil(to / BLOCK), start), most) - start];
}

/** The mask with the sum of `areas`, each with its soft edge. */
export function softMask<P extends PathLike, I>(effects: Effects<P, I>, areas: readonly SoftArea<P, I>[]): Mask<I> {
  const { canvases, width, height, small } = effects;
  const [across, down] = [small[0] / width, small[1] / height];
  // The soft edge ends before its own width from the outline. The smaller copies need some pixels more.
  const more = ({ softEdge }: SoftArea<P, I>): number => softEdge * down + 4;
  const [left, w] = sideOf(
    Math.min(...areas.map((area) => area.box[0] * across - more(area))),
    Math.max(...areas.map((area) => (area.box[0] + area.box[2]) * across + more(area))),
    small[0],
  );
  const [top, h] = sideOf(
    Math.min(...areas.map((area) => area.box[1] * down - more(area))),
    Math.max(...areas.map((area) => (area.box[1] + area.box[3]) * down + more(area))),
    small[1],
  );
  const box: Box = [left, top, w, h];
  const mask = canvases(CANVAS.MASK, ...small);
  mask.context.setTransform(1, 0, 0, 1, 0, 0);
  mask.context.clearRect(...box);
  // A shape out of the picture has no pixel in it, and a copy of no pixel is an error.
  if (w === 0 || h === 0) return { image: mask.image, box };
  for (const { transform, softEdge, share, fill } of areas) {
    const area = canvases(CANVAS.AREA, ...small);
    const { context } = area;
    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(...box);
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
