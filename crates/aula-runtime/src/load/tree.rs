//! The files of the loader: the tree of the repository, and what an import names in it.

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_diagnostic::Diagnostic;
use aula_media::extension;
use aula_site::modules::{
    ModulesInput, folder_of, in_folder, in_package, is_known_file, is_relative, join, missing_file,
    outside_file, outside_import, unknown_file,
};
use serde::Deserialize;
use serde_json::Value;

use crate::{Files, Kind};

/// The files of a repository and of its packages, and its modules that are no files.
pub struct Tree {
    files: Arc<dyn Files>,
    pub input: ModulesInput,
}

/// The part of a `package.json` that names the module of the package.
#[derive(Deserialize)]
struct Manifest {
    exports: Option<Value>,
    module: Option<String>,
    main: Option<String>,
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
    pub fn new(files: Arc<dyn Files>, input: ModulesInput) -> Self {
        Self { files, input }
    }

    /// The path on the disk of `path`. A package that is not in the `node_modules` of the root is in that of the
    /// first folder above it that has the package.
    fn on_disk(&self, path: &str) -> PathBuf {
        let root = Path::new(&self.input.root);
        let at = root.join(path);
        let Some(inside) = path.strip_prefix("node_modules/") else { return at };
        let name = package_of(inside).0;
        root.ancestors()
            .map(|folder| folder.join("node_modules"))
            .find(|packages| self.files.stat(&packages.join(name), true).is_ok())
            .map_or(at, |packages| packages.join(inside))
    }

    /// The text of the module `path` that is no file.
    fn written(&self, path: &str) -> Option<&String> {
        let ModulesInput { entry, text, stdin, .. } = &self.input;
        if path == entry {
            return Some(text);
        }
        stdin.as_ref().filter(|(name, _)| name == path).map(|(_, text)| text)
    }

    fn is_file(&self, path: &str) -> bool {
        self.written(path).is_some()
            || self.files.stat(&self.on_disk(path), true).is_ok_and(|(kind, _)| kind == Kind::File)
    }

    /// The text of the file `path`.
    pub fn read(&self, path: &str) -> io::Result<String> {
        if let Some(text) = self.written(path) {
            return Ok(text.clone());
        }
        let bytes = self.files.read(&self.on_disk(path))?;
        Ok(String::from_utf8_lossy(&bytes).into_owned())
    }

    /// What `specifier` names in the module `importer`, or the error of the import.
    pub fn resolve(&self, importer: &str, specifier: &str) -> Result<Named, Diagnostic> {
        if self.input.provided.iter().any(|name| name == specifier) {
            return Ok(Named::Provided);
        }
        if let Some(problem) = outside_import(&self.input.folder, importer, specifier) {
            return Err(problem);
        }
        let path = if is_relative(specifier) {
            let path = join(folder_of(importer), specifier);
            [path.clone(), format!("{path}.ts")]
                .into_iter()
                .find(|path| self.is_file(path))
                .ok_or_else(|| missing_file(specifier, &path))?
        } else {
            self.package(importer, specifier).map_err(Diagnostic::error)?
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

    /// The module of the package `specifier` for the module `importer`: in the `node_modules` folders from the
    /// folder of the importer up to the root, as Node finds it.
    fn package(&self, importer: &str, specifier: &str) -> Result<String, String> {
        let (name, inside) = package_of(specifier);
        let mut folder = folder_of(importer);
        loop {
            let package = join(folder, &format!("node_modules/{name}"));
            if let Some(module) = self.module_in(&package, inside)? {
                return Ok(module);
            }
            if folder.is_empty() {
                return Err(format!("cannot find the package \"{specifier}\" in node_modules"));
            }
            folder = folder_of(folder);
        }
    }

    /// The file of `inside` in the package folder `folder`. `None`: no package is there.
    fn module_in(&self, folder: &str, inside: &str) -> Result<Option<String>, String> {
        let file = format!("{folder}/package.json");
        if !self.is_file(&file) {
            return Ok(None);
        }
        let text = self.read(&file).map_err(|error| format!("cannot read {file}: {error}"))?;
        let json: Value =
            serde_json::from_str(&text).map_err(|error| format!("{file}: {error}"))?;
        let Ok(manifest) = Manifest::deserialize(json) else { return Ok(None) };
        let subpath = if inside.is_empty() { ".".to_owned() } else { format!("./{inside}") };
        let exported = match &manifest.exports {
            Some(exports) => {
                check(exports)
                    .map_err(|wrong| format!("{file}: exports: {wrong} is not a target"))?;
                target(exports, &subpath)
            }
            None => None,
        };
        let named = if inside.is_empty() {
            exported.or(manifest.module.as_deref()).or(manifest.main.as_deref())
        } else {
            exported.or(Some(&*subpath))
        };
        let named = named.ok_or_else(|| format!("{file} gives no target for \"{subpath}\""))?;
        Ok(Some(join(folder, named)))
    }
}

/// The error of the import of the CommonJS module `path`. It has no place: that is the place of the import.
pub fn common_js(path: &str) -> Diagnostic {
    let inside = path.rsplit_once("node_modules/").map(|(_, inside)| package_of(inside).0);
    let (what, fix) = match inside {
        Some(name) => (format!("the package \"{name}\""), "use a package that has ES modules"),
        None => (
            path.to_owned(),
            "write `import` and `export` in it, not `require` and `module.exports`",
        ),
    };
    Diagnostic::error(format!("{what} is CommonJS: aula loads only ES modules")).hint(fix)
}

/// The name of the package of `specifier`, and the path in it: `@a/b/c` is `@a/b` and `c`.
fn package_of(specifier: &str) -> (&str, &str) {
    let parts = if specifier.starts_with('@') { 2 } else { 1 };
    match specifier.match_indices('/').nth(parts - 1) {
        Some((at, _)) => (&specifier[..at], &specifier[at + 1..]),
        None => (specifier, ""),
    }
}

/// The part of `exports` that is no target, if any.
fn check(exports: &Value) -> Result<(), &Value> {
    match exports {
        Value::Null | Value::String(_) => Ok(()),
        Value::Array(all) => all.iter().try_for_each(check),
        Value::Object(all) => all.values().try_for_each(check),
        Value::Bool(_) | Value::Number(_) => Err(exports),
    }
}

/// The file of `subpath` (`.` or `./x`) in the `exports` of a `package.json`: a text, the first target of a list,
/// or the target of the first of the conditions `browser`, `import` and `default`.
fn target<'a>(exports: &'a Value, subpath: &str) -> Option<&'a str> {
    match exports {
        Value::String(file) => (subpath == ".").then_some(file),
        Value::Array(all) => all.iter().find_map(|one| target(one, ".")),
        Value::Object(all) if all.keys().any(|key| key.starts_with('.')) => {
            target(all.get(subpath)?, ".")
        }
        Value::Object(all) => {
            let found = ["browser", "import", "default"]
                .into_iter()
                .find_map(|key| all.get(key).filter(|value| !value.is_null()));
            target(found?, ".")
        }
        _ => None,
    }
}
