// What comes after a video (`AfterVideo` of crates/aula-contract, the one rule): the list of a static site has it for each
// of its videos, and a page of aula-cloud sends it to the player in its frame (`aula-after` of frame-host.ts). The screen at
// the end of a video (pages/end-screen.tsx) shows it. The paint worker paints the picture of the next video, from the scene
// of its thumbnail, in the pixels of the screen.

import type { AfterVideo, NextVideo } from "aula-contract";
import type { Capabilities } from "@beff/diy";
import type { Listing } from "aula-engine";

import { shownAt } from "./library.ts";
import { type PageStart, videoOf } from "./page-start.ts";
import { getVideosMemoized, type VideosIo } from "./saved/page-videos.ts";

/** What comes after a video, with what the page needs to show it. */
export type ShownAfter = AfterVideo<NextVideo>;

/** What comes after the video `localId` of the static site of `listing`, whose root is `root`. */
export function afterVideo(
  site: PageStart,
  listing: Listing,
  root: URL,
  localId: string,
): ShownAfter | null | undefined {
  const shown = shownAt(listing, localId);
  const after = shown?.kind === "video" ? shown.video.after : null;
  if (after == null || after.type === "end") return after;
  const player = videoOf(site, after.next);
  const link = new URL(`${player.localId}/`, root).href;
  return { ...after, next: { title: player.title, link, files: site.files, player } };
}

/** The background of a picture, as a colour of CSS, and whether a dark text is easier to read on it than a white one. */
export interface Field {
  readonly color: string;
  readonly pale: boolean;
}

/** The field of the background `parts` (red, green and blue, from 0 to 1). */
export function fieldOf(parts: readonly number[]): Field {
  const [red = 0, green = 0, blue = 0] = parts.map((part) =>
    part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4,
  );
  // The relative luminance of WCAG. At 0.18, black and white have the same contrast.
  const light = 0.2126 * red + 0.7152 * green + 0.0722 * blue;
  return { color: `rgb(${parts.map((part) => String(Math.round(part * 255))).join(" ")})`, pale: light > 0.18 };
}

/** Paints the picture of `next` on `canvas`, in the pixels of its box, and again when the box gets another size. `painted`
 * gets the field around the picture. The function that it returns stops it. */
export function paintNextPicture(
  capabilities: Capabilities<VideosIo>,
  canvas: HTMLCanvasElement,
  { files, player }: NextVideo,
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
      const { picture, background } = await getVideosMemoized(capabilities).picture(files, player.thumbnail, width);
      shown = width;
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
