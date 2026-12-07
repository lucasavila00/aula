# aula-core

<!-- cargo-rdme start -->

The object model of the aula videos: shapes, text, colours and animations, after Manim's.
Chapters, kits and the engine build on it.

It is a separate crate because it does no I/O and knows nothing of chapters, narration or
output formats. The engine, the Lottie output, the renderer and the benchmark share it, and each
adds only its own job on top.

<!-- cargo-rdme end -->
