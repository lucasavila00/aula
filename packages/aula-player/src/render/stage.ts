// The stage: the canvas of the page that shows the video. The player never draws a shape on it. It draws the picture in
// strips on one hidden canvas, and copies each strip to the stage before it draws the next one. Then it copies the
// caption over them. So no canvas with shapes has more than `LIMITS.surfacePixels` pixels, at each size of the screen.
import type { FrameCommands } from "aula-engine";

import { clearBars, type Fit, paint, type PaintedScene, type Scratch, type Tools } from "./paint.ts";

type Image = ImageBitmap | OffscreenCanvas;
type Hidden = Scratch<Path2D, OffscreenCanvas>;

/** The strips of a picture of `width`×`height`: how many, and the rows of each. Each has `surfacePixels` pixels or
 * less, or one row. The last one can go below the end of the picture. */
export function stripsOf(width: number, height: number, surfacePixels: number): { count: number; rows: number } {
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
export interface CaptionPicture {
  image: OffscreenCanvas;
  top: number;
}

/** The painter of the stage: it paints one picture of the video, the bars of `fit` and the caption. `surfacePixels` is
 * the limit of the hidden canvas. */
export function stagePainter(surfacePixels: number) {
  const strip = hiddenCanvas();
  const scratch = hiddenCanvas();
  return (
    stage: OffscreenCanvasRenderingContext2D,
    frame: FrameCommands,
    scene: PaintedScene<Path2D, Image>,
    fit: Fit,
    given: Omit<Tools<Path2D, Image>, "scratch">,
    caption: CaptionPicture | null | undefined,
  ): void => {
    const tools = { ...given, scratch };
    const { count, rows } = stripsOf(fit.width, fit.height, surfacePixels);
    const { context, image } = strip(fit.width, rows);
    stage.setTransform(1, 0, 0, 1, 0, 0);
    stage.globalAlpha = 1;
    for (let top = 0; top < count * rows; top += rows) {
      // The first command fills the whole strip: nothing of the strip before it stays.
      paint(context, frame, scene, { ...fit, height: rows, y: fit.y - top }, tools);
      stage.drawImage(image, 0, top);
    }
    clearBars(stage, fit);
    if (caption != null) stage.drawImage(caption.image, 0, caption.top);
  };
}
