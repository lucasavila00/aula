# aula-sampler

<!-- cargo-rdme start -->

The sampler of aula's scene as a small core WebAssembly module, with no component model and
no imports. The render worker of the web app loads it, gives it the bytes of each scene, and
reads the draw commands of a frame from its memory. The export runs the same sampler in the
renderer component, so the web app and the export draw the same commands.

The exports, in the order of use:

- `stage(len) -> ptr`: the place in memory where the caller writes the `len` bytes of a scene.
- `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
  bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
- `frame(handle, k) -> words`: samples frame `k`. Its commands are `words` `u32` at
  `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
  `geometry_ptr(handle)`.
- `release(handle)`: frees the sampler.

The pointers are byte addresses in the module's memory. The memory can grow only in `stage`
and `load`: after them, the caller makes its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
workspace lint `unsafe_code` counts as unsafe.

<!-- cargo-rdme end -->
