# ADR 70: A chapter sets the camera, and never reads it

## Decision

**Only an object in the picture can be read.** The camera (the frame, the light, the focus) is only set. A read, such as `s.camera.frame.width`, is a type error.

- At the start of a chapter the camera is new: the full picture, no light and no focus.
- `m.Restore` goes back to the start of the chapter.

## Why

- **A chapter runs alone.** The chapters run in any order, and at the same time ([ADR 2](02-worker-pool.md), [ADR 16](16-lazy-entries.md)). So a chapter gets nothing from the camera of an earlier chapter.
- **One rule is easy to learn.** The code reads the objects, and sets the camera.

## Consequences

- Code from Manim that reads the frame does not compile. `scale(0.5)` replaces `frame.width / 2`.
- To follow an object, the code reads the object and sets the camera: `s.camera.frame.addUpdater((frame) => frame.moveTo(ball))`.
- A camera move cannot continue from one chapter into the next.

## Other ways

| Way | Why not |
| --- | --- |
| The camera keeps its values in the next chapter | A chapter could not run alone |
