//! The facts of a project for the rules of its themes.

use crate::project_rules::paths::{relative, resolve};
use aula_diagnostic::Location;
use serde::Serialize;
use ts_rs::TS;

/// A file of the project, by its path from the folder of `aula.json`, and its place.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectFile {
    /// The path.
    pub path: String,
    /// The place.
    #[ts(type = "Location")]
    pub place: Location,
}

/// The project, as a rule of the theme reads it.
#[derive(Clone, Debug, Serialize, TS)]
pub struct ProjectFacts {
    /// Each file, in the order of their paths. Not `node_modules`, a name that starts with a dot, or a folder that has its
    /// own `aula.json`: that is another project. With `--video <id>`, only the files that the themes and that video load.
    pub files: Vec<ProjectFile>,
}

/// The facts of the project in `folder`, with the paths `files` from it. The messages name each file from `cwd`.
#[must_use]
pub fn project_facts(folder: &str, cwd: &str, files: Vec<String>) -> ProjectFacts {
    let file = |path: String| {
        let place = Location { file: relative(cwd, &resolve(folder, &path)), line: 1, col: 1 };
        ProjectFile { path, place }
    };
    ProjectFacts { files: files.into_iter().map(file).collect() }
}
