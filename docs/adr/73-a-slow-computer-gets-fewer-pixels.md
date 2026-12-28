# ADR 73: The player limits the pixels that it draws

## A canvas with shapes has a limit

No canvas on which the player draws shapes of the video has more pixels than [one limit](../../packages/aula-player/src/render/limits.ts). The player cuts a larger picture into strips, draws each one on a hidden canvas, and copies it to [the canvas of the page](../../packages/aula-player/src/render/stage.ts). Chrome has a budget of memory for a canvas with curves, and is slow above it.

- The limit is the same in each browser and on each computer. A page cannot find out the budget, and a limit that is too low gives the same picture.
- All strips are in one task and on one hidden canvas.

## A slow computer gets fewer pixels

While a video plays, the player can draw it with fewer pixels than the screen shows. A video that does not play always has all its pixels.

- The viewer picks the resolution in the menu. The first value is **Auto**.
- **Fewer pictures come first.** A slow computer goes down to about 30 pictures a second, and the picture keeps all its pixels.
- **Then Auto goes down in small steps:** 100%, 75% and 50% of the width and of the height. It takes a step when there are fewer than about 30 pictures a second. When 50% does not help, it goes back to the size before, because the pixels were not the cause.
- **Auto never goes up again inside a video that got faster.** The size would change again and again on a computer near the limit.

[`resolution.ts`](../../packages/aula-player/src/render/resolution.ts) has the numbers.

The captions always have all the pixels of the screen, on their own canvas.
