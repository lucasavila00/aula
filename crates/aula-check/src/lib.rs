//! The check of a video: one model of its chapters, their items, the findings and the notes of each item, the times and the
//! pace. `aula check` and `aula timeline` print it.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `targets` | The videos and the chapters of a command, from its arguments |
//! | `steps` | The steps that run the code of a project, and what each one gives |
//! | `modules` | A chapter that loads with its video, and the facts of a project for the rules of a theme |
//! | `video` | The check of one video |
//! | `types` | What a check takes and gives |
//! | `model` | The model: each finding on its item, on its chapter or on the video, and the counts |
//! | `items` | The items of a chapter, with their times |
//! | `text` | The lines of `aula check` and the view of `aula timeline` |
//! | `run` | The end of a check of videos, and the JSON of the commands |
//! | `preview` | The last lines of `aula preview`, which have the same counts |
//! | `sheets` | The contact sheets of `aula preview` |
//! | `export` | The files of `aula export`, the arguments of its ffmpeg, and its lines |
//! | `snapshot` | The snapshot of a build: the hashes of what each chapter shows and says |
//!
//! It is a separate crate because only the commands check a video: the engine of the browser has no part of it. It has no
//! WebAssembly interface, and it opens no file. The caller runs the chapters and gives what each pass found.
//!
//! `src/bin/check-types.rs` gives the types to TypeScript.

pub mod export;
mod items;
pub mod model;
pub mod modules;
pub mod preview;
pub mod run;
pub mod saved;
pub mod sheets;
pub mod snapshot;
pub mod steps;
pub mod targets;
pub mod text;
pub mod types;
pub mod video;

#[cfg(test)]
mod tests;
