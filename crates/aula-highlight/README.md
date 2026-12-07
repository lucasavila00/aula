# aula-highlight

<!-- cargo-rdme start -->

Syntax highlighting of the source code that `m.Code` shows. It uses syntect with the syntaxes
and themes of bat, and a regex engine in pure Rust, so that it builds for WebAssembly.

It is a separate crate to keep a large dependency and its data apart from the engine. The
engine component calls it, and no other crate needs it.

<!-- cargo-rdme end -->
