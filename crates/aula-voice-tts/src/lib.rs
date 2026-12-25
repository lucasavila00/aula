//! The narrator's inference engine: the narrator's model, from a weight file and tokens to audio
//! and the duration of each token.
//!
//! It is a separate crate because aula must give the same bytes on every run and on every target,
//! WebAssembly and native, and a general inference runtime does not promise that. So this engine is
//! plain safe Rust on one thread, with its own math, and it does no I/O.
//!
//! A model can take its pitch, its voicing and its energy from a network that starts from noise (`prosody` in the
//! `student_config` of its config.json: `src/flow.rs`), and the lengths of its tokens from another one (`durations`). The noise is a function of the tokens, so the same text
//! still gives the same bytes.
//!
//! A model can have an equalizer (`eq` in the `student_config` of its config.json: `src/eq.rs`). `Engine::equalize`
//! applies it as the last step of a sentence, so each player and each stored speech of the voice has it.

mod align;
mod config;
mod engine;
mod eq;
mod fft;
mod flow;
mod kernels;
mod model;
mod musl;
mod tables;
#[cfg(test)]
mod tests;
pub mod tokens;
mod warp;
mod weights;

pub use align::{Phone, Span, align_words};

pub use config::G2p;
pub use engine::{Encoding, Engine, Error, MAX_TOKENS, Options, SAMPLE_RATE, Speech};
pub use warp::warp;
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub use weights::synthetic_weight_file;
pub use weights::weight_file;
