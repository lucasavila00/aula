// The stage: the canvas of the page that shows the video. The player never draws a shape on it. It draws the picture in
// strips on one hidden canvas, and copies each strip to the stage before it draws the next one. Then it copies the
// caption over them. So no canvas with shapes has more than `LIMITS.surfacePixels` pixels, at each size of the screen.
import type { FrameCommands } from "aula-engine";

import { clearBars, type Fit, paint, type PaintedScene, type Scratch, type Tools } from "./paint.ts";

type Image = ImageBitmap | OffscreenCanvas;
type Hidden = Scratch<Path2D, OffscreenCanvas>;

/** The strips of a picture of `width`×`height`: how many, and the rows of each. Each has `surfacePixels` pixels or
 * less, or one row. The last one can go below the end of the picture. */
function stripsOf(width: number, height: number, surfacePixels: number): { count: number; rows: number } {
  const count = Math.ceil(height / Math.max(1, Math.floor(surfacePixels / width)));
  return { count, rows: Math.ceil(height / count) };
}

/** A hidden canvas, which keeps its size while the size that is asked for is the same. */
export function hiddenCanvas(): (width: number, height: number) => Hidden {
  let hidden: Hidden | null | undefined = null;
  return (width, height) => {
    if (hidden == null) {
      const image = new OffscreenCanvas(width, height);
      const context = image.getContext("2d");
      if (context == null) throw new Error("the worker has no Canvas 2D");
      hidden = { context, image };
    } else if (hidden.image.width !== width || hidden.image.height !== height) {
      hidden.image.width = width;
      hidden.image.height = height;
    }
    return hidden;
  };
}

/** The picture of a caption, and its first row on the stage, in whole pixels. */
interface CaptionPicture {
  image: OffscreenCanvas;
  top: number;
}

/** The painter of the stage: it paints one picture of the video, the bars of `fit` and the caption. `surfacePixels` is
 * the limit of a hidden canvas, which `hidden` makes. */
export function stagePainter(
  surfacePixels: number,
  given: Omit<Tools<Path2D, Image>, "scratch">,
  hidden: typeof hiddenCanvas,
) {
  const strip = hidden();
  const tools = { ...given, scratch: hidden() };
  /** The fit of the strip that it paints now: one record for all the strips. */
  const at: Fit = { width: 0, height: 0, scale: 0, x: 0, y: 0 };
  return (
    stage: OffscreenCanvasRenderingContext2D,
    frame: FrameCommands,
    scene: PaintedScene<Path2D, Image>,
    fit: Fit,
    caption: CaptionPicture | null | undefined,
  ): void => {
    const { count, rows } = stripsOf(fit.width, fit.height, surfacePixels);
    const { context, image } = strip(fit.width, rows);
    at.width = fit.width;
    at.height = rows;
    at.scale = fit.scale;
    at.x = fit.x;
    stage.setTransform(1, 0, 0, 1, 0, 0);
    stage.globalAlpha = 1;
    for (let top = 0; top < count * rows; top += rows) {
      // The first command fills the whole strip: nothing of the strip before it stays.
      at.y = fit.y - top;
      paint(context, frame, scene, at, tools);
      stage.drawImage(image, 0, top);
    }
    clearBars(stage, fit);
    if (caption != null) stage.drawImage(caption.image, 0, caption.top);
  };
}
