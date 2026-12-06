//! The narrator's inference engine: the aula-voice model, from a weight file to audio.
//!
//! ```no_run
//! use aula_tts::{Engine, Options};
//!
//! let weights: Vec<u8> = std::fs::read("student.avw").unwrap();
//! let mut engine = Engine::new(&weights).unwrap();
//! let hop = engine.hop();
//! let speech = engine.speak(&[0, 50, 83, 156, 0], &Options::default()).unwrap();
//! assert_eq!(speech.audio.len(), speech.durations.iter().sum::<u32>() as usize * hop);
//! ```
//!
//! The engine is one thread and plain safe Rust. It gives the same bytes on every run and on every
//! target (WebAssembly and native): it has no fused multiply-add, no fast-math and no host math; its
//! exp, erf, log, sin and cos are its own code. The order of operations of each value is that of
//! ONNX Runtime 1.31.1 (one thread, graph optimizations disabled), with fused kernels.
//!
//! Two builds:
//!
//! - the default (`optimized`) does the inverse DFT of the inverse STFT with an FFT;
//! - the `parity` feature does it as the ONNX graph does: a matrix product. Its audio is the bytes
//!   of ONNX Runtime Web (packages/tts-tests/scripts/compare.ts checks it).
//!
//! Both give the same durations; the audio of the two builds is within 1e-5 of the peak (SNR above
//! 100 dB) on the random weights of the tests.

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
mod weights;

pub use engine::{Encoding, Engine, Error, MAX_FRAMES, MAX_TOKENS, Options, SAMPLE_RATE, Speech};
#[doc(hidden)]
pub use weights::synthetic_weight_file;
