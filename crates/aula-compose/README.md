# aula-compose

<!-- cargo-rdme start -->

A build tool that joins two WebAssembly components into one. The engine component imports
eSpeak NG, and the eSpeak NG component exports it: this tool plugs the second into the first, as
`wac plug` does, with the same library.

It is a separate crate because it runs on the build machine, not in aula. The engine build
calls it through cargo, so a checkout needs no other tool to build the engine.

<!-- cargo-rdme end -->
