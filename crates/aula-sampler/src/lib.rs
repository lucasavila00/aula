//! # What it is
//!
//! What the page gets of a saved video at a time: the drawing commands of its picture, and the samples of its sound. It is a
//! small core WebAssembly module, with no component model and no imports.
//!
//! It is one crate because the page loads it as one file. A worker of the page gives it bytes, and reads the commands and the
//! samples from its memory. The export runs the same code of `aula-scene` as native code, so the page and the file have the
//! same picture.
//!
//! # What it refuses
//!
//! - **A rule about the picture or the sound.** `aula-scene`, `aula-caption` and `aula-sound` have them, because the `aula`
//!   program needs them too. Here is only what a player adds: which bytes to load next, and which piece of the sound to make.
//! - **To load a file.** It says which bytes it needs, and the page asks the server for them.
//! - **To speak.** It says which sentence is next, and `aula-browser-voice` makes the speech.
//! - **To paint.** The page paints the commands on a canvas.
//!
//! # What it exports
//!
//! The exports, in the order of use:
//!
//! - `stage(len) -> ptr`: the place in memory where the caller writes `len` bytes: a scene for
//!   `load`, the file of a picture for `texture`, or what a function below calls staged.
//! - `load() -> handle`: the sampler of the staged scene. A negative handle is an error: the
//!   bytes at `error_ptr()` (`error_len()` of them, UTF-8) say why.
//! - `frame(handle, seconds, ambient_seconds, clip) -> words`: samples the picture at exactly `seconds` of the
//!   chapter, with the ambient motion at its second `ambient_seconds`. The caller chooses the time: a player gives the
//!   time of each refresh of its screen. A time after the end is the end. With `clip` = 1 the picture of a clip
//!   shows behind the frame: the frame starts transparent and has only screen space. Its commands are `words` `u32` at
//!   `commands_ptr(handle)`; the outlines between keys are `geometry_len(handle)` words at
//!   `geometry_ptr(handle)`.
//! - `slide(handle, text, text_seconds, seconds, ambient_seconds) -> words`: samples `handle` at `seconds`,
//!   scaled into the frame's top part, with a solid band across its bottom third and the text scene
//!   `text` at `text_seconds` in the band (a slide with a text, #1262, #1311: the paragraph text with no
//!   shadow in the same frame). The commands are at `commands_ptr(handle)`.
//! - `release(handle)`: frees the sampler.
//!
//! The header of a loaded scene, read here so that no caller reads the offsets of its file:
//!
//! - `width(handle)`, `height(handle)`: the size of its frame in pixels. `seconds(handle)`: its
//!   length. `background(handle, k)`: component `k` (red, green,
//!   blue, each 0..=1) of the colour behind everything.
//! - `words_ptr(handle)`: the address of the words of the scene (its outlines, the data of its
//!   segments and the values of its keys), a multiple of 4. A command whose path id is not 0
//!   draws the outline at that word of them; the address stays while the sampler is loaded.
//! - `pictures(handle)`: its number of pictures. `picture_width(handle, i)` and
//!   `picture_height(handle, i)`: the size of picture `i` in pixels. `picture_hash_ptr(handle, i)`:
//!   the address of the SHA-256 of its file (32 bytes). A scene does not have the files of its
//!   pictures: the caller keeps them by their hash.
//!
//! The textures of the pictures (`aula_scene::texture`, #896), with the same code as the export:
//!
//! - `plan(handle, scale) -> pictures`: plans the texture of each picture of the scene for an
//!   output of `scale` pixels for each pixel of the scene. `planned(i)` is the size of picture
//!   `i`: `width | height << 16`, or 0 for a picture that never shows.
//! - `texture(width, height) -> levels`: makes the texture of the staged picture file at
//!   `width`×`height` (at most the size of a raster file) with its mip chain. Level `l` is
//!   `level_width(l)`×`level_height(l)` pixels at `level_ptr(l)`: RGBA bytes with straight
//!   alpha, as `ImageData` takes them. A negative number is an error (`error_ptr`, `error_len`).
//!   The texture stays until the next `texture` or `texture_free()`.
//! - `pick(width, height, own_width, own_height, a, b, c, d, levels) -> lod`: the level of a draw
//!   of a texture whose level 0 is `width`×`height`, for a picture of `own_width`×`own_height`
//!   pixels with the transform `a b c d` (the pixels of the picture to the pixels of the canvas).
//!   Its whole part is the level, and the rest is the share of the next level to blend with it.
//!
//! The captions (`aula-caption`), over any picture:
//!
//! - `caption_outlines()`: takes the staged outlines of the glyphs of the captions. They stay for the next `caption`.
//! - `caption(size, colors, mark, height) -> words`: the block of the staged numbers of a caption, for a picture `height`
//!   CSS pixels high on the screen. `size` is 0 small, 1 medium or 2 large, `colors` is 0 white or 1 yellow on dark, and
//!   `mark` is the index of the spoken word, or `u32::MAX` for none. Its commands are `words` `u32` at
//!   `caption_commands_ptr()`, and their outlines are `caption_geometry_len()` words at `caption_geometry_ptr()`.
//!
//! The timeline of a saved video, before it opens:
//!
//! - `saved_timeline() -> n`: the seconds of the staged list of `u32`: the number of the chapters of the video, the samples of
//!   each one, then samples of the video. Gives `n` `f64` at `saved_seconds_ptr()`: the samples in a second, the sample and
//!   the second of the start and of the end of each chapter, then the second of each sample.
//!
//! The saved video of the page (`saved`), one at a time:
//!
//! - `saved_open() -> n`: opens the video of the staged JSON of its times (`VideoTimes` of the contract), and gives the
//!   bytes of the names of its files at `saved_bytes_ptr()`: one name on each line, by the index of the file. A negative
//!   number is an error, here and in the next functions.
//! - `saved_stem(index) -> status`: takes the staged WAV file of a stem of the music. `saved_music(…) -> status`: plays the
//!   music with a mix, when each stem is there.
//! - `saved_next() -> n`: the sentence to speak next, `n` `u32` at `saved_words_ptr()`: its chapter, its cue, its index
//!   in the cue, the two samples of its sound, the number of its tokens, the tokens, the frames and the
//!   word of each token, then the characters of its words. 0 when there is none.
//!   `saved_speech(chapter, cue, index) -> status`: takes the staged samples (`f32`) of its speech.
//! - `saved_rate(rate) -> status` and `saved_speed(speed) -> status`: the sound of the player. `saved_place(at)`: its position in seconds.
//! - `saved_pieces() -> n`: the pieces that the player keeps. `saved_files() -> n`:
//!   the loaded scenes and pictures, by the index of their file. `saved_plan() -> n`: the number of requests to stop, their
//!   ids, then the id, the file, the first byte and the last byte of each new request. Each one gives `n` `u32` at
//!   `saved_words_ptr()`.
//! - `saved_put(id) -> status`: takes the staged bytes of the answer of request `id`.
//! - `saved_take(file) -> len`: the bytes of a loaded scene or picture, at `saved_bytes_ptr()`.
//! - `saved_make() -> n`: makes the next piece of the sound: its `n` bytes of FLAC (the module `flac` of `aula-sound`) are at
//!   `saved_piece_ptr()`, its index is `saved_piece_index()`, its first sample is `saved_piece_start()` and the number of its
//!   samples is `saved_piece_samples()`. 0 when no piece can be made now. A negative number is an
//!   error: a file is not a sound.
//!
//! The pointers are byte addresses in the module's memory. The memory can grow only in `stage`,
//! `load`, `plan`, `texture`, `caption` and the `saved` functions: after them, the caller makes its views of the memory again.
//!
//! The functions are safe Rust. Only the names of the exports need `no_mangle`, which the
//! workspace lint `unsafe_code` counts as unsafe.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Turn a scene into commands, and make the pixels of its pictures | `aula-scene` |
//! | Break the lines of a caption | `aula-caption` |
//! | Mix the music and the voice, and change the speed | `aula-sound` |
//! | Load the module and the files | `aula-engine` and `aula-player`, the packages of the page |
//! | Play the samples | The package `@beff/aula-voice` |
#![allow(unsafe_code)]

use std::cell::RefCell;

use crate::saved::{CLOCK, Piece, SavedVideo};
use crate::spoken::Sentence;
use aula_caption::CaptionCommands;
use aula_contract::{CaptionColors, CaptionSize};
use aula_scene::texture::{PictureSource, Plan, Texture};
use aula_scene::{Behind, Sampler};
use aula_sound::flac;
use aula_sound::music::{Ducks, Mix};
use aula_timing::timeline::spans;

mod loader;
mod saved;
mod spoken;
mod video;

use video::Video;

/// The samplers, by handle, the staged scene, picture file or numbers, the last plan, the last texture, the
/// outlines of the captions and the last caption.
#[derive(Default)]
struct State {
    samplers: Vec<Option<Sampler>>,
    staged: Vec<u8>,
    error: String,
    plan: Vec<Option<Plan>>,
    texture: Option<Texture>,
    outlines: Vec<i32>,
    caption: CaptionCommands,
    /// The saved video of the page, and what its last calls gave.
    saved: Option<Video>,
    words: Vec<u32>,
    seconds: Vec<f64>,
    bytes: Vec<u8>,
    piece: Option<Piece>,
    flac: Vec<u8>,
}

thread_local! {
    static STATE: RefCell<State> = RefCell::new(State::default());
}

fn with<T>(f: impl FnOnce(&mut State) -> T) -> T {
    STATE.with(|s| f(&mut s.borrow_mut()))
}

/// The address of `len` bytes where the caller writes a scene for [`load`], a picture file for
/// [`texture`], or numbers for [`caption`].
#[unsafe(no_mangle)]
pub extern "C" fn stage(len: u32) -> u32 {
    with(|s| {
        s.staged = vec![0; len as usize];
        s.staged.as_ptr() as usize as u32
    })
}

/// The handle of a sampler of the staged scene, or -1 if it is not a scene of this build.
#[unsafe(no_mangle)]
pub extern "C" fn load() -> i32 {
    with(|s| {
        let bytes = std::mem::take(&mut s.staged);
        match Sampler::new(bytes) {
            Ok(sampler) => {
                let free = s.samplers.iter().position(Option::is_none);
                let handle = free.unwrap_or(s.samplers.len());
                if handle == s.samplers.len() {
                    s.samplers.push(None);
                }
                s.samplers[handle] = Some(sampler);
                handle as i32
            }
            Err(error) => {
                s.error = error;
                -1
            }
        }
    })
}

/// The address of the message of the last error of [`load`].
#[unsafe(no_mangle)]
pub extern "C" fn error_ptr() -> u32 {
    with(|s| s.error.as_ptr() as usize as u32)
}

/// The length in bytes of the message of the last error of [`load`].
#[unsafe(no_mangle)]
pub extern "C" fn error_len() -> u32 {
    with(|s| s.error.len() as u32)
}

/// Frees the sampler `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn release(handle: u32) {
    with(|s| {
        if let Some(slot) = s.samplers.get_mut(handle as usize) {
            *slot = None;
        }
    })
}

fn sampler<T>(handle: u32, f: impl FnOnce(&mut Sampler) -> T) -> T {
    with(|s| f(s.samplers[handle as usize].as_mut().expect("a loaded sampler")))
}

/// The width in pixels of the frame of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn width(handle: u32) -> u32 {
    sampler(handle, |s| s.scene().width())
}

/// The height in pixels of the frame of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn height(handle: u32) -> u32 {
    sampler(handle, |s| s.scene().height())
}

/// The length of the scene `handle` in seconds.
#[unsafe(no_mangle)]
pub extern "C" fn seconds(handle: u32) -> f64 {
    sampler(handle, |s| s.scene().seconds())
}

/// Component `k` (red, green, blue) of the background of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn background(handle: u32, k: u32) -> f32 {
    sampler(handle, |s| s.scene().background()[k as usize])
}

/// The staged bytes as numbers.
fn staged(s: &mut State) -> Vec<i32> {
    let bytes = std::mem::take(&mut s.staged);
    bytes.as_chunks().0.iter().map(|n| i32::from_le_bytes(*n)).collect()
}

/// Takes the staged numbers as the outlines of the glyphs of the captions, for [`caption`].
#[unsafe(no_mangle)]
pub extern "C" fn caption_outlines() {
    with(|s| s.outlines = staged(s));
}

/// Draws the caption block of the staged numbers (its shape, `crates/aula-caption`) over a frame,
/// for a picture `height` CSS pixels high on the screen: the number of words of its commands. The
/// size is 0 small, 1 medium or 2 large; the colours 0 white or 1 yellow on dark; `mark` the index
/// of the spoken word, or `u32::MAX` for none.
#[unsafe(no_mangle)]
pub extern "C" fn caption(size: u32, colors: u32, mark: u32, height: f64) -> u32 {
    with(|s| {
        let shape = staged(s);
        let size = [CaptionSize::Small, CaptionSize::Medium, CaptionSize::Large][size as usize];
        let colors = [CaptionColors::WhiteOnDark, CaptionColors::YellowOnDark][colors as usize];
        let mark = (mark != u32::MAX).then_some(mark);
        s.caption = aula_caption::picture(&s.outlines, &shape, size, colors, mark, height);
        s.caption.commands.len() as u32
    })
}

/// The address of the commands of the last [`caption`].
#[unsafe(no_mangle)]
pub extern "C" fn caption_commands_ptr() -> u32 {
    with(|s| s.caption.commands.as_ptr() as usize as u32)
}

/// The address of the outlines of the last [`caption`]: each path of it has id 0.
#[unsafe(no_mangle)]
pub extern "C" fn caption_geometry_ptr() -> u32 {
    with(|s| s.caption.geometry.as_ptr() as usize as u32)
}

/// The number of words of the outlines of the last [`caption`].
#[unsafe(no_mangle)]
pub extern "C" fn caption_geometry_len() -> u32 {
    with(|s| s.caption.geometry.len() as u32)
}

/// The address of the words of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn words_ptr(handle: u32) -> u32 {
    let at = sampler(handle, |s| s.scene().words_bytes().as_ptr() as usize as u32);
    assert!(at.is_multiple_of(4), "the words of a scene are aligned");
    at
}

/// The number of pictures of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn pictures(handle: u32) -> u32 {
    sampler(handle, |s| s.scene().pictures() as u32)
}

/// The width in pixels of picture `i` of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn picture_width(handle: u32, i: u32) -> u32 {
    sampler(handle, |s| s.scene().picture(i as usize).width)
}

/// The height in pixels of picture `i` of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn picture_height(handle: u32, i: u32) -> u32 {
    sampler(handle, |s| s.scene().picture(i as usize).height)
}

/// The address of the SHA-256 (32 bytes) of the file of picture `i` of the scene `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn picture_hash_ptr(handle: u32, i: u32) -> u32 {
    sampler(handle, |s| s.scene().picture(i as usize).hash.as_ptr() as usize as u32)
}

/// Samples the scene `handle` at `seconds`, with the ambient motion at its second `ambient_seconds` (issue
/// #1247): the number of words of its commands. With `clip` = 1 a clip shows behind it ([`Behind::Clip`]).
#[unsafe(no_mangle)]
pub extern "C" fn frame(handle: u32, seconds: f64, ambient_seconds: f64, clip: u32) -> u32 {
    let behind = if clip == 1 { Behind::Clip } else { Behind::World };
    sampler(handle, |s| s.frame(seconds, ambient_seconds, behind).commands.len() as u32)
}

/// Samples the scene `handle` at `seconds`, with the ambient motion at its second
/// `ambient_seconds`: its picture scaled into the top part, a solid band across the bottom third and the
/// text scene `text` at `text_seconds` in the band (a slide with a text, #1262, #1311). Gives the number of
/// words of its commands, at `commands_ptr(handle)`.
#[unsafe(no_mangle)]
pub extern "C" fn slide(
    handle: u32,
    text: u32,
    text_seconds: f64,
    seconds: f64,
    ambient_seconds: f64,
) -> u32 {
    let text = sampler(text, |s| s.owned_text_frame(text_seconds));
    sampler(handle, |s| s.frame_with_text(seconds, ambient_seconds, &text).commands.len() as u32)
}

/// The address of the commands of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn commands_ptr(handle: u32) -> u32 {
    sampler(handle, |s| s.last().commands.as_ptr() as usize as u32)
}

/// The address of the outlines between keys of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn geometry_ptr(handle: u32) -> u32 {
    sampler(handle, |s| s.last().geometry.as_ptr() as usize as u32)
}

/// The number of words of the outlines between keys of the last frame of `handle`.
#[unsafe(no_mangle)]
pub extern "C" fn geometry_len(handle: u32) -> u32 {
    sampler(handle, |s| s.last().geometry.len() as u32)
}

/// Plans the textures of the scene `handle` for an output of `scale` pixels for each pixel of
/// the scene: the number of pictures.
#[unsafe(no_mangle)]
pub extern "C" fn plan(handle: u32, scale: f64) -> u32 {
    with(|s| {
        let Some(Some(sampler)) = s.samplers.get(handle as usize) else { return 0 };
        s.plan = aula_scene::texture::plan(&sampler.scene(), scale);
        s.plan.len() as u32
    })
}

/// The planned size of picture `i` of the last [`plan`]: `width | height << 16`, or 0.
#[unsafe(no_mangle)]
pub extern "C" fn planned(i: u32) -> u32 {
    with(|s| match s.plan.get(i as usize) {
        Some(Some(p)) => p.width | p.height << 16,
        _ => 0,
    })
}

/// Makes the texture of the staged picture file at `width`×`height`: its number of levels, or -1
/// when the file does not decode.
#[unsafe(no_mangle)]
pub extern "C" fn texture(width: u32, height: u32) -> i32 {
    with(|s| {
        s.texture = None;
        let file = std::mem::take(&mut s.staged);
        let source = match PictureSource::decode(&file) {
            Ok(source) => source,
            Err(error) => {
                s.error = error;
                return -1;
            }
        };
        let plan = Plan { width, height };
        let mut texture = Texture::make(&source, plan);
        for level in &mut texture.levels {
            straight(&mut level.pixels);
        }
        let levels = texture.levels.len() as i32;
        s.texture = Some(texture);
        levels
    })
}

/// Premultiplied RGBA bytes as straight RGBA bytes, in place.
fn straight(pixels: &mut [u8]) {
    for p in pixels.as_chunks_mut::<4>().0 {
        let a = u32::from(p[3]);
        if a != 0 && a != 255 {
            for c in &mut p[..3] {
                *c = ((u32::from(*c) * 255 + a / 2) / a).min(255) as u8;
            }
        }
    }
}

fn level<T>(l: u32, f: impl FnOnce(&aula_scene::texture::Level) -> T, none: T) -> T {
    with(|s| s.texture.as_ref().and_then(|t| t.levels.get(l as usize)).map_or(none, f))
}

/// The address of the pixels of level `l` of the last [`texture`].
#[unsafe(no_mangle)]
pub extern "C" fn level_ptr(l: u32) -> u32 {
    level(l, |level| level.pixels.as_ptr() as usize as u32, 0)
}

/// The width of level `l` of the last [`texture`].
#[unsafe(no_mangle)]
pub extern "C" fn level_width(l: u32) -> u32 {
    level(l, |level| level.width, 0)
}

/// The height of level `l` of the last [`texture`].
#[unsafe(no_mangle)]
pub extern "C" fn level_height(l: u32) -> u32 {
    level(l, |level| level.height, 0)
}

/// Frees the last [`texture`].
#[unsafe(no_mangle)]
pub extern "C" fn texture_free() {
    with(|s| s.texture = None);
}

/// The level of a draw ([`aula_scene::texture::pick`]): the level, plus the share of the next one.
#[unsafe(no_mangle)]
pub extern "C" fn pick(
    width: u32,
    height: u32,
    own_width: f64,
    own_height: f64,
    a: f64,
    b: f64,
    c: f64,
    d: f64,
    levels: u32,
) -> f64 {
    let (level, share) = aula_scene::texture::pick(
        (width, height),
        (own_width, own_height),
        [a, b, c, d],
        levels as usize,
    );
    level as f64 + share
}

/// 0, or -1 with the error of `result` kept.
fn status(s: &mut State, result: Result<(), String>) -> i32 {
    result.map_or_else(
        |error| {
            s.error = error;
            -1
        },
        |()| 0,
    )
}

/// Runs `f` on the open video.
fn saved<T>(s: &mut State, f: impl FnOnce(&mut SavedVideo) -> T) -> T {
    f(&mut open(s).saved)
}

/// The open video.
fn open(s: &mut State) -> &mut Video {
    s.saved.as_mut().expect("an open video")
}

/// Keeps `words` for the caller: their number.
fn words(s: &mut State, words: Vec<u32>) -> u32 {
    s.words = words;
    s.words.len() as u32
}

/// The seconds of the chapters and of the samples of the staged list.
#[unsafe(no_mangle)]
pub extern "C" fn saved_timeline() -> u32 {
    with(|s| {
        let list: Vec<i64> = staged(s).into_iter().map(|n| n.cast_unsigned().into()).collect();
        let (count, rest) = list.split_first().expect("the number of the chapters");
        let (lengths, samples) = rest.split_at(*count as usize);
        let times = spans(&CLOCK, lengths.iter().copied()).into_iter().flat_map(<[_; 2]>::from);
        s.seconds = std::iter::once(CLOCK.rate)
            .chain(times.flat_map(|time| [time.sample as f64, time.seconds]))
            .chain(samples.iter().map(|&sample| CLOCK.seconds(sample)))
            .collect();
        s.seconds.len() as u32
    })
}

/// Where the list of the last [`saved_timeline`] is.
#[unsafe(no_mangle)]
pub extern "C" fn saved_seconds_ptr() -> u32 {
    with(|s| s.seconds.as_ptr() as usize as u32)
}

/// Opens the video of the staged times.
#[unsafe(no_mangle)]
pub extern "C" fn saved_open() -> i32 {
    with(|s| {
        let times = std::mem::take(&mut s.staged);
        match Video::open(&times) {
            Ok(video) => {
                s.bytes = video.names.join("\n").into_bytes();
                s.saved = Some(video);
                s.bytes.len() as i32
            }
            Err(error) => status(s, Err(error)),
        }
    })
}

/// Takes the staged file of the stem `index` of the music.
#[unsafe(no_mangle)]
pub extern "C" fn saved_stem(index: u32) -> i32 {
    with(|s| {
        let wav = std::mem::take(&mut s.staged);
        let done = open(s).stem(index as usize, &wav);
        status(s, done)
    })
}

/// Plays the music with this mix: the fields of `Mix`, then those of `Ducks`.
#[unsafe(no_mangle)]
pub extern "C" fn saved_music(
    under_voice: f64,
    hold: f64,
    duck_lead: f64,
    release_delay: f64,
    duck_release: f64,
    card_duck: f64,
    pulse: f64,
    piano: f64,
    pad: f64,
    bass: f64,
) -> i32 {
    let mix = Mix { under_voice, hold, duck_lead, release_delay, duck_release, card_duck };
    with(|s| {
        let done = open(s).music(mix, &Ducks { pulse, piano, pad, bass });
        status(s, done)
    })
}

/// The sentence to speak next.
#[unsafe(no_mangle)]
pub extern "C" fn saved_next() -> u32 {
    with(|s| {
        let list = open(s).next();
        words(s, list)
    })
}

/// Takes the staged speech of a sentence.
#[unsafe(no_mangle)]
pub extern "C" fn saved_speech(chapter: u32, cue: u32, index: u32) -> i32 {
    let [chapter, cue, index] = [chapter, cue, index].map(|n| n as usize);
    with(|s| {
        let bytes = std::mem::take(&mut s.staged);
        let samples: Vec<f32> =
            bytes.as_chunks().0.iter().map(|n| f32::from_le_bytes(*n)).collect();
        let done = saved(s, |video| video.speech(Sentence { chapter, cue, index }, samples));
        status(s, done)
    })
}

/// The player plays at `rate` samples a second.
#[unsafe(no_mangle)]
pub extern "C" fn saved_rate(rate: u32) -> i32 {
    with(|s| {
        let done = saved(s, |video| video.rate(rate));
        status(s, done)
    })
}

/// The player plays at `speed`.
#[unsafe(no_mangle)]
pub extern "C" fn saved_speed(speed: f64) -> i32 {
    with(|s| {
        let done = saved(s, |video| video.speed(speed));
        status(s, done)
    })
}

/// The player is at video second `at`.
#[unsafe(no_mangle)]
pub extern "C" fn saved_place(at: f64) {
    with(|s| saved(s, |video| video.place(at)));
}

/// The requests to stop and to start.
#[unsafe(no_mangle)]
pub extern "C" fn saved_plan() -> u32 {
    with(|s| {
        let plan = saved(s, SavedVideo::plan);
        let mut list = vec![plan.stop.len() as u32];
        list.extend(plan.stop);
        list.extend(plan.start.iter().flat_map(|one| [one.id, one.file, one.first, one.last]));
        words(s, list)
    })
}

/// The indexes of the pieces of the sound that the player keeps.
#[unsafe(no_mangle)]
pub extern "C" fn saved_pieces() -> u32 {
    with(|s| {
        let list = saved(s, |video| video.pieces());
        words(s, list)
    })
}

/// The loaded scenes and pictures.
#[unsafe(no_mangle)]
pub extern "C" fn saved_files() -> u32 {
    with(|s| {
        let list = saved(s, |video| video.files());
        words(s, list)
    })
}

/// Where the list of the last call is.
#[unsafe(no_mangle)]
pub extern "C" fn saved_words_ptr() -> u32 {
    with(|s| s.words.as_ptr() as usize as u32)
}

/// Takes the staged bytes of the answer of request `id`.
#[unsafe(no_mangle)]
pub extern "C" fn saved_put(id: u32) -> i32 {
    with(|s| {
        let bytes = std::mem::take(&mut s.staged);
        let done = saved(s, |video| video.put(id, &bytes));
        status(s, done)
    })
}

/// Takes the bytes of the loaded scene or picture `file`.
#[unsafe(no_mangle)]
pub extern "C" fn saved_take(file: u32) -> u32 {
    with(|s| {
        s.bytes = saved(s, |video| video.take(file));
        s.bytes.len() as u32
    })
}

/// Where the bytes of the last [`saved_open`] or [`saved_take`] are.
#[unsafe(no_mangle)]
pub extern "C" fn saved_bytes_ptr() -> u32 {
    with(|s| s.bytes.as_ptr() as usize as u32)
}

/// Makes the next piece of the sound: the number of its bytes.
#[unsafe(no_mangle)]
pub extern "C" fn saved_make() -> i32 {
    with(|s| match saved(s, SavedVideo::make) {
        Ok(piece) => {
            s.flac = piece
                .as_ref()
                .map_or(Vec::new(), |piece| flac::piece(&piece.samples, piece.start.into()));
            s.piece = piece;
            s.flac.len() as i32
        }
        Err(error) => status(s, Err(error)),
    })
}

/// The index of the piece of the last [`saved_make`].
#[unsafe(no_mangle)]
pub extern "C" fn saved_piece_index() -> u32 {
    with(|s| s.piece.as_ref().map_or(0, |piece| piece.index))
}

/// The first sample of the piece of the last [`saved_make`].
#[unsafe(no_mangle)]
pub extern "C" fn saved_piece_start() -> u32 {
    with(|s| s.piece.as_ref().map_or(0, |piece| piece.start))
}

/// The number of the samples of the piece of the last [`saved_make`].
#[unsafe(no_mangle)]
pub extern "C" fn saved_piece_samples() -> u32 {
    with(|s| s.piece.as_ref().map_or(0, |piece| piece.samples.len() as u32))
}

/// Where the bytes of the piece of the last [`saved_make`] are.
#[unsafe(no_mangle)]
pub extern "C" fn saved_piece_ptr() -> u32 {
    with(|s| s.flac.as_ptr() as usize as u32)
}

#[cfg(test)]
mod tests {
    use aula_timing::FPS;

    use super::*;

    fn scene() -> Vec<u8> {
        use aula_mobject::Color;
        use aula_mobject::shapes::rectangle;
        let mut r = aula_scene::Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            rect.shift([0.5, 0.0]);
            r.frame(std::slice::from_ref(&rect));
        }
        r.scene([0.0; 3]).to_bytes()
    }

    #[test]
    fn a_staged_scene_loads_and_gives_the_commands_of_the_sampler() {
        let bytes = scene();
        let at = stage(bytes.len() as u32);
        with(|s| {
            assert_eq!(s.staged.as_ptr() as usize as u32, at);
            s.staged.copy_from_slice(&bytes);
        });
        let handle = load();
        assert!(handle >= 0);
        let words = frame(handle as u32, 1.5 / FPS, 1.5 / FPS, 0);
        let mut direct = Sampler::new(bytes).unwrap();
        assert_eq!(direct.frame(1.5 / FPS, 1.5 / FPS, Behind::World).commands.len() as u32, words);
        let same = sampler(handle as u32, |s| s.last().commands == direct.last().commands);
        assert!(same);
        release(handle as u32);
        // The freed handle is used again.
        stage(scene().len() as u32);
        with(|s| s.staged.copy_from_slice(&scene()));
        assert_eq!(load(), handle);
    }

    #[test]
    fn the_header_of_a_loaded_scene_is_read_here() {
        let bytes = scene();
        stage(bytes.len() as u32);
        with(|s| s.staged.copy_from_slice(&bytes));
        let handle = load() as u32;
        let view = aula_scene::SceneView::new(&bytes).unwrap();
        assert_eq!((width(handle), height(handle)), (view.width(), view.height()));
        assert_eq!(seconds(handle), 3.0 / FPS);
        assert_eq!([0, 1, 2].map(|k| background(handle, k)), [0.0; 3]);
        assert_eq!(pictures(handle), 0);
        let kept = sampler(handle, |s| s.scene().words_bytes().as_ptr() as usize as u32);
        assert_eq!(words_ptr(handle), kept);
        release(handle);
    }

    #[test]
    fn bytes_that_are_not_a_scene_give_an_error() {
        stage(8);
        assert_eq!(load(), -1);
        assert!(error_len() > 0);
    }
}
