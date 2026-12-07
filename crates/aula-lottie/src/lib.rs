//! A chapter run to Lottie. It records the laid-out objects on each frame of the narration clock
//! and writes them as one Lottie document.
//!
//! Lottie is the output of a chapter: the web player plays it, and the renderer draws frames from
//! it. It is a separate crate so that this format stays apart from the engine. It knows no kit and
//! no project: the engine component drives the chapter.

pub mod lottie;

pub use lottie::{Recorder, Recording};
