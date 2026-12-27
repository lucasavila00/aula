// The light of the camera on a picture that is on a canvas: `softMask` makes its mask, and `light` puts the colour of the
// light over the picture where the mask is 0. The export does the same steps (crates/aula-render/src/light.rs): a change
// here is a change there.
//
// A soft mask has no detail, so it is on a canvas of about 480×270 pixels, at each size of the screen. It changes nothing
// outside a box around its areas: the light is one flat colour there, so only the box is made larger.
//
// There is no `filter`: Safari does not have it. The canvas of the picture gets only rectangles and copies of another
// canvas. No shape is drawn on it, so it can be as large as the screen (docs/adr/68-the-picture-is-drawn-in-strips.md).

import type { ContextLike, PathLike, Scratch } from "./paint.ts";

/** The hidden canvases of the painter, by their number. */
export const CANVAS = {
  /** The levels of the pictures are blended on it. */
  BLEND: 0,
  /** The mask of the light, and one area of it. */
  MASK: 1,
  AREA: 2,
  /** The light over the picture. */
  LIGHT: 3,
  /** The light over the picture, at two times the small size. */
  MIDDLE: 4,
  /** The smaller copies of a mask: each has half the size of the one before it. */
  LEVELS: 5,
} as const;

/** The rows of a mask, about: the width and the height are a multiple of `BLOCK`. */
const ROWS = 270;

/** A box in a mask starts and ends at a multiple of this, so its halves have no part of a pixel. */
const BLOCK = 16;

/** A box in a picture, in pixels. The light uses no lists of numbers: they make objects for each picture. */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

type Canvases<P extends PathLike, I> = (canvas: number, width: number, height: number) => Scratch<P, I>;

/** A picture that gets a light: its canvases, the size of the picture, and that of its mask. */
export interface Lit<P extends PathLike, I> {
  canvases: Canvases<P, I>;
  width: number;
  height: number;
  small: { width: number; height: number };
}

/** The light of a picture of `width`×`height` pixels, in which the frame of the video has `rows` rows. */
export function litOf<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  width: number,
  height: number,
  rows: number,
): Lit<P, I> {
  const small = (size: number): number => BLOCK * Math.ceil((size * ROWS) / rows / BLOCK);
  return { canvases, width, height, small: { width: small(width), height: small(height) } };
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

/** A mask: an opacity in `box`, in its pixels. It is 0 around the box. */
export interface Mask<I> {
  image: I;
  box: Box;
}

const times = ({ x, y, width, height }: Box, by: number): Box => ({
  x: x * by,
  y: y * by,
  width: width * by,
  height: height * by,
});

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

/** Puts `strength` of `color` over `picture` where `mask` is 0. */
export function light<P extends PathLike, I>(
  lit: Lit<P, I>,
  picture: ContextLike<P, I>,
  mask: Mask<I>,
  color: string,
  strength: number,
): void {
  const { canvases, width, height, small } = lit;
  const { box } = mask;
  // Around the box.
  const inside = pixelsOf(lit, box);
  const { x, y } = inside;
  const [right, bottom] = [x + inside.width, y + inside.height];
  flat(picture, color, strength, 0, 0, width, y);
  flat(picture, color, strength, 0, bottom, width, height - bottom);
  flat(picture, color, strength, 0, y, x, inside.height);
  flat(picture, color, strength, right, y, width - right, inside.height);
  if (inside.width === 0 || inside.height === 0) return;
  // In the box.
  const part = canvases(CANVAS.LIGHT, small.width, small.height);
  const more = bordered(box);
  clear(part.context, more);
  flat(part.context, color, strength, more.x, more.y, more.width, more.height);
  put(part.context, mask.image, box, box, 1, "destination-out");
  // The smooth step ends at two times the size of the mask, and each pixel of it is then a square: nobody sees it in a
  // soft edge, and it takes a third of the time with no graphics card.
  const middle = canvases(CANVAS.MIDDLE, 2 * small.width, 2 * small.height);
  const large = times(more, 2);
  clear(middle.context, large);
  put(middle.context, part.image, more, large, 1, "source-over");
  const across = (2 * small.width) / width;
  const down = (2 * small.height) / height;
  const from = { x: x * across, y: y * down, width: inside.width * across, height: inside.height * down };
  picture.imageSmoothingEnabled = false;
  put(picture, middle.image, from, inside, 1, "source-over");
  picture.imageSmoothingEnabled = true;
}

/** A box of the mask in whole pixels of the picture. */
function pixelsOf<P extends PathLike, I>({ width, height, small }: Lit<P, I>, box: Box): Box {
  const across = width / small.width;
  const down = height / small.height;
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
  lit: Lit<P, I>,
  from: Scratch<P, I>,
  box: Box,
  level: number,
  left: number,
): void {
  if (left <= 0) return;
  const { canvases, small } = lit;
  const side = (size: number): number => Math.ceil(size / 2 ** (level + 1));
  const to = canvases(CANVAS.LEVELS + level, side(small.width), side(small.height));
  const half = times(box, 0.5);
  clear(to.context, half);
  put(to.context, from.image, box, half, 1, "source-over");
  soften(lit, to, half, level + 1, (left - 1) / 4);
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
export function softMask<P extends PathLike, I>(lit: Lit<P, I>, areas: readonly SoftArea<P, I>[]): Mask<I> {
  const { canvases, width, height, small } = lit;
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
    soften(lit, area, box, 0, ((softEdge * down) / 4) ** 2);
    put(mask.context, area.image, box, box, share, "lighter");
  }
  return { image: mask.image, box };
}
