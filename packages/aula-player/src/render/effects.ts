// The effects on a picture that is on a canvas: `blur`, `softMask` and `mix`. The export does the same steps on the
// bytes of the picture (crates/aula-render/src/effects.rs), so the two have the same picture: a change here is a change
// there.
//
// A blur and a mask are small: a pixel of them covers `1 << halvings` pixels of the picture on each axis. A half of a
// picture with `imageSmoothingQuality = "low"` is the mean of 2 × 2 pixels in each browser, and the way back is a
// straight line between two pixels. The blur runs on the small picture, in passes: a pass is the mean of the picture
// moved a little to one side and to the other side, so a flat colour stays the same colour. There is no `filter`: Safari
// does not have it.
//
// The canvas of the picture gets only copies of small canvases. No shape is drawn on it, so it can be as large as the
// screen (docs/adr/68-the-picture-is-drawn-in-strips.md).

import type { ContextLike, PathLike, Scratch } from "./paint.ts";

/** The hidden canvases of the painter, by their number. */
export const CANVAS = {
  /** The levels of the pictures are blended on it. */
  BLEND: 0,
  /** The mask of an effect with two or more areas. */
  MASK: 1,
  /** One area of a mask, before its sum, and the canvas of its passes. */
  AREA: 2,
  AREA_PASS: 3,
  /** What an effect puts over the picture, with the mask taken away. */
  OVER: 4,
  /** The small copies of the picture: one for each halving, from this number on. The last one is of the passes. */
  SMALL: 5,
} as const;

type Canvases<P extends PathLike, I> = (canvas: number, width: number, height: number) => Scratch<P, I>;

/** The most halvings. */
const HALVINGS = 5;
/** The pixels of a small mask around the picture: an area goes on outside the picture, and its soft edge too. */
const MARGIN = 16;
/** The part of the variance of a blur that each pass has, on each axis. */
const PASSES = [0.125, 0.25, 0.625] as const;

/** One shape of a mask: `fill` fills it on a context that has `transform`, its own pixels to those of the picture. */
export interface SoftArea<P extends PathLike, I> {
  transform: [number, number, number, number, number, number];
  /** The width of the soft edge, in pixels. */
  softEdge: number;
  /** How much of the mask it is. */
  share: number;
  fill: (context: ContextLike<P, I>) => void;
}

/** A small picture, or a small mask with its margin. */
interface Small<P extends PathLike, I> {
  on: Scratch<P, I>;
  width: number;
  height: number;
  halvings: number;
}

/** The halvings before a blur of `size`: it is then 1.5 to 3 pixels of the small picture. */
const halvingsOf = (size: number): number =>
  Math.min(Math.max(Math.floor(Math.log2(Math.max(size, 1) / 1.5)), 1), HALVINGS);

/** The variance that `halvings` and the way back give, in the pixels of the picture. */
function ownVariance(halvings: number): number {
  const area = 4 ** halvings;
  return (area - 1) / 12 + area / 6;
}

/** How much of a blur of `size` shows: a size below the least one shows only a part of it. */
export const blurShare = (size: number): number => Math.min((size * size) / ownVariance(1), 1);

/** How far the pass with `part` of the variance moves the small picture to each side, for a blur of `size` after
 * `halvings`. A move by a part of a pixel is a mix of two pixels, so a move by `n + rest` has the variance
 * `n² + (2 n + 1) rest`. */
function moveOf(part: number, size: number, halvings: number): number {
  const variance = (part * Math.max(size * size - ownVariance(halvings), 0)) / 4 ** halvings;
  const whole = Math.floor(Math.sqrt(variance));
  return whole + (variance - whole * whole) / (2 * whole + 1);
}

/** Makes `context` ready for copies of canvases. */
function copies<P extends PathLike, I>(context: ContextLike<P, I>): void {
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.globalAlpha = 1;
  context.globalCompositeOperation = "source-over";
  context.imageSmoothingQuality = "low";
}

/** Blurs `small` with the passes, on the canvas `other` in turn. `opaque`: a picture with no opacity. Its edges stay
 * as they are. */
function passes<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  small: Small<P, I>,
  other: number,
  size: number,
  opaque: boolean,
): Small<P, I> {
  const { width, height, halvings } = small;
  let from = small.on;
  let to = canvases(other, width, height);
  for (const down of [0, 1]) {
    for (const part of PASSES) {
      const move = moveOf(part, size, halvings);
      if (move <= 1 / 512) continue;
      const { context } = to;
      copies(context);
      if (opaque) {
        context.drawImage(from.image, 0, 0, width, height);
        context.drawImage(from.image, down === 0 ? -move : 0, down === 0 ? 0 : -move, width, height);
      } else {
        context.clearRect(0, 0, width, height);
        context.globalCompositeOperation = "lighter";
        context.globalAlpha = 0.5;
        context.drawImage(from.image, down === 0 ? -move : 0, down === 0 ? 0 : -move, width, height);
      }
      context.globalAlpha = 0.5;
      context.drawImage(from.image, down === 0 ? move : 0, down === 0 ? 0 : move, width, height);
      [from, to] = [to, from];
    }
  }
  return { on: from, width, height, halvings };
}

/** A small copy of `picture`, `width`×`height` pixels, with a blur of the standard deviation `size` in pixels. */
export function blur<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  picture: I,
  width: number,
  height: number,
  size: number,
): Small<P, I> {
  const halvings = halvingsOf(size);
  let from = picture;
  let [w, h] = [width, height];
  let on: Scratch<P, I> | null | undefined;
  for (let k = 0; k < halvings; k++) {
    const [toWidth, toHeight] = [Math.ceil(w / 2), Math.ceil(h / 2)];
    on = canvases(CANVAS.SMALL + k, toWidth, toHeight);
    copies(on.context);
    // The last pixel covers half a pixel more when the size is odd: a copy that is a little too large is below it.
    if (w % 2 === 1 || h % 2 === 1) on.context.drawImage(from, 0, 0, w, h, 0, 0, toWidth, toHeight);
    on.context.drawImage(from, 0, 0, w, h, 0, 0, w / 2, h / 2);
    from = on.image;
    [w, h] = [toWidth, toHeight];
  }
  if (on == null) throw new Error("a blur has one halving or more");
  return passes(canvases, { on, width: w, height: h, halvings }, CANVAS.SMALL + HALVINGS, size, true);
}

/** The mask of a picture of `width`×`height`: the sum of `areas`, each with its soft edge, as an opacity. */
export function softMask<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  areas: readonly SoftArea<P, I>[],
  width: number,
  height: number,
): Small<P, I> {
  // The outline is in the middle of the edge, which is 4 standard deviations.
  const halvings = halvingsOf(Math.min(...areas.map((area) => area.softEdge / 4)));
  const scale = 2 ** halvings;
  const w = Math.ceil(width / scale) + 2 * MARGIN;
  const h = Math.ceil(height / scale) + 2 * MARGIN;
  const one = (area: SoftArea<P, I>): Small<P, I> => {
    const on = canvases(CANVAS.AREA, w, h);
    const { context } = on;
    copies(context);
    context.clearRect(0, 0, w, h);
    const [a, b, c, d, e, f] = area.transform;
    context.setTransform(a / scale, b / scale, c / scale, d / scale, e / scale + MARGIN, f / scale + MARGIN);
    context.fillStyle = "#fff";
    area.fill(context);
    return passes(canvases, { on, width: w, height: h, halvings }, CANVAS.AREA_PASS, area.softEdge / 4, false);
  };
  const [first] = areas;
  if (areas.length === 1 && first != null) return one(first);
  const on = canvases(CANVAS.MASK, w, h);
  copies(on.context);
  on.context.clearRect(0, 0, w, h);
  for (const area of areas) {
    const made = one(area);
    on.context.globalCompositeOperation = "lighter";
    on.context.globalAlpha = area.share;
    on.context.drawImage(made.on.image, 0, 0, w, h);
  }
  return { on, width: w, height: h, halvings };
}

/** Mixes `over` (a colour, or a blurred copy) over the `context` of a picture: `strength` of it where `mask` is 0, and
 * none where it is 1. */
export function mix<P extends PathLike, I>(
  canvases: Canvases<P, I>,
  context: ContextLike<P, I>,
  over: string | Small<P, I>,
  mask: Small<P, I>,
  strength: number,
): void {
  const halvings = typeof over === "string" ? mask.halvings : over.halvings;
  const width = typeof over === "string" ? mask.width - 2 * MARGIN : over.width;
  const height = typeof over === "string" ? mask.height - 2 * MARGIN : over.height;
  const on = canvases(CANVAS.OVER, width, height);
  copies(on.context);
  if (typeof over === "string") {
    on.context.fillStyle = over;
    on.context.fillRect(0, 0, width, height);
  } else on.context.drawImage(over.on.image, 0, 0, width, height);
  on.context.globalCompositeOperation = "destination-out";
  // The pixels of the mask, in pixels of `over`.
  const scale = 2 ** (mask.halvings - halvings);
  on.context.drawImage(mask.on.image, -MARGIN * scale, -MARGIN * scale, mask.width * scale, mask.height * scale);
  copies(context);
  context.globalAlpha = strength;
  context.drawImage(on.image, 0, 0, width * 2 ** halvings, height * 2 ** halvings);
}
