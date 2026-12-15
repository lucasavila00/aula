# aula-engine

<!-- cargo-rdme start -->

The aula engine as one WebAssembly component. It puts the Rust crates of aula behind one
interface, which the CLI and the browser both load.

It is a separate crate because it is the boundary between Rust and TypeScript. The TypeScript
layer gives the engine Manim's names, defaults and options. Here every argument is required and
checked, and every rule that a chapter breaks is an error with its diagnostic. The crates below
know nothing of WebAssembly or of JavaScript.

<!-- cargo-rdme end -->
