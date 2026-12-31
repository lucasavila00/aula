# aula-engine

<!-- cargo-rdme start -->

The aula engine as one WebAssembly component. It puts the Rust crates of aula behind one
interface, which the `aula` program loads. The page of a video loads only the sampler
([`aula-sampler`](../aula-sampler)) and the voice ([`aula-browser-voice`](../aula-browser-voice)).

It is a separate crate because it is the boundary between Rust and TypeScript. The TypeScript
layer gives the engine Manim's names, defaults and options. Here every argument is required and
checked, and every rule that a chapter breaks is an error with its diagnostic. A thrown
JavaScript value becomes a diagnostic here too: the crates below know nothing of WebAssembly, of
JavaScript or of the stack of V8.

<!-- cargo-rdme end -->
