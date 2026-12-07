# aula-render

<!-- cargo-rdme start -->

The renderer of aula, as a WebAssembly component. It draws the frames of a Lottie document: the
pictures for a review, the contact sheets and the frames of a video.

It is a separate component, apart from the engine, because only the CLI draws frames. The web
app plays Lottie in the browser and does not load the renderer, so the browser does not
download it.

<!-- cargo-rdme end -->
