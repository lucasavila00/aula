//! # What it is
//!
//! The file of a drawn chapter, with its writer and its reader: what a chapter shows at each second, with no frame rate. It
//! knows the words of a drawing: layer, segment, outline, clock, paint, picture, texture, slide.
//!
//! It is one crate because the writer and the readers share one binary form, and the engine, the page and the `aula` program
//! use it.
//!
//! # What it refuses
//!
//! - **A draw call of a screen or of a processor.** The sampler gives commands. To paint them looks right here, but the page
//!   has a canvas and the program has vello_cpu.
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
//! | `Sampler`, `Frame`, `Behind`, `sample` | The picture at a second as a list of commands: fill, stroke, picture, light. A slide is a frame over the band of a text. The page and the export draw the same commands |
//! | `texture` | The pixels of the pictures. Their number comes from the scene, and the page and the export need the same pixels |
//! | `hash` | The hash of what a scene shows, to find a changed chapter. Only the crate that has the form of the file can say which numbers of it change the picture |
//!
//! `Scene` and the types of the module `scene` are the scene before it is bytes. The writer uses them. They are public for the
//! tests of `aula-render` and for `aula-bench`, which make small scenes by hand.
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
//! | Check the file of a picture before it is in a scene | `aula-media` |

pub mod binary;
pub mod hash;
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
