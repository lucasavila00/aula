//! A scene run to Lottie: the chapter's scene code plays on the narration clock
//! ([`lonim_engine::Scene`]), the [`Recorder`] keeps every frame of the laid-out
//! objects, and [`Recording::lottie`] writes them as one Lottie document.
//!
//! It knows no kit or project: the scene runner (`crates/lonim-wasm`) drives the scene.

pub mod lottie;

pub use lottie::{Recorder, Recording};

/// Frames per second of the Lottie files (and of the rendered video).
pub const FPS: f64 = 15.0;
