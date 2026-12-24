//! The narrator's inference engine: the narrator's model, from a weight file and tokens to audio
//! and the duration of each token.
//!
//! It is a separate crate because aula must give the same bytes on every run and on every target,
//! WebAssembly and native, and a general inference runtime does not promise that. So this engine is
//! plain safe Rust on one thread, with its own math, and it does no I/O.

mod align;
mod config;
mod engine;
mod fft;
mod kernels;
mod model;
mod movement;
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
