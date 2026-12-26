# aula-sampler

<!-- cargo-rdme start -->

The sampler of aula's scene as a small core WebAssembly module, with no component model and
no imports. The render worker of the web app loads it, gives it the bytes of each scene, and
reads the draw commands of the picture at a time in seconds from its memory. The export runs the same sampler as
native code (`aula-runtime`), so the web app and the export draw the same commands.

The exports, in the order of use:

- `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes: a scene for
  `load`, or the file of a picture for `texture`.
- `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
  bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
- `frame(handle, seconds, ambient_seconds) -> words`: samples the picture at exactly `seconds` of the
  chapter, with the ambient motion at its second `ambient_seconds`. The caller chooses the time: a player gives the
  time of each refresh of its screen. A time after the end is the end.
  `frame_without_chrome(handle, seconds, ambient_seconds)` samples
  it without the chrome (the stills of an article, #1284). Its commands are `words` `u32` at
  `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
  `geometry_ptr(handle)`.
- `slide(handle, text, text_seconds, seconds, ambient_seconds, chrome) -> words`: samples `handle` at `seconds`,
  scaled into the frame's top part, with a solid band across its bottom third and the text scene
  `text` at `text_seconds` in the band (a slide, #1262, #1311: the paragraph text with no
  shadow in the same frame), or without text when `text` is `u32::MAX`. The commands are
  at `commands_ptr(handle)`.
- `release(handle)`: frees the sampler.

The header of a loaded scene, read here so that no caller reads the offsets of its file:

- `width(handle)`, `height(handle)`: the size of its frame in pixels. `seconds(handle)`: its
  length. `background(handle, k)`: component `k` (red, green,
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

The timeline of a saved video, before it opens:

- `saved_timeline() -> n`: the seconds of the staged list of `u32`: the number of the chapters of the video, the samples of
  each one, then samples of the video. Gives `n` `f64` at `saved_seconds_ptr()`: the samples in a second, the sample and
  the second of the start and of the end of each chapter, then the second of each sample.

The saved video of the page (`aula_stage::saved`), one at a time:

- `saved_open() -> n`: opens the video of the staged JSON of its times (`VideoTimes` of the contract), and gives the
  bytes of the names of its files at `saved_bytes_ptr()`: one name on each line, by the index of the file. A negative
  number is an error, here and in the next functions.
- `saved_stem(index) -> status`: takes the staged WAV file of a stem of the music. `saved_music(…) -> status`: plays the
  music with a mix, when each stem is there.
- `saved_next() -> n`: the sentence to speak next, `n` `u32` at `saved_words_ptr()`: its chapter, its cue, its index
  in the cue, the two samples of its sound, its tokens, then the frames of each token. 0 when there is none.
  `saved_speech(chapter, cue, index) -> status`: takes the staged samples (`f32`) of its speech.
- `saved_rate(rate) -> status` and `saved_speed(speed) -> status`: the sound of the player. `saved_place(at)`: its position in seconds.
- `saved_pieces() -> n`: the pieces that the player keeps. `saved_files() -> n`:
  the loaded scenes and pictures, by the index of their file. `saved_plan() -> n`: the number of requests to stop, their
  ids, then the id, the file, the first byte and the last byte of each new request. Each one gives `n` `u32` at
  `saved_words_ptr()`.
- `saved_put(id) -> status`: takes the staged bytes of the answer of request `id`.
- `saved_loading() -> 0 or 1`: whether a request is in work.
- `saved_take(file) -> len`: the bytes of a loaded scene or picture, at `saved_bytes_ptr()`.
- `saved_make() -> n`: makes the next piece of the sound: its `n` samples (`f32`) are at `saved_piece_ptr()`, its index is
  `saved_piece_index()` and its first sample is `saved_piece_start()`. 0 when no piece can be made now. A negative number is an
  error: a file is not a sound.

The pointers are byte addresses in the module's memory. The memory can grow only in `stage`,
`load`, `plan`, `texture` and the `saved` functions: after them, the caller makes its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
workspace lint `unsafe_code` counts as unsafe.

<!-- cargo-rdme end -->
