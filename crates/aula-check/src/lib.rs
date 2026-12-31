//! The rules of a project, and the check of a video: one model of its chapters, their items, the findings and the notes of each item, the times and the
//! pace. `aula check` and `aula timeline` print it.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `targets` | The videos and the chapters of a command, from its arguments |
//! | `steps` | The steps that run the code of a project, and what each one gives |
//! | `project_rules` | The project that an `aula.json` declares, the files that its code can import, and its paths |
//! | `project` | The facts of a project for the rules of a theme |
//! | `video` | The check of one video |
//! | `types` | What a check takes and gives |
//! | `model` | The model: each finding one time, on its item, on its chapter or on the video |
//! | `items` | The items of a chapter, with their times |
//! | `text` | The text of a note, and the view of `aula timeline` |
//! | `run` | The report of a command: its text, its counts, its JSON, its `next:` line and its exit code, all from one list |
//! | `sheets` | The contact sheets of `aula preview` |
//! | `numbers` | A length of time as the commands print it |
//! | `snapshot` | The snapshot of a build: the hashes of what each chapter shows and says |
//!
//! Only the commands check a video: the engine of the browser has no part of it. It has no
//! WebAssembly interface, and it opens no file. The caller runs the chapters and gives what each pass found.
//!
//! `src/bin/check-types.rs` gives the types of the check to TypeScript, and `src/bin/project-types.rs` that of a project.

mod items;
pub mod model;
pub mod numbers;
pub mod project;
pub mod project_rules;
pub mod run;
pub mod sheets;
pub mod snapshot;
pub mod steps;
pub mod targets;
pub mod text;
pub mod types;
pub mod video;

#[cfg(test)]
mod tests;
