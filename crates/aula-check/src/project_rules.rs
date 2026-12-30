//! The rules of a project, which is a folder with an `aula.json`.
//!
//! | Module | What it has |
//! | --- | --- |
//! | `project` | The project that an `aula.json` declares, with the module of each theme, chapter and thumbnail |
//! | `modules` | The files that the code of a project can import, and the error of a wrong import |
//! | `paths` | The absolute path of a file, and its path from a folder |
//!
//! It opens no file: `aula-runtime` reads `aula.json` and finds the imported files, and asks this module what is right. The form
//! of `aula.json` and of a link id is in `aula-contract`, because a host needs them too.
//!
//! The JavaScript package `packages/aula-project` is not a copy of it. That package runs the code of the project, and gets the
//! modules to load from here, as a `RunProject`. `src/bin/project-types.rs` gives this type to TypeScript.

pub mod modules;
pub mod paths;
pub mod project;
