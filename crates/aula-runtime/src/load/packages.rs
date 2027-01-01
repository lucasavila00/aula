//! The files of the packages: each shares code for aula between projects. `oxc_resolver` finds them, by the rules of Node
//! for ES modules.
//!
//! | Option | Value |
//! | --- | --- |
//! | The conditions of `exports` and `imports` | `import` and `default`, in the order of the package |
//! | The field of a package with no `exports` | `main` |
//! | The extensions that an import can leave out | None |
//! | A link | The file is the one after the link, as in Node |

use std::io;
use std::path::{Path, PathBuf};
use std::sync::Arc;

use aula_diagnostic::Diagnostic;
use oxc_resolver::{FileMetadata, FileSystem, ResolveError, ResolveOptions, ResolverGeneric};
use serde_json::Value;

use super::common_js;
use super::once::Once;
use crate::FileKind;

/// The end of an error about a file of a package.
const RULES: &str = "aula finds the files of packages with oxc_resolver (https://github.com/oxc-project/oxc-resolver), by the rules of Node for ES modules";

/// The fix of a package whose files are not those that its `package.json` names.
const AGAIN: &str = "install the package again, or use another version";

/// The fix of an import of a file that is not there.
const WHOLE_NAME: &str = "write the whole name of the file, with its extension";

/// The fix of a package that is CommonJS or needs Node.
pub const NOT_MADE: &str = "It is not made for aula: write the code that you need in the project";

/// The most names of a package in an error.
const NAMES: usize = 8;

const PACKAGES: &str = "node_modules";

/// The disk for the library. It gives no target of a link, so the library asks for the path after all the links
/// (`canonicalize`): `Files` then has the one rule for links.
struct Disk(Arc<Once>);

impl FileSystem for Disk {
    fn new() -> Self {
        unreachable!("the library gets the files of the run")
    }
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        Ok(self.0.read(&self.0.real(path)?)?.to_vec())
    }
    fn read_to_string(&self, path: &Path) -> io::Result<String> {
        String::from_utf8(self.read(path)?).map_err(io::Error::other)
    }
    fn metadata(&self, path: &Path) -> io::Result<FileMetadata> {
        let (kind, _) = self.0.stat(path, true)?;
        Ok(FileMetadata::new(kind == FileKind::File, kind == FileKind::Folder, false))
    }
    fn symlink_metadata(&self, path: &Path) -> io::Result<FileMetadata> {
        let (kind, _) = self.0.stat(path, false)?;
        Ok(FileMetadata::new(
            kind == FileKind::File,
            kind == FileKind::Folder,
            kind == FileKind::Link,
        ))
    }
    fn read_link(&self, _: &Path) -> Result<PathBuf, ResolveError> {
        Err(io::Error::from(io::ErrorKind::InvalidInput).into())
    }
    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.0.real(path)
    }
}

/// A package: its name, and its folder with no link in it.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Package {
    pub name: String,
    pub folder: PathBuf,
}

/// What finds the files of the packages.
pub struct Packages {
    files: Arc<Once>,
    /// The folder of `aula.json`, with no link in it.
    project: PathBuf,
    resolver: ResolverGeneric<Disk>,
}

impl Packages {
    pub fn new(files: Arc<Once>, project: PathBuf) -> Self {
        let names = |all: &[&str]| all.iter().map(|&one| one.to_owned()).collect();
        let options = ResolveOptions {
            condition_names: names(&["import"]),
            main_fields: names(&["main"]),
            main_files: Vec::new(),
            extensions: Vec::new(),
            fully_specified: true,
            builtin_modules: true,
            ..ResolveOptions::default()
        };
        let resolver = ResolverGeneric::new_with_file_system(Disk(Arc::clone(&files)), options);
        Self { files, project, resolver }
    }

    /// The package that has the file `path`, which has no link in it: the last `node_modules/<name>` above it, or else the
    /// folder of the nearest `package.json` with a name.
    pub fn package(&self, path: &Path) -> Option<Package> {
        let text = path.to_str()?;
        if let Some(at) = text.rfind("/node_modules/") {
            let start = at + "/node_modules/".len();
            let (name, inside) = package_of(&text[start..]);
            let folder = text[..start + name.len()].into();
            return (!inside.is_empty()).then(|| Package { name: name.to_owned(), folder });
        }
        path.ancestors().skip(1).find_map(|folder| {
            let manifest = json(&self.files, &folder.join("package.json"))?;
            let name = manifest["name"].as_str()?.to_owned();
            Some(Package { name, folder: folder.to_owned() })
        })
    }

    /// The file that `specifier` names in a module of the folder `from`, which is in `package`: its path with no link in it.
    pub fn find(
        &self,
        from: &Path,
        package: Option<&Package>,
        specifier: &str,
    ) -> Result<PathBuf, Diagnostic> {
        let scheme = specifier.split('/').next().unwrap_or_default().contains(':');
        if scheme && !specifier.starts_with("node:") {
            return Err(Diagnostic::error(format!(
                "{specifier:?} is an address: aula loads only files and packages"
            ))
            .hint("install the package, or save the file in the project, and import that"));
        }
        if specifier.starts_with("@/") || specifier.starts_with("~/") {
            return Err(Diagnostic::error(format!(
                "{specifier:?} starts with a short name of a folder, and aula has none"
            ))
            .hint("write the path from the folder of this file, like \"./names.ts\""));
        }
        let error = match self.resolver.resolve(from, specifier) {
            Ok(found) if found.query().is_none() => return Ok(found.into_path_buf()),
            Ok(_) => ResolveError::NotFound(specifier.to_owned()),
            Err(error) => error,
        };
        Err(self.problem(from, package, specifier, &error))
    }

    /// The file with the types that TypeScript finds for `specifier` in the module `importer`, by its own rules: with the
    /// condition `types` and the field `types` too.
    pub fn types(&self, importer: &Path, specifier: &str) -> Option<PathBuf> {
        let found = self.resolver.resolve_dts(importer, specifier).ok()?;
        self.files.real(found.path()).ok()
    }

    /// The `package.json` of the package `name` for a module of the folder `from`. `None`: the package is not there.
    fn manifest(&self, from: &Path, name: &str) -> Option<Value> {
        let package = from
            .ancestors()
            .map(|folder| folder.join(PACKAGES).join(name))
            .find(|at| self.files.kind(at) == Some(FileKind::Folder))?;
        Some(json(&self.files, &package.join("package.json")).unwrap_or_default())
    }

    /// The error of the import of `specifier` in a module of the folder `from`, from the `error` of the library.
    fn problem(
        &self,
        from: &Path,
        package: Option<&Package>,
        specifier: &str,
        error: &ResolveError,
    ) -> Diagnostic {
        match error {
            ResolveError::Builtin { .. } => {
                if let Some(Package { name, .. }) = package {
                    let what = format!(
                        "the package {name:?} needs Node ({specifier:?}), and a video has none"
                    );
                    return Diagnostic::error(what).hint(NOT_MADE);
                }
                Diagnostic::error(format!(
                    "{specifier:?} is a module of Node, and a video has no Node"
                ))
                .hint("remove the import. For data, import a file of the project")
            }
            // A private name of a package can name another package, which is not there.
            ResolveError::NotFound(name) if !name.starts_with('#') => {
                self.not_found(from, package, name)
            }
            ResolveError::PackagePathNotExported { subpath, .. } => {
                self.not_exported(from, specifier, subpath)
            }
            ResolveError::Json(error) => {
                self.of_library(&format!("{}: {}", error.path.display(), error.message))
            }
            error => self.of_library(&error.to_string()),
        }
    }

    /// The error of the library with the text `text`.
    fn of_library(&self, text: &str) -> Diagnostic {
        Diagnostic::error(text.replace(&format!("{}/", self.project.display()), "")).hint(RULES)
    }

    fn not_found(&self, from: &Path, of: Option<&Package>, specifier: &str) -> Diagnostic {
        if let Some(Package { name, .. }) = of.filter(|_| is_relative(specifier)) {
            return package(name, &format!("has no file {specifier:?}"), WHOLE_NAME);
        }
        let (name, inside) = package_of(specifier);
        let Some(manifest) = self.manifest(from, name) else {
            return Diagnostic::error(format!("the package {name:?} is not in node_modules")).hint(
                "install the package, or correct its name. The path of a file starts with \"./\"",
            );
        };
        if !manifest["exports"].is_null() {
            let what = format!("names a file that it does not have, for {specifier:?}");
            return package(name, &what, AGAIN);
        }
        if !inside.is_empty() {
            return package(name, &format!("has no file {inside:?}"), WHOLE_NAME);
        }
        match manifest["main"].as_str() {
            Some(file) => {
                package(name, &format!("names a file that it does not have: {file:?}"), AGAIN)
            }
            None => package(
                name,
                "names no module: its package.json has no `exports` and no `main`",
                "write `exports` in its package.json",
            ),
        }
    }

    /// The error of `specifier`, the path `subpath` in a package whose `exports` do not give it.
    fn not_exported(&self, from: &Path, specifier: &str, subpath: &str) -> Diagnostic {
        let (name, _) = package_of(specifier);
        let manifest = self.manifest(from, name).unwrap_or_default();
        let exports = &manifest["exports"];
        let paths =
            exports.as_object().is_some_and(|all| all.keys().any(|key| key.starts_with('.')));
        let target = if paths { &exports[subpath] } else { exports };
        if let Value::Object(conditions) = target {
            if has(target, "require") {
                return common_js(Some(name), "");
            }
            let given: Vec<String> = conditions.keys().cloned().collect();
            let what = format!(
                "gives {specifier:?} only for {}, and aula takes `import` and `default`",
                listed(&given)
            );
            return package(name, &what, "write `import` or `default` in its package.json");
        }
        let given: Vec<String> = match exports {
            Value::Object(all) if paths => all
                .iter()
                .filter(|(_, target)| !target.is_null())
                .map(|(key, _)| format!("{name}{}", &key[1..]))
                .collect(),
            _ => vec![name.to_owned()],
        };
        let mut fix =
            format!("import a name that it gives: {}", listed(&given[..given.len().min(NAMES)]));
        if given.len() > NAMES {
            fix += &format!(", and {} more in its package.json", given.len() - NAMES);
        }
        package(name, &format!("does not give {specifier:?}"), &fix)
    }
}

/// The name of the package of `specifier`, and the path in it: `@a/b/c` is `@a/b` and `c`.
fn package_of(specifier: &str) -> (&str, &str) {
    let parts = if specifier.starts_with('@') { 2 } else { 1 };
    match specifier.match_indices('/').nth(parts - 1) {
        Some((at, _)) => (&specifier[..at], &specifier[at + 1..]),
        None => (specifier, ""),
    }
}

/// Whether `specifier` is a relative path, and not the name of a package.
pub(super) fn is_relative(specifier: &str) -> bool {
    matches!(specifier, "." | "..") || specifier.starts_with("./") || specifier.starts_with("../")
}

/// The error of a file of the package `name`.
fn package(name: &str, what: &str, fix: &str) -> Diagnostic {
    Diagnostic::error(format!("the package {name:?} {what}")).hint(format!("{fix}. {RULES}"))
}

/// Whether `target` has the condition `name`, also in another condition.
fn has(target: &Value, name: &str) -> bool {
    match target {
        Value::Object(all) => all.iter().any(|(key, target)| key == name || has(target, name)),
        Value::Array(all) => all.iter().any(|target| has(target, name)),
        _ => false,
    }
}

fn listed(names: &[String]) -> String {
    names.iter().map(|name| format!("{name:?}")).collect::<Vec<_>>().join(", ")
}

/// The JSON file `path`. `None`: it cannot be read.
fn json(files: &Once, path: &Path) -> Option<Value> {
    serde_json::from_slice(&files.read(&files.real(path).ok()?).ok()?).ok()
}
