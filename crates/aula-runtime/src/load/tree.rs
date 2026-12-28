//! The files of the loader: the tree of the project, and what an import names in it.

use std::io::{self, Read};
use std::sync::Arc;

use aula_diagnostic::Diagnostic;
use aula_media::extension;
use aula_site::modules::{
    folder_of, in_folder, in_package, is_code_file, is_known_file, is_relative, join, missing_file,
    outside_file, outside_import, package_file, unknown_file,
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
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Named {
    /// A file, by its path in the tree.
    File(String),
    /// A package that the program provides, by its name.
    Provided,
}

impl Tree {
    pub fn new(files: Arc<dyn Files>, input: Input) -> Self {
        let packages = Packages::new(Arc::clone(&files), &input.root, &input.folder);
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

    /// What is at `path`.
    fn kind(&self, path: &str) -> Option<Kind> {
        if self.written(path).is_some() {
            return Some(Kind::File);
        }
        self.files.stat(&self.packages.on_disk(path), true).ok().map(|(kind, _)| kind)
    }

    fn is_file(&self, path: &str) -> bool {
        self.kind(path) == Some(Kind::File)
    }

    /// The error of the import of `specifier`, a path in the project with no file. It names the file that the author wants,
    /// when there is one.
    fn missing(&self, specifier: &str, path: &str) -> Diagnostic {
        if self.kind(path) == Some(Kind::Folder) {
            let folder = specifier.trim_end_matches('/');
            let fix = if self.is_file(&join(path, "index.ts")) {
                format!("write \"{folder}/index.ts\"")
            } else {
                "write the path of a file in it".to_owned()
            };
            let what = format!("{specifier:?} is a folder, and an import names a file");
            return Diagnostic::error(what).code("import-missing").hint(fix);
        }
        let problem = missing_file(specifier, path);
        match self.near(path) {
            Some(name) => {
                let folder = specifier.rfind('/').map_or("", |at| &specifier[..=at]);
                problem.hint(format!("write \"{folder}{name}\""))
            }
            None => problem,
        }
    }

    /// The name of the file next to `path` that differs only in its letter case, in its extension, or in a text such as
    /// `?raw` at its end. The extension stays one of code, or the same.
    fn near(&self, path: &str) -> Option<String> {
        let name = path.rsplit('/').next()?.split('?').next()?.to_lowercase();
        let mut names: Vec<String> = self
            .files
            .list(&self.packages.on_disk(folder_of(path)))
            .ok()?
            .into_iter()
            .map(|(name, _)| name)
            .filter(|one| self.is_file(&join(folder_of(path), one)))
            .collect();
        names.sort_unstable();
        let same = names.iter().find(|one| one.to_lowercase() == name);
        let code = extension(&name).is_empty() || is_code_file(&name);
        let other = || {
            names.iter().find(|one| is_code_file(one) && stem(&one.to_lowercase()) == stem(&name))
        };
        same.or_else(|| if code { other() } else { None }).cloned()
    }

    /// The text of the file `path`.
    pub fn read(&self, path: &str) -> io::Result<String> {
        if let Some(text) = self.written(path) {
            return Ok(text.clone());
        }
        let bytes = self.files.read(&self.packages.on_disk(path))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// The file `path`, to read it in parts.
    pub fn open(&self, path: &str) -> io::Result<Box<dyn Read>> {
        self.files.open(&self.packages.on_disk(path))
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
                .ok_or_else(|| self.missing(specifier, &path))?
        } else {
            self.packages.find(folder_of(importer), specifier).map_err(|problem| {
                let path = join(folder_of(importer), specifier);
                let own = in_folder(&self.input.folder, &path) && !in_package(importer);
                if own && self.is_file(&path) { no_dot(specifier) } else { problem }
            })?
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

/// The name of a file of code with no extension: `types` for `types.d.ts`.
fn stem(name: &str) -> &str {
    let stem = if is_code_file(name) {
        name.rsplit_once('.').map_or(name, |(stem, _)| stem)
    } else {
        name
    };
    stem.strip_suffix(".d").unwrap_or(stem)
}

/// The error of the import of the file `specifier` with no `./`.
fn no_dot(specifier: &str) -> Diagnostic {
    Diagnostic::error(format!("{specifier:?} is the name of a package, and not the path of a file"))
        .code("import-missing")
        .hint(format!("write \"./{specifier}\""))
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
