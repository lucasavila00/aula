// The bitmaps of the pictures of a chapter (SVG, PNG), which the bitmap worker (src/workers/bitmap-worker.ts) makes with
// the Rust code of the export (crates/aula-scene/src/texture.rs). The paint worker sends one job at a time through a port, and gets the
// bitmaps: so it paints the video while they are made.

import type { Capabilities, Capability } from "@beff/diy";
import { type AssetsCapability, getSamplerMemoized, type RunStorageCapability } from "aula-engine";

/** The file of a picture, and the size of its largest bitmap in pixels. */
export interface BitmapJob {
  file: Uint8Array;
  width: number;
  height: number;
}

/** Makes the bitmaps of a picture: the largest one first, and each other one half as large as the one before it. A file
 * with fewer pixels than the job asks for gives its own size. */
export type MakeBitmaps = (job: BitmapJob) => Promise<ImageBitmap[]>;

/** The bitmap worker, for the paint worker. It takes one job at a time. */
export type BitmapsCapability = Capability<"bitmaps", { make: MakeBitmaps }>;

/** Does the jobs of the port `port`, in the bitmap worker. */
export function serveBitmaps(
  capabilities: Capabilities<AssetsCapability | RunStorageCapability>,
  port: MessagePort,
): void {
  // Nothing catches the error of a picture that does not decode: the page then shows its error screen (serve.ts).
  const answer = async ({ file, width, height }: BitmapJob): Promise<void> => {
    const levels = (await getSamplerMemoized(capabilities)).texture(file, width, height);
    const bitmaps = await Promise.all(
      levels.map((level) => createImageBitmap(new ImageData(level.pixels, level.width, level.height))),
    );
    port.postMessage(bitmaps, bitmaps);
  };
  port.addEventListener("message", ({ data }: MessageEvent<BitmapJob>) => void answer(data));
  port.start();
}

/** The bitmap worker at the other end of `port`, in the paint worker. */
export function bitmapsAt(port: MessagePort): MakeBitmaps {
  let done: ((bitmaps: ImageBitmap[]) => void) | null | undefined = null;
  port.addEventListener("message", ({ data }: MessageEvent<ImageBitmap[]>) => done?.(data));
  port.start();
  return (job) =>
    new Promise((resolve) => {
      done = resolve;
      port.postMessage(job);
    });
}
