# aula-sampler

<!-- cargo-rdme start -->

## What it is

What the page gets of a saved video at a time: the drawing commands of its picture, and the samples of its sound. It is a
small core WebAssembly module, with no component model and no imports.

It is one crate because the page loads it as one file. A worker of the page gives it bytes, and reads the commands and the
samples from its memory. The export runs the same code of `aula-scene` as native code, so the page and the file have the
same picture.

## What it refuses

- **A rule about the picture or the sound.** `aula-scene`, `aula-caption` and `aula-sound` have them, because the `aula`
  program needs them too. Here is only what a player adds: which bytes to load next, and which piece of the sound to make.
- **To load a file.** It says which bytes it needs, and the page asks the server for them.
- **To speak.** It says which sentence is next, and `aula-browser-voice` makes the speech.
- **To paint.** The page paints the commands on a canvas.

## What it exports

The exports, in the order of use:

- `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes: a scene for
  `load`, the file of a picture for `texture`, or what a function below calls staged.
- `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
  bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
- `frame(handle, seconds, ambient_seconds, clip) -> words`: samples the picture at exactly `seconds` of the
  chapter, with the ambient motion at its second `ambient_seconds`. The caller chooses the time: a player gives the
  time of each refresh of its screen. A time after the end is the end. With `clip` = 1 the picture of a clip
  shows behind the frame: the frame starts transparent and has only screen space. Its commands are `words` `u32` at
  `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
  `geometry_ptr(handle)`.
- `slide(handle, text, text_seconds, seconds, ambient_seconds) -> words`: samples `handle` at `seconds`,
  scaled into the frame's top part, with a solid band across its bottom third and the text scene
  `text` at `text_seconds` in the band (a slide with a text, #1262, #1311: the paragraph text with no
  shadow in the same frame). The commands are at `commands_ptr(handle)`.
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

The textures of the pictures (`aula_scene::texture`, #896), with the same code as the export:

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

The captions (`aula-caption`), over any picture:

- `caption_outlines()`: takes the staged outlines of the glyphs of the captions. They stay for the next `caption`.
- `caption(size, colors, mark, height) -> words`: the block of the staged numbers of a caption, for a picture `height`
  CSS pixels high on the screen. `size` is 0 small, 1 medium or 2 large, `colors` is 0 white or 1 yellow on dark, and
  `mark` is the index of the spoken word, or `u32::MAX` for none. Its commands are `words` `u32` at
  `caption_commands_ptr()`, and their outlines are `caption_geometry_len()` words at `caption_geometry_ptr()`.

The timeline of a saved video, before it opens:

- `saved_timeline() -> n`: the seconds of the staged list of `u32`: the number of the chapters of the video, the samples of
  each one, then samples of the video. Gives `n` `f64` at `saved_seconds_ptr()`: the samples in a second, the sample and
  the second of the start and of the end of each chapter, then the second of each sample.

The saved video of the page (`saved`), one at a time:

- `saved_open() -> n`: opens the video of the staged JSON of its times (`VideoTimes` of the contract), and gives the
  bytes of the names of its files at `saved_bytes_ptr()`: one name on each line, by the index of the file. A negative
  number is an error, here and in the next functions.
- `saved_stem(index) -> status`: takes the staged WAV file of a stem of the music. `saved_music(…) -> status`: plays the
  music with a mix, when each stem is there.
- `saved_next() -> n`: the sentence to speak next, `n` `u32` at `saved_words_ptr()`: its chapter, its cue, its index
  in the cue, the two samples of its sound, the number of its tokens, the tokens, the frames and the
  word of each token, then the characters of its words. 0 when there is none.
  `saved_speech(chapter, cue, index) -> status`: takes the staged samples (`f32`) of its speech.
- `saved_rate(rate) -> status` and `saved_speed(speed) -> status`: the sound of the player. `saved_place(at)`: its position in seconds.
- `saved_pieces() -> n`: the pieces that the player keeps. `saved_files() -> n`:
  the loaded scenes and pictures, by the index of their file. `saved_plan() -> n`: the number of requests to stop, their
  ids, then the id, the file, the first byte and the last byte of each new request. Each one gives `n` `u32` at
  `saved_words_ptr()`.
- `saved_put(id) -> status`: takes the staged bytes of the answer of request `id`.
- `saved_take(file) -> len`: the bytes of a loaded scene or picture, at `saved_bytes_ptr()`.
- `saved_make() -> n`: makes the next piece of the sound: its `n` bytes of FLAC (the module `flac` of `aula-sound`) are at
  `saved_piece_ptr()`, its index is `saved_piece_index()`, its first sample is `saved_piece_start()` and the number of its
  samples is `saved_piece_samples()`. 0 when no piece can be made now. A negative number is an
  error: a file is not a sound.

The pointers are byte addresses in the module's memory. The memory can grow only in `stage`,
`load`, `plan`, `texture`, `caption` and the `saved` functions: after them, the caller makes its views of the memory again.

The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
workspace lint `unsafe_code` counts as unsafe.

## What it does not do

| Work | Who does it |
| --- | --- |
| Turn a scene into commands, and make the pixels of its pictures | `aula-scene` |
| Break the lines of a caption | `aula-caption` |
| Mix the music and the voice, and change the speed | `aula-sound` |
| Load the module and the files | `aula-engine` and `aula-player`, the packages of the page |
| Play the samples | The package `@beff/aula-voice` |

<!-- cargo-rdme end -->
