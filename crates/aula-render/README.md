# aula-render

<!-- cargo-rdme start -->

The renderer of aula. It draws the frames of a scene (the scene of a
chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.

It has two builds of the same code:

- Native, in the build host (`aula-build`), which draws on all the cores.
- A WebAssembly component (`wit/render.wit`), for the CLI in Node. It is apart from the engine,
  because the web app draws the same commands with Canvas 2D: the browser does not download the
  renderer.

vello_cpu uses the vector instructions of the machine, so the frames of two builds can differ a
little in the rounding of a colour.

To update the text golden picture: `UPDATE_SNAPSHOTS=1 cargo test -p aula-render text_glyphs`,
then look at the PNG and commit it.

<!-- cargo-rdme end -->
