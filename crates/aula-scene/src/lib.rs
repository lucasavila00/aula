//! # What it is
//!
//! The file of a drawn chapter, with its writer and its reader: what a chapter shows at each second, with no frame rate. It
//! knows the words of a drawing: layer, segment, outline, clock, paint, picture, texture, slide.
//!
//! It is one crate because the writer and the reader share one binary form.
//!
//! # What it refuses
//!
//! - **A draw call of a screen or of a processor.** The sampler gives commands. To paint them looks right here, but a canvas
//!   and vello_cpu paint them in different ways.
//! - **A rule about a video.** Which layers of a scene are the card of a project looks right here, but `aula-check` says it.
//! - **Paragraph, narration, project, snapshot.** The times come in as seconds.
//!
//! It opens no file: a scene and the files of its pictures come in as bytes.
//!
//! # What it exports
//!
//! In the order of the life of a scene:
//!
//! | Item | Why it is here |
//! | --- | --- |
//! | `Recorder`, `Recording` | The writer. It is the frame sink of the engine: it records the objects of a chapter on each step, and makes the scene |
//! | `looped` | A loop of an animation (`m.Loop`) as one object. The scene stores one round of it |
//! | `Weight`, `LineWeight` | The bytes of a scene after gzip, for each line of the code of a chapter, to say what makes a scene too large |
//! | `gzip`, `gunzip` | The scene file is kept with gzip, and the limit of its size is after gzip |
//! | `SceneView`, `binary` | The reader: it reads the bytes in place. `binary` has the marks of the layers and of the segments |
//! | `Sampler`, `Frame`, `Behind`, `sample` | The picture at a second as a list of commands: fill, stroke, picture, light. A slide is a frame over the band of a text (`SLIDE_BAND_SHARE`). The commands are the same for each way to paint |
//! | `texture` | The pixels of the pictures, at the size that the scene shows. They have premultiplied alpha, and `straight_alpha` takes it out of the colours for a canvas or a video. `svg_problem` says why an SVG file cannot be drawn: it reads the file with the same parser as the drawing |
//! | `hash` | The hash of what a scene shows, to find a changed chapter. Only the crate that has the form of the file can say which numbers of it change the picture |
//!
//! `Scene` and the types of the module `scene` are the scene before it is bytes: `Recording::scene` makes it, and
//! `Scene::to_bytes` writes it.
//!
//! How it stores a chapter:
//!
//! - The scene stores each animation once, as declared segments. Code that the engine cannot
//!   describe (updaters, `alwaysRedraw`, animations in JavaScript) runs 240 times each second of a
//!   play. The scene keeps only the key shapes of it that a line between two others does not give
//!   within 0.1 pixels (`keys.rs`), on the speed curve of the play. So a scene has no frame rate.
//! - The scene stores a loop (`looping.rs`) as one round of its animation, whose clock
//!   starts again and again, and one layer that places the round.
//! - A chapter that keeps too many outlines stops at 1 GiB (`RECORDING_BYTES`, `record.rs`). The limit of the finished
//!   scene is 1 MB after gzip (`SCENE_BYTES`, `weigh.rs`).
//! - The scene has the hash of the file of each picture, and not the file.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Run a chapter and give its objects on each step | `aula-stage` |
//! | Have the shapes, the text and the animations | `aula-mobject` |
//! | Paint the commands | `aula-render` for a file, and the page of the player |
//! | Give the exports of the sampler to the page | `aula-sampler` |
//! | Say which hashes a snapshot of a video has | `aula-check` |
//! | Say the type and the size of the file of a picture, and which files aula takes | `aula-media` |

pub mod binary;
pub mod hash;
mod ids;
mod keys;
mod layers;
mod looping;
mod record;
pub mod sample;
pub mod scene;
pub mod texture;
mod weigh;

pub use binary::SceneView;
pub use looping::looped;
pub use record::{Recorder, Recording};
pub use sample::{Behind, Frame, Sampler};
pub use scene::Scene;
pub use weigh::{LineWeight, Weight, gunzip, gzip};
