# ADR 72: Canvas 2D draws the video, and the engine has a fixed set of effects

**The player draws with Canvas 2D as long as Canvas 2D can do the job.** WebGL is not faster for these pictures. It is for a thing that Canvas 2D cannot do, such as real 3D, and this decision then opens again.

**An effect on the picture is a part of the engine.** The set is small: the light, and the blur of the focus.

- A video sets the strength of an effect. **It never gives a shader.** The export has no graphics card: a shader of a video would have to run there too, and could give another picture than the player.
- aula has each effect two times: in the browser for the player, and in Rust for the stills and the export.
- The blur is an approximation on a small copy of the picture. It does not use the `filter` of Canvas 2D: Safari does not have it in a worker.
