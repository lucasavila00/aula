# ADR 73: A slow computer gets fewer pixels

## Decision

**While a video plays, the player can draw the picture with fewer pixels than the screen shows.** The browser makes it larger. A video that does not play always has all its pixels.

The menu has a row for it: Advanced → Resolution.

| Value | Width and height of the picture |
| --- | --- |
| Auto (the first value) | 100%, or 50% on a computer that is too slow for 100% |
| 100%, 75%, 50%, 25% | What the viewer picks. The player keeps it for the next visit. |

## How Auto decides

Auto counts the pictures of each second of play. The goal is the rate of the screen, and at most 120.

| Step | Rule |
| --- | --- |
| Go to 50% | 5 seconds with less than 80% of the goal, one after the other, in one chapter |
| Look at the result | The mean of the next 5 seconds |
| Stay at 50% | The mean is 80% of the goal or more, or 1.25 times the mean before |
| Go back to 100% | The result is less than that. The pixels were not the cause. Auto tries again in the next chapter. |

- Auto never goes up again inside a video that got faster. It starts again at 100% for a new video and for a new size of the player.
- A stage whose shorter side has less than 1080 pixels always has 100%.
- A second does not count when the computer has other work, for example when it makes the voice or loads the next chapter.

The rules are in [`resolution.ts`](../../packages/aula-player/src/render/resolution.ts).

## The caption

The caption has its own canvas over the picture, with all the pixels of the screen. Small text at 50% is hard to read.

## Other ways

| Way | Why not |
| --- | --- |
| A measurement of each paint | The time of a paint in the worker does not contain the work of the browser after it. |
| 75% as a step of Auto | It saves less, and each step needs a new measurement. |
| Up again inside a video | The size would change again and again on a computer that is near the limit. |
| The size of the last visit | The computer can have less work today. The measurement takes 6 seconds. |
