//! # What it is
//!
//! The rules and the report of a checker, as a linter has them, but for the videos of aula. It says what a project can have and
//! what a check asks of a video, and makes one report of the answers. It knows the words of a project and of a video: target,
//! chapter, item, finding, pace.
//!
//! It is one crate because `pnpm install` writes the TypeScript types of the steps from it, and must not build V8 for this.
//!
//! # What it refuses
//!
//! - **A step that it runs by itself.** `steps` says what a step takes and gives. To run it looks right here, but that needs V8,
//!   and `aula-runtime` has it.
//! - **A rule on the look of a video.** The rules of a theme are JavaScript in a kit. Their findings come in as data.
//! - **The plan of one command.** Which pictures `aula preview` draws looks right here, because it needs no file. It is in
//!   `aula-runtime`, which has the command.
//! - **A second form of a record of the engine.** The pace of a chapter is `aula_timing::pace::Pace`.
//!
//! It opens no file and has no clock: the caller gives the content of each file and the answer of each step.
//!
//! # What it exports
//!
//! In the order of a command:
//!
//! | Module | Why it is here |
//! | --- | --- |
//! | `project_rules` | What is right in a project: the modules that its `aula.json` declares, the files that its code can import, and its paths |
//! | `targets` | The videos and the chapters that the arguments of a command name. A target means the same in each command |
//! | `steps` | The steps that run the code of a project, for all its videos or for one chapter, and what each one gives. The program and the JavaScript of the project share these types |
//! | `video` | The check of one video: what it asks of the passes of its chapters, and the model that it makes of their answers. The model has each finding one time: on its item, on its chapter or on the video |
//! | `types` | What a check takes and gives. A `CheckedSnapshot` makes the hashes of what each chapter of a build shows and says, to find what changed between two builds |
//! | `text` | The text of a note, and the view of `aula timeline` |
//! | `run` | The report of a command: its text, its counts, its JSON, its `next:` line and its exit code, all from one list |
//! | `project` | The facts of a project that a rule of a theme reads |
//! | `numbers` | A length of time as the commands print it |
//!
//! The program `check-types` writes the types of a project and of the steps as TypeScript.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Read the files, run the steps and print the report | `aula-runtime` |
//! | Plan the pictures and the contact sheets of `aula preview` | `aula-runtime` |
//! | Find the problems of the text, and predict the times of its speech | `aula-narration` |
//! | Find the problems of a chapter while it runs | `aula-stage`, and the rules of the kits |
//! | The form of one finding, with its place in a file | `aula-diagnostic` |
//! | The form of `aula.json` and of a snapshot, which a host reads too | `aula-contract` |
//! | Draw the tiles of a contact sheet | `aula-render` |
//! | Hash what one scene shows. The hash of a snapshot puts it together with the script and the clips | `aula-scene` |

mod items;
mod model;
pub mod numbers;
pub mod project;
pub mod project_rules;
pub mod run;
mod snapshot;
pub mod steps;
pub mod targets;
pub mod text;
pub mod types;
pub mod video;

#[cfg(test)]
mod tests;
