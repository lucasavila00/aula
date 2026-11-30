//! A chapter run to Lottie: the chapter code plays on the narration clock
//! ([`lonim_engine::Chapter`]), the [`Recorder`] keeps every frame of the laid-out
//! objects, and [`Recording::lottie`] writes them as one Lottie document.
//!
//! It knows no kit or project: the chapter runner (`crates/lonim-wasm`) drives the chapter.

pub mod lottie;

pub use lottie::{Recorder, Recording};

/// Frames per second of the Lottie files (and of the rendered video).
pub const FPS: f64 = 15.0;
