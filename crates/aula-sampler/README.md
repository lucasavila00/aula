# aula-sampler

<!-- cargo-rdme start -->

The sampler of aula's scene as a small core WebAssembly module, with no component model and
no imports. The render worker of the web app loads it, gives it the bytes of each scene, and
reads the draw commands of a frame from its memory. The export runs the same sampler as
native code (`aula-build`), so the web app and the export draw the same commands.

The exports, in the order of use:

- `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes: a scene for
  `load`, or the file of a picture for `texture`.
- `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
  bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
- `frame_at(handle, seconds) -> k`: the frame of the scene at `seconds` of the chapter
  (`Clock`, nearest, ties to even), at most its last frame. The player gives seconds; only
  this converts them.
- `frame(handle, k) -> words`: samples frame `k`. `frame_without_chrome(handle, k)` samples
  it without the chrome (the stills of an article, #1284). Its commands are `words` `u32` at
  `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
  `geometry_ptr(handle)`.
- `slide(handle, text, k, camera, chrome) -> words`: samples frame `k` of `handle` scaled
  into the frame's top part, with a solid band across its bottom third and the frame of
  the text scene `text` in the band (a slide, #1262, #1311: the paragraph text with no
  shadow in the same frame), or without text when `text` is `u32::MAX`. The commands are
  at `commands_ptr(handle)`.
- `release(handle)`: frees the sampler.

The header of a loaded scene, read here so that no caller reads the offsets of its file:

- `width(handle)`, `height(handle)`: the size of its frame in pixels. `frames(handle)`: its
  output frames, one more than the last. `background(handle, k)`: component `k` (red, green,
  blue, each 0..=1) of the colour behind everything.
- `words_ptr(handle)`: the address of the words of the scene (its outlines, the data of its
  segments and the values of its keys), a multiple of 4. A command whose path id is not 0
  draws the outline at that word of them; the address stays while the sampler is loaded.
- `pictures(handle)`: its number of pictures. `picture_width(handle, i)` and
  `picture_height(handle, i)`: the size of picture `i` in pixels. `picture_hash_ptr(handle, i)`:
  the address of the SHA-256 of its file (32 bytes). A scene does not have the files of its
  pictures: the caller keeps them by their hash.

The textures of the pictures (`aula-texture`, #896), with the same code as the export:

- `plan(handle, scale) -> pictures`: plans the texture of each picture of the scene for an
  output of `scale` pixels for each pixel of the scene. `planned(i)` is the size of picture
  `i`: `width | height << 16`, or 0 for a picture that never shows.
- `texture(width, height) -> levels`: makes the texture of the staged picture file at
  `width`×`height` (at most the size of a raster file) with its mip chain. Level `l` is
  `level_width(l)`×`level_height(l)` pixels at `level_ptr(l)`: RGBA bytes with straight
  alpha, as `ImageData` takes them. A negative number is an error (`error_ptr`, `error_len`).
  The texture stays until the next `texture` or `texture_free()`.
- `pick(width, height, own_width, own_height, a, b, c, d, levels) -> lod`: the level of a draw
  of a texture whose level 0 is `width`×`height`, for a picture of `own_width`×`own_height`
  pixels with the transform `a b c d` (the pixels of the picture to the pixels of the canvas).
  Its whole part is the level, and the rest is the share of the next level to blend with it.

The pointers are byte addresses in the module's memory. The memory can grow only in `stage`,
`load`, `plan` and `texture`: after them, the caller makes its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
workspace lint `unsafe_code` counts as unsafe.

<!-- cargo-rdme end -->
