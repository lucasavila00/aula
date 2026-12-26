//! A chapter run as aula's own scene. The `Recorder` is the engine's frame sink: it records the
//! laid-out objects on each frame of the narration clock. The recording becomes a `Scene`: its
//! layers, and for each layer its outlines and tracks of keys (the outline to draw, the fill, the
//! stroke, the transform, the picture), with the camera keys and the hashes of the pictures. The
//! scene crosses workers and processes as one flat little-endian buffer (`Scene::to_bytes`), with
//! the files of its pictures beside it, and the `Sampler` reads that buffer in place: frame `k` becomes a command buffer (fill path, stroke path,
//! picture, each with its colour, opacity and transform), which the web app draws with Canvas 2D
//! and the export with vello_cpu.
//!
//! It is a separate crate so that this format stays apart from the engine. It knows no kit and
//! no video: the engine component drives the chapter.
//!
//! - The scene stores each animation once, as declared segments. Code that the engine cannot
//!   describe (updaters, `alwaysRedraw`, animations in JavaScript) records `raw` keys.
//! - The scene stores a loop (`m.Loop`, `looping.rs`) as one round of its animation, whose clock
//!   starts again and again, and one layer that places the round.
//! - A segment of a layer changes its path or its transform, not both (`fixtures/one-frame-streak`).
//! - `RECORDING_BYTES` (1 GiB, `record.rs`) stops a chapter that keeps too much `raw` data,
//!   and `SCENE_BYTES` (1 MB after gzip, `weigh.rs`) is the limit of the finished scene.

pub mod binary;
mod keys;
mod looping;
mod record;
pub mod sample;
pub mod scene;
#[cfg(feature = "svg")]
pub mod svg;
mod weigh;

pub use binary::SceneView;
pub use looping::looped;
pub use record::{Recorder, Recording};
pub use sample::{Frame, Sampler, overlay};
pub use scene::Scene;
pub use weigh::{LineWeight, SCENE_BYTES, Weight, gzip};
