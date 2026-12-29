//! The narrator's inference engine: the narrator's model, from a weight file and tokens to audio
//! and the duration of each token.
//!
//! It is a separate crate because aula must give the same bytes on every run, and the same durations and nearly the same
//! audio in WebAssembly (a page) and in native code (the `aula` program). A general inference runtime does not
//! promise that. So this engine is plain Rust with its own math, and it does no I/O. A call runs on one thread.
//! `Engine::another` gives an engine for another thread, with the same weights in memory.
//!
//! A model has two networks that start from noise (`src/flow.rs`): one gives the lengths of the tokens, and one the
//! pitch, the voicing and the energy of the frames. The noise is a function of the tokens, so the same text always gives
//! the same bytes. A model can also sample the levels of the highs of its voiced frames (`high_levels` in the
//! `student_config` of its config.json), and its sound then follows them. The highs of its voiced frames can have a
//! sharp pulse in each period of the pitch (`pops`), as a real voice has.
//!
//! A model has its sample rate: 24 or 48 kHz (`src/rate.rs`). All the code is the same for the two.
//!
//! A model can have a language model (`text_states`: `src/meaning.rs`). It reads the text of the sentence, and the two
//! networks get what it knows of the word of each token (`Options::text`, `Options::words`). They then have a text part of
//! their own (`reading_encoder`), and the sound part has another one.
//!
//! A model can have an equalizer (`eq` in the `student_config` of its config.json: `src/eq.rs`). `Engine::speak` applies
//! its filters of the voiced frames, and `Engine::equalize` applies the others as the last step of a sentence. So each
//! player and each stored speech of the voice has it.

mod align;
mod config;
mod engine;
mod eq;
mod fft;
mod flow;
mod kernels;
mod meaning;
mod model;
mod musl;
mod rate;
mod tables;
#[cfg(test)]
mod tests;
pub mod tokens;
mod warp;
mod weights;

pub use align::{Phone, Span, align_words};

pub use config::G2p;
pub use engine::{Encoding, Engine, Error, MAX_TOKENS, Options, Speech};
pub use rate::Rate;
pub use warp::{WARP_RATE, warp};
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub use weights::synthetic_weight_file;
pub use weights::weight_file;
