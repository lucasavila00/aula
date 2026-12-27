/** The limits of the painting. They are the same in each browser: a page cannot find out what a browser can hold. */
export const LIMITS = {
  /** The most pixels of one hidden canvas on which the player draws a picture of the video. Chrome keeps 8 samples for
   * each pixel of a canvas with curves, and makes them again for each picture when they are larger than its budget. This
   * is below the budget of 96 MiB of a computer with less than 4 GB (docs/adr/73-a-slow-computer-gets-fewer-pixels.md). */
  surfacePixels: 2_300_000,
} as const;
