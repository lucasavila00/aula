//! A chapter run as aula's own scene. The `Recorder` is the engine's frame sink: it records the
//! laid-out objects on each frame of the narration clock. The recording becomes a `Scene`: its
//! layers, and for each layer tracks of keys (the outline, the fill, the stroke, the transform,
//! the picture), with the camera keys and the bytes of the pictures. The scene crosses workers
//! and processes as one flat little-endian buffer (`Scene::to_bytes`), and the `Sampler`
//! reads that buffer in place: frame `k` becomes a command buffer (fill path, stroke path,
//! picture, each with its colour, opacity and transform), which the web app draws with Canvas 2D
//! and the export with vello_cpu.
//!
//! It is a separate crate so that this format stays apart from the engine. It knows no kit and
//! no project: the engine component drives the chapter. The Lottie writer (`lottie`) stays
//! until the web app and the export draw the scene (lucasavila00/aula#826).

pub mod binary;
mod keys;
pub mod lottie;
mod record;
pub mod sample;
pub mod scene;

pub use binary::SceneView;
pub use record::{Recorder, Recording};
pub use sample::{Frame, Sampler};
pub use scene::Scene;
