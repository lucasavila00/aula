//! The files that `tsc` gets: those of the project, of its packages and of aula. `tsc` opens none of them by itself, and the
//! graph of the run reads each one.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde_json::{Value, json};

use crate::FileKind;
use crate::project::Project;

const PACKAGES: &str = "node_modules";

/// The files of a check.
pub struct Reader {
    project: Arc<Project>,
    /// The folder of the program `tsc`, with the types of the language: it is no folder of the run.
    language: PathBuf,
    /// The folders of the packages that are links.
    linked: Vec<PathBuf>,
    /// What is at each path that `tsc` asked for.
    kinds: HashMap<PathBuf, Option<FileKind>>,
}

impl Reader {
    pub fn new(project: Arc<Project>, language: PathBuf) -> Self {
        Self { project, language, linked: Vec::new(), kinds: HashMap::new() }
    }

    /// Whether the check reads `path`, by the rule of an import (ADR 24): a file in the folder of `aula.json`, or of a
    /// package. The `package.json` above the folder says which modules the files are.
    fn may(&self, path: &Path) -> bool {
        path.starts_with(self.project.graph.folder())
            || path.components().any(|part| part.as_os_str() == PACKAGES)
            || path.file_name() == Some(OsStr::new("package.json"))
            || self.linked.iter().any(|package| path.starts_with(package))
    }

    fn kind(&mut self, path: &Path) -> Option<FileKind> {
        if path.starts_with(&self.language) {
            let found = fs::metadata(path).ok()?;
            return Some(if found.is_dir() { FileKind::Folder } else { FileKind::File });
        }
        if !self.may(path) {
            // The folders above the project are there, and what is in them is not.
            return self.project.graph.folder().starts_with(path).then_some(FileKind::Folder);
        }
        if let Some(kind) = self.kinds.get(path) {
            return *kind;
        }
        let kind = self.project.graph.files.kind(path);
        self.kinds.insert(path.to_owned(), kind);
        kind
    }

    /// The text of the file `path`.
    pub fn text(&mut self, path: &Path) -> Option<String> {
        if self.kind(path) != Some(FileKind::File) {
            return None;
        }
        if path.starts_with(&self.language) {
            return Some(String::from_utf8_lossy(&fs::read(path).ok()?).into_owned());
        }
        let files = &self.project.graph.files;
        let bytes = files.read(&files.real(path).ok()?).ok()?;
        Some(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// The check reads the files of the package in the folder `package`, a path with no link in it.
    pub fn allow(&mut self, package: PathBuf) {
        if !self.linked.contains(&package) {
            self.linked.push(package);
        }
    }

    /// The path of `path` with no link in it.
    pub fn real(&mut self, path: &Path) -> PathBuf {
        if self.kind(path).is_none() || !self.may(path) {
            return path.to_owned();
        }
        let Ok(real) = self.project.graph.files.real(path) else { return path.to_owned() };
        if real != path
            && let Some(package) = package_of(path)
            && let Ok(package) = self.project.graph.files.real(&package)
        {
            self.allow(package);
        }
        real
    }

    /// The names in the folder `path`.
    fn entries(&mut self, path: &Path) -> Value {
        let (mut files, mut directories) = (Vec::new(), Vec::new());
        if self.may(path) {
            for (name, kind) in self.project.graph.files.list(path).unwrap_or_default() {
                let kind = match kind {
                    FileKind::Link => self.kind(&path.join(&name)),
                    kind => Some(kind),
                };
                match kind {
                    Some(FileKind::Folder) => directories.push(name),
                    Some(_) => files.push(name),
                    None => {}
                }
            }
        }
        json!({ "files": files, "directories": directories })
    }

    /// The answer to the request `method` of `tsc`, for a path.
    pub fn answer(&mut self, method: &str, params: &Value) -> Value {
        let path = params.as_str().or_else(|| params.get(0)?.as_str()).unwrap_or_default();
        let path = Path::new(path);
        let value = match method {
            "readFile" => self.text(path).map(Value::from),
            "fileExists" => Some((self.kind(path) == Some(FileKind::File)).into()),
            "directoryExists" => Some((self.kind(path) == Some(FileKind::Folder)).into()),
            "getAccessibleEntries" => Some(self.entries(path)),
            "realpath" => Some(self.real(path).to_string_lossy().into()),
            // The time and the size of a file: the program of a run reads the text of each file.
            _ => None,
        };
        value.map_or_else(
            || json!({ "kind": "missing" }),
            |value| json!({ "kind": "value", "value": value }),
        )
    }
}

/// The folder of the package that has `path`: `…/node_modules/<name>`.
fn package_of(path: &Path) -> Option<PathBuf> {
    let parts: Vec<Component<'_>> = path.components().collect();
    let at = parts.iter().rposition(|part| part.as_os_str() == PACKAGES)?;
    let name = parts.get(at + 1)?.as_os_str().to_string_lossy();
    let end = at + if name.starts_with('@') { 3 } else { 2 };
    Some(parts.get(..end)?.iter().collect())
}
