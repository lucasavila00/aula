// The picture of the next video, on a canvas of the end screen (end-screen.tsx). The paint worker paints it from the scene of
// the thumbnail, in the pixels of the canvas.

import type { NextPicture } from "../saved/protocol.ts";

/** The background of a picture, as a colour of CSS, and whether a dark text is easier to read on it than a white one. */
export interface Field {
  readonly color: string;
  readonly pale: boolean;
}

/** The field with no picture: the box of the player. */
export const EMPTY: Field = { color: "var(--aula-stage)", pale: false };

/** The field of the background `parts` (red, green and blue, from 0 to 1). */
function fieldOf(parts: readonly number[]): Field {
  const [red = 0, green = 0, blue = 0] = parts.map((part) =>
    part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
  );
  // The relative luminance of WCAG. At 0.18, black and white have the same contrast.
  const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return { color: `rgb(${parts.map((part) => String(Math.round(part * 255))).join(" ")})`, pale: light > 0.18 };
}

/** Paints the picture that `paintPicture` gives for a width on `canvas`, in the pixels of its box, and again when the box gets another size. `painted`
 * gets the field around the picture: a next video whose files did not load has a title and no picture. The function that it returns stops it. */
export function paintNextPicture(
  paintPicture: (width: number) => Promise<NextPicture | null | undefined>,
  canvas: HTMLCanvasElement,
  painted: (field: Field) => void,
): () => void {
  let shown = 0;
  let paints = false;
  let stopped = false;
  const paint = async (): Promise<void> => {
    if (paints) return;
    paints = true;
    for (;;) {
      const ratio = canvas.ownerDocument.defaultView?.devicePixelRatio ?? 1;
      const width = Math.round(canvas.clientWidth * ratio);
      // A box that does not show has no size.
      if (stopped || width === 0 || width === shown) break;
      const next = await paintPicture(width);
      shown = width;
      if (next == null) {
        painted(EMPTY);
        continue;
      }
      const { picture, background } = next;
      canvas.width = picture.width;
      canvas.height = picture.height;
      canvas.getContext("bitmaprenderer")?.transferFromImageBitmap(picture);
      painted(fieldOf(background));
    }
    paints = false;
  };
  const Observer = canvas.ownerDocument.defaultView?.ResizeObserver;
  const observer = Observer == null ? null : new Observer(() => void paint());
  observer?.observe(canvas);
  return () => {
    stopped = true;
    observer?.disconnect();
  };
}
