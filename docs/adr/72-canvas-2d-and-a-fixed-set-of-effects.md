# ADR 72: Canvas 2D draws the video, and the engine has a fixed set of effects

## Decision

**The player draws with Canvas 2D as long as Canvas 2D can do the job.** WebGL comes for a thing that Canvas 2D cannot do, such as real 3D.

**An effect on the picture is a part of the engine.** The set is small: the light, the blur of the focus, bloom, film grain and vignette.

- A video sets the strength of an effect. It never gives a shader.
- aula has each effect two times: in the browser for the player, and in Rust for the stills and the export. A golden frame compares the two.
- A person who needs another effect adds it to the engine, or makes a fork.

The light and the blur of the focus are built. The other effects are not built yet: [#3380](https://github.com/lucasavila00/aula/issues/3380).

## Why

- **WebGL gave no speed.** In our trial, Canvas 2D and two painters on WebGL2 took about the same time for each picture. [ADR 68](68-the-picture-is-drawn-in-strips.md) has the limit that keeps Canvas 2D fast.
- **The export has no graphics card.** Rust draws it on the processor. A shader of a video would have to run there too, and could give another picture than the player.
- **A fixed set is simple work on pixels,** which we can write in both places and compare.

## Consequences

- We write and maintain each effect two times.
- With no graphics card, an effect is fast only on a small copy of the picture, so the blur is an approximation. At 2560 × 1440, the blur can still be too slow there for 60 pictures each second.
- An author cannot make a look that the set does not have.
- Real 3D opens this decision again, for the browser and for Rust.

## Other ways

| Way | Why not |
| --- | --- |
| All of the video in WebGL2 | It was not faster |
| Shaders in the code of a video | Each one must also run in the export, with no graphics card |
| A browser or a graphics card for the export | Only shaders of a video or real 3D need it |
| The `filter` of Canvas 2D for the blur | Safari does not have it in a worker |
