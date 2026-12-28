//! The files that `tsc` gets: those of the project, of its packages and of aula. `tsc` opens none of them by itself.

use std::collections::HashMap;
use std::ffi::OsStr;
use std::fs;
use std::path::{Component, Path, PathBuf};
use std::sync::Arc;

use serde_json::{Value, json};

use crate::load::Node;
use crate::{Files, Kind};

const PACKAGES: &str = "node_modules";

/// The files of a check.
pub struct Reader {
    files: Arc<dyn Files>,
    /// The folder of the program `tsc`, with the types of the language: it is no folder of the run.
    language: PathBuf,
    /// The path and the text of each module that is no file.
    written: Vec<(PathBuf, String)>,
    /// The folder of `aula.json`.
    folder: PathBuf,
    /// The folders of the packages that are links.
    linked: Vec<PathBuf>,
    /// The files that the run read, by their paths: `tsc` gets the text that runs, also when a file changed after its read.
    read: HashMap<PathBuf, Arc<Node>>,
    /// What is at each path that `tsc` asked for.
    kinds: HashMap<PathBuf, Option<Kind>>,
}

impl Reader {
    pub fn new(
        files: Arc<dyn Files>,
        language: PathBuf,
        written: Vec<(PathBuf, String)>,
        folder: PathBuf,
    ) -> Self {
        let (read, kinds) = (HashMap::new(), HashMap::new());
        Self { files, language, written, folder, linked: Vec::new(), read, kinds }
    }

    pub fn language(&self) -> &Path {
        &self.language
    }

    /// Whether the check reads `path`, by the rule of an import (ADR 24): a file in the folder of `aula.json`, or of a
    /// package. The `package.json` above the folder says which modules the files are.
    fn may(&self, path: &Path) -> bool {
        path.starts_with(&self.folder)
            || path.components().any(|part| part.as_os_str() == PACKAGES)
            || path.file_name() == Some(OsStr::new("package.json"))
            || self.linked.iter().any(|package| path.starts_with(package))
    }

    /// The text of the module `path` that is no file.
    fn written(&self, path: &Path) -> Option<&String> {
        self.written.iter().find(|(name, _)| name == path).map(|(_, text)| text)
    }

    fn kind(&mut self, path: &Path) -> Option<Kind> {
        if self.written(path).is_some() {
            return Some(Kind::File);
        }
        if path.starts_with(&self.language) {
            let found = fs::metadata(path).ok()?;
            return Some(if found.is_dir() { Kind::Folder } else { Kind::File });
        }
        if !self.may(path) {
            // The folders above the project are there, and what is in them is not.
            return self.folder.starts_with(path).then_some(Kind::Folder);
        }
        if let Some(kind) = self.kinds.get(path) {
            return *kind;
        }
        let kind = self.files.stat(path, true).ok().map(|(kind, _)| kind);
        self.kinds.insert(path.to_owned(), kind);
        kind
    }

    /// The text of the file `path`.
    pub fn text(&mut self, path: &Path) -> Option<String> {
        if self.kind(path) != Some(Kind::File) {
            return None;
        }
        let read = || self.read.get(path)?.text.as_ref();
        if let Some(text) = self.written(path).or_else(read) {
            return Some(text.clone());
        }
        let bytes = if path.starts_with(&self.language) {
            fs::read(path).ok()?
        } else {
            self.files.read(path).ok()?
        };
        Some(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// The run read the file `path`.
    pub fn has_read(&mut self, path: PathBuf, node: Arc<Node>) {
        self.read.insert(path, node);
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
        let Ok(real) = self.files.real(path) else { return path.to_owned() };
        if real != path
            && let Some(package) = package_of(path)
            && let Ok(package) = self.files.real(&package)
        {
            self.allow(package);
        }
        real
    }

    /// The names in the folder `path`.
    fn entries(&mut self, path: &Path) -> Value {
        let (mut files, mut directories) = (Vec::new(), Vec::new());
        if self.may(path) {
            for (name, kind) in self.files.list(path).unwrap_or_default() {
                let kind = match kind {
                    Kind::Link => self.kind(&path.join(&name)),
                    kind => Some(kind),
                };
                match kind {
                    Some(Kind::Folder) => directories.push(name),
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
            "fileExists" => Some((self.kind(path) == Some(Kind::File)).into()),
            "directoryExists" => Some((self.kind(path) == Some(Kind::Folder)).into()),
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
