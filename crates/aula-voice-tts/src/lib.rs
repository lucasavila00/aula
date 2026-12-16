//! The narrator's inference engine: the narrator's model, from a weight file and tokens to audio
//! and the duration of each token.
//!
//! It is a separate crate because aula must give the same bytes on every run and on every target,
//! WebAssembly and native, and a general inference runtime does not promise that. So this engine is
//! plain safe Rust on one thread, with its own math, and it does no I/O.

mod config;
mod engine;
mod fft;
mod json;
mod kernels;
mod mlas;
mod model;
mod musl;
mod simd;
mod tables;
#[cfg(test)]
mod tests;
mod warp;
mod weights;

pub use engine::{Encoding, Engine, Error, MAX_TOKENS, Options, Speech};
pub use warp::warp;
#[doc(hidden)]
pub use weights::synthetic_weight_file;
