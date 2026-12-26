//! The check of a video: one model of its chapters, their items, the findings and the notes of each item, the times and the
//! pace. `aula check` and `aula timeline` print it.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `types` | What a check takes and gives |
//! | `model` | The model: each finding on its item, on its chapter or on the video, and the counts |
//! | `text` | The lines of `aula check` and the view of `aula timeline` |
//! | `run` | The end of a check of videos, and the JSON of the commands |
//! | `preview` | The last lines of `aula preview`, which have the same counts |
//! | `snapshot` | The snapshot of a build: the hashes of what each chapter shows and says |
//!
//! It is a separate crate because only the commands check a video: the engine of the browser has no part of it. It has no
//! WebAssembly interface, and it opens no file. The caller runs the chapters and gives what each pass found.
//!
//! `src/bin/check-types.rs` gives the types to TypeScript.

pub mod model;
pub mod preview;
pub mod run;
pub mod snapshot;
pub mod text;
pub mod types;

#[cfg(test)]
mod tests;
