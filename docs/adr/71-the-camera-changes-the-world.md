# ADR 71: The camera changes the world, and nothing on the screen

## Decision

**An object is in world space or in screen space.** There is no third place, and no object has its own rule.

| Place | What is in it | The camera |
| --- | --- | --- |
| World space | Each object that a chapter adds | Moves it, lights it, blurs it |
| Screen space | A logo (`s.addFixedInFrameMobjects`), and always the notice | Never changes it |

**The camera has four parts.**

| Part | Who |
| --- | --- |
| The ambient motion: the slow movement of the world | aula. A chapter chooses its kind one time (`ambientMotion`). No move changes it, and it continues during a camera move. |
| The camera move, the light, the focus | The author |

- **"Camera" is the camera of the author.** The slow movement has only the name "ambient motion", also in the engine.
- **There is no mask API.** The author names the parts to light, or gives a shape. There is no painting, no picture as a mask, and no adding or subtracting.
- **Bloom, film grain and vignette are not the camera.** They are the post-processing: they change the complete picture, with the things in screen space.
- **No title stays on the picture.** The title of a chapter is on its card, and fades out with it.

**The order of the drawing:**

1. The world, with its focus and its light. The camera move and the ambient motion move it, and the last fade covers it.
2. The zoomed display ([The zoomed camera](../../packages/aula-method/reference/chapters.md#the-zoomed-camera)). The light does not change it.
3. The things in screen space.
4. The post-processing.
5. The captions.

The focus and the post-processing are decided and not built yet: [#3389](https://github.com/lucasavila00/aula/issues/3389), [#3380](https://github.com/lucasavila00/aula/issues/3380).

## Why

- **One question has one answer.** "Does the camera change this object?" depends only on its place. A title that stayed on the picture needed its own rule in each new part of the camera.
- **The author says what is important.** "A camera with a light and a focus" is about the parts of the picture. A mask is about pixels.
- **The two APIs have two jobs.** The camera shows where to look. The post-processing gives the video its look.
- **The slow movement is good with no work.** The author does not have to add it to each camera move.

## Consequences

- A person who starts an MP4 in the middle of a chapter does not see its title. The player shows it in its list of chapters.
- The picture is flat, so the focus has no depth: it is sharp in a shape and blurred outside.

## Other ways

| Way | Why not |
| --- | --- |
| A mask API, as in an image editor | It is not "a camera with a light and a focus" |
| "Frame" or "lens" as the name of the place of a logo | The frame is the rectangle of the camera, as in Manim. "World space" and "screen space" are the usual words. |
| Bloom in `s.camera` | It is not about a part that the author names |
