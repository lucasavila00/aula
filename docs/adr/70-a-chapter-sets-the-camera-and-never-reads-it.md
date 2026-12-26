# ADR 70: A chapter sets the camera and the effects, and never reads them

## Decision

**Only an object in the picture can be read.** The camera (the frame, the light, the focus) and the post-processing (bloom, film grain, vignette) are only set. A read, such as `s.camera.frame.width`, is a type error.

| | The camera | The post-processing |
| --- | --- | --- |
| At the start of a chapter | New: the full picture, no light, no focus | The last value of the chapters before it. In the first chapter, the value of the theme. |
| `m.Restore` goes to | The start of the chapter | The value of the theme |
| Can be read | No | No |

A chapter saves only its own changes of the post-processing. aula joins them in the order of the chapters.

| Command | The chapters that it runs |
| --- | --- |
| `aula check <chapter>` | Only this chapter. So no check reads a value that comes from another chapter. |
| `aula preview <chapter>`, and a jump to a chapter in `aula dev` | This chapter, and the ones before it without drawing them |
| A build and an export | All |

The light, the focus and the post-processing are decided and not built yet: [#3389](https://github.com/lucasavila00/aula/issues/3389), [#3380](https://github.com/lucasavila00/aula/issues/3380). Until the post-processing is built, `aula preview <chapter>` runs only this chapter.

## Why

- **A chapter runs alone.** The chapters run in any order, and at the same time ([ADR 2](02-worker-pool.md), [ADR 16](16-lazy-entries.md)). A chapter that reads a value of an earlier chapter could not do that. With no read, only the picture needs the order: the code and the checks do not.
- **A look can grow over the video.** Each chapter can add a little to a value that stays.
- **One rule is easy to learn.** A read of the camera would be safe, because the camera starts new. But then the camera and the post-processing would have two rules.

## Consequences

- Code from Manim that reads the frame does not compile. `scale(0.5)` replaces `frame.width / 2`.
- To follow an object, the code reads the object and sets the camera: `s.camera.frame.addUpdater((frame) => frame.moveTo(ball))`.
- A camera move cannot continue from one chapter into the next.
- When a chapter is moved or removed, the look of the chapters after it can change, with no error.
- The preview of one chapter takes longer, and an error in a chapter before it stops the preview.

## Other ways

| Way | Why not |
| --- | --- |
| The camera can be read, and the post-processing cannot | Two rules |
| A change of the post-processing ends with its chapter | A look cannot grow over the video |
| A function of the author gives the start values | They are a small number of values, and the theme has them |
