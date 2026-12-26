# ADR 68: The player draws the picture in strips

## Decision

**No canvas on which the player draws the video has more than 2,300,000 pixels.** The player cuts a larger picture into strips.

| Part | What it does |
| --- | --- |
| The sampler (Rust) | Gives the list of commands of one picture, in units of the scene |
| The painter (`paint.ts`) | Draws one list on one canvas. It does not know that its canvas is a part of the picture. |
| The stage (`stage.ts`) | Draws the list one time for each strip, on one hidden canvas. It copies each strip to the canvas of the page before it draws the next one. Then it copies the caption. |
| The limits (`limits.ts`) | The one number, the same for each browser |

The files are in [`packages/aula-player/src/render`](../../packages/aula-player/src/render).

- The strips of a picture have the same number of rows, and each edge is on a whole pixel. So no line shows between two strips.
- A picture of one strip uses the same path: one hidden canvas and one copy.
- All strips, the copies and the caption are in one task. The browser never shows a part of a picture.
- The stills, the thumbnails and the slides are not in strips: the painter draws them on their own canvas.

## Why

Chrome keeps 8 samples for each pixel of a canvas with curves, which is 40 bytes for each pixel. It has a budget for them. When a canvas needs more, Chrome makes the samples again for each picture. This takes about 15 ms at 3840 × 2160.

| Computer | Budget of Chrome | Pixels of one canvas |
| --- | --- | --- |
| 4 GB of memory or more | 256 MiB | 6.7 million |
| Less than 4 GB | 96 MiB | 2.5 million |
| A low-end device | 48 MiB | 1.3 million |

The numbers are in [the source of Chromium](https://chromium.googlesource.com/chromium/src/+/main/gpu/config/skia_limits.cc). The limit of the player is below the second one, and a picture of 1920 × 1080 is still one strip.

## Other ways

| Way | Why not |
| --- | --- |
| A limit for each browser or computer | A page cannot find out the budget. A wrong limit gives the same picture and only takes more time. |
| A measurement in the page | A page cannot time the work of the graphics card without a wait for it, and two visits could draw with different strips. |
| One hidden canvas for each strip | It needs more memory. It was up to 0.9 ms faster in two of five chapters, and the same in the others. |
| One canvas of the page for each strip | The browser can show them at different times. |
