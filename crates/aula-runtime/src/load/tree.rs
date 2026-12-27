//! The files of the loader: the tree of the project, and what an import names in it.

use std::io;
use std::sync::Arc;

use aula_diagnostic::Diagnostic;
use aula_media::extension;
use aula_site::modules::{
    folder_of, in_folder, in_package, is_known_file, is_relative, join, missing_file, outside_file,
    outside_import, package_file, unknown_file,
};
use aula_site::project::ENTRY;

use super::Input;
use super::packages::Packages;
use crate::{Files, Kind};

/// The files of a project and of its packages, and its modules that are no files.
pub struct Tree {
    files: Arc<dyn Files>,
    pub input: Input,
    pub packages: Packages,
}

/// What an import names.
#[derive(Clone)]
pub enum Named {
    /// A file, by its path in the tree.
    File(String),
    /// A package that the program provides, by its name.
    Provided,
}

impl Tree {
    pub fn new(files: Arc<dyn Files>, input: Input) -> Self {
        let packages = Packages::new(Arc::clone(&files), &input.root);
        Self { files, input, packages }
    }

    /// The text of the module `path` that is no file.
    fn written(&self, path: &str) -> Option<&String> {
        let Input { entry, code, .. } = &self.input;
        if path == ENTRY {
            return Some(entry);
        }
        code.as_ref().filter(|(name, _)| name == path).map(|(_, text)| text)
    }

    fn is_file(&self, path: &str) -> bool {
        self.written(path).is_some()
            || self
                .files
                .stat(&self.packages.on_disk(path), true)
                .is_ok_and(|(kind, _)| kind == Kind::File)
    }

    /// The text of the file `path`.
    pub fn read(&self, path: &str) -> io::Result<String> {
        if let Some(text) = self.written(path) {
            return Ok(text.clone());
        }
        let bytes = self.files.read(&self.packages.on_disk(path))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// What `specifier` names in the module `importer`, or the error of the import. The program and the check of the types
    /// have it from here.
    pub fn resolve(&self, importer: &str, specifier: &str) -> Result<Named, Diagnostic> {
        if self.input.provided.iter().any(|name| name == specifier) {
            return Ok(Named::Provided);
        }
        if let Some(problem) = outside_import(&self.input.folder, importer, specifier) {
            return Err(problem);
        }
        let path = if is_relative(specifier) && !in_package(importer) {
            let path = join(folder_of(importer), specifier);
            [path.clone(), format!("{path}.ts")]
                .into_iter()
                .find(|path| self.is_file(path))
                .ok_or_else(|| missing_file(specifier, &path))?
        } else {
            self.packages.find(folder_of(importer), specifier)?
        };
        let own = in_folder(&self.input.folder, &path) || self.written(&path).is_some();
        if !own && !in_package(&path) {
            return Err(outside_file(specifier));
        }
        if matches!(extension(&path).as_str(), "cjs" | "cts") {
            return Err(common_js(&path));
        }
        if is_known_file(&path) { Ok(Named::File(path)) } else { Err(unknown_file(specifier)) }
    }
}

/// The fix of a package that is CommonJS or needs Node.
pub const NOT_MADE: &str = "It is not made for aula: write the code that you need in the project";

/// The error of the import of the CommonJS module `path`. It has no place: that is the place of the import.
pub fn common_js(path: &str) -> Diagnostic {
    let (what, fix) = match package_file(path) {
        Some((name, _)) => (format!("the package \"{name}\""), NOT_MADE),
        None => (
            path.to_owned(),
            "write `import` and `export` in it, not `require` and `module.exports`",
        ),
    };
    Diagnostic::error(format!("{what} is CommonJS: aula loads only ES modules")).hint(fix)
}
