# aula-bench

<!-- cargo-rdme start -->

The benchmark of the Rust engine. It runs one fixed chapter through the engine, the scene, the
sampler and the draw, and measures the time and the allocations of each part, so that a change that makes the
engine slower, or makes it allocate more, shows as a number.

It is a separate crate because aula does not ship it. Its allocation counter is also a library:
the tests of other crates use it to show that their hot paths do not allocate.

<!-- cargo-rdme end -->
