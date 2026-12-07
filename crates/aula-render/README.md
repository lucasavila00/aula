# aula-render

<!-- cargo-rdme start -->

The renderer of aula, as a WebAssembly component. It draws the frames of a scene (the scene of a
chapter from `aula-scene`): the pictures for a review, the contact sheets and the frames of a
video. The sampler of `aula-scene` gives the commands of a frame, and vello_cpu draws them.

It is a separate component, apart from the engine, because only the CLI draws frames. The web
app draws the same commands with Canvas 2D in the browser and does not load the renderer, so
the browser does not download it.

<!-- cargo-rdme end -->
