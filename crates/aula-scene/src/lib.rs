//! A chapter run as aula's own scene. The `Recorder` is the engine's frame sink: it records the
//! laid-out objects on each frame of the narration clock. The recording becomes a `Scene`: its
//! layers, and for each layer its outlines and tracks of keys (the outline to draw, the fill, the
//! stroke, the transform, the picture), with the camera keys and the bytes of the pictures. The scene crosses workers
//! and processes as one flat little-endian buffer (`Scene::to_bytes`), and the `Sampler`
//! reads that buffer in place: frame `k` becomes a command buffer (fill path, stroke path,
//! picture, each with its colour, opacity and transform), which the web app draws with Canvas 2D
//! and the export with vello_cpu.
//!
//! It is a separate crate so that this format stays apart from the engine. It knows no kit and
//! no video: the engine component drives the chapter.

pub mod binary;
mod keys;
mod record;
pub mod sample;
pub mod scene;
#[cfg(feature = "svg")]
pub mod svg;

pub use binary::SceneView;
pub use record::{Recorder, Recording};
pub use sample::{Frame, OwnedFrame, Sampler, overlay};
pub use scene::Scene;
