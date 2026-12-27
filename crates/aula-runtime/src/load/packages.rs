//! The files of the npm packages. `oxc_resolver` finds them, by the rules of Node for ES modules.
//!
//! | Option | Value |
//! | --- | --- |
//! | The conditions of `exports` and `imports` | `browser`, `import` and `default`, in the order of the package |
//! | The fields of a package with no `exports` | `module`, then `main` |
//! | The extensions that an import can leave out | `.js`, `.mjs`, `.ts`, `.mts` |
//!
//! A package can be a link to a folder at any place, and Node loads one file for all the links to it. So each package has
//! one name in the tree, `…/node_modules/<name>`, whatever import finds it.

use std::collections::HashMap;
use std::io;
use std::path::{Path, PathBuf};
use std::sync::{Arc, Mutex, PoisonError};

use aula_diagnostic::Diagnostic;
use aula_site::modules::{folder_of, is_relative, outside_file, package_of};
use oxc_resolver::{FileMetadata, FileSystem, ResolveError, ResolveOptions, ResolverGeneric};
use serde_json::Value;

use super::tree::common_js;
use crate::{Files, Kind};

/// The end of an error about a file of a package.
const RULES: &str = "aula finds the files of packages with oxc_resolver (https://github.com/oxc-project/oxc-resolver), by the rules of Node for ES modules";

/// The fix of a package whose files are not those that its `package.json` names.
const AGAIN: &str = "install the package again, or use another version";

/// The most names of a package in an error.
const NAMES: usize = 8;

const PACKAGES: &str = "node_modules";

/// The disk for the library. It sees each link as what is after it: `Packages` finds the one name of a package.
struct Disk(Arc<dyn Files>);

impl FileSystem for Disk {
    fn new() -> Self {
        unreachable!("the library gets the files of the run")
    }
    fn read(&self, path: &Path) -> io::Result<Vec<u8>> {
        self.0.read(path)
    }
    fn read_to_string(&self, path: &Path) -> io::Result<String> {
        String::from_utf8(self.read(path)?).map_err(io::Error::other)
    }
    fn metadata(&self, path: &Path) -> io::Result<FileMetadata> {
        let (kind, _) = self.0.stat(path, true)?;
        Ok(FileMetadata::new(kind == Kind::File, kind == Kind::Folder, false))
    }
    fn symlink_metadata(&self, path: &Path) -> io::Result<FileMetadata> {
        self.metadata(path)
    }
    fn read_link(&self, _: &Path) -> Result<PathBuf, ResolveError> {
        Err(io::Error::from(io::ErrorKind::InvalidInput).into())
    }
    fn canonicalize(&self, path: &Path) -> io::Result<PathBuf> {
        self.0.real(path)
    }
}

/// The folders of the packages that imports found.
#[derive(Default)]
struct Folders {
    /// The folder on the disk, with no link in it, by the folder in the tree.
    on_disk: HashMap<String, PathBuf>,
    /// The other way.
    in_tree: HashMap<PathBuf, String>,
}

/// The packages of a project.
pub struct Packages {
    files: Arc<dyn Files>,
    /// The root of the tree, with no link in it.
    root: PathBuf,
    resolver: ResolverGeneric<Disk>,
    folders: Mutex<Folders>,
}

impl Packages {
    pub fn new(files: Arc<dyn Files>, root: &str) -> Self {
        let names = |all: &[&str]| all.iter().map(|&one| one.to_owned()).collect();
        let options = ResolveOptions {
            condition_names: names(&["browser", "import"]),
            main_fields: names(&["module", "main"]),
            extensions: names(&[".js", ".mjs", ".ts", ".mts"]),
            symlinks: false,
            builtin_modules: true,
            ..ResolveOptions::default()
        };
        let root = Path::new(root);
        Self {
            root: files.real(root).unwrap_or_else(|_| root.to_owned()),
            resolver: ResolverGeneric::new_with_file_system(Disk(Arc::clone(&files)), options),
            files,
            folders: Mutex::default(),
        }
    }

    /// The path on the disk of `path`, a file or a folder of the tree. That of a package has no link in it.
    pub fn on_disk(&self, path: &str) -> PathBuf {
        let folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        let package = package_folder(path).and_then(|(folder, inside)| {
            let folder = folders.on_disk.get(folder)?;
            Some(if inside.is_empty() { folder.clone() } else { folder.join(inside) })
        });
        package.unwrap_or_else(|| self.root.join(path))
    }

    /// The folder on the disk of the package that has the file `path`.
    pub fn folder(&self, path: &str) -> Option<PathBuf> {
        package_folder(path).map(|(folder, _)| self.on_disk(folder))
    }

    /// The file, in the tree, that `specifier` names in a module of the folder `from` of the tree.
    pub fn find(&self, from: &str, specifier: &str) -> Result<String, Diagnostic> {
        let scheme = specifier.split('/').next().unwrap_or_default().contains(':');
        if scheme && !specifier.starts_with("node:") {
            return Err(Diagnostic::error(format!(
                "{specifier:?} is an address: aula loads only files and packages"
            ))
            .hint("install the package, or save the file in the project, and import that"));
        }
        let found = match self.resolver.resolve(self.on_disk(from), specifier) {
            Ok(found) if found.query().is_none() => found.into_path_buf(),
            Ok(_) => {
                let error = ResolveError::NotFound(specifier.to_owned());
                return Err(self.problem(from, specifier, &error));
            }
            Err(error) => return Err(self.problem(from, specifier, &error)),
        };
        // A file that the package names can be out of the package.
        let bare = !is_relative(specifier) && !specifier.starts_with('#');
        let (name, _) = package_of(specifier);
        let leaves = bare
            && match package_folder(&found.to_string_lossy()) {
                Some((folder, _)) => name_in(folder) != name,
                // A module can import its own package by the name of the package.
                None => self.manifest(from, name).is_some(),
            };
        let path = if leaves { None } else { self.name(from, &found) };
        path.ok_or_else(|| outside_file(specifier))
    }

    /// The file with the types that TypeScript finds for `specifier` in the module `importer`, by its own rules: with the
    /// condition `types` and the field `types` too. The path can have links in it.
    pub fn types(&self, importer: &str, specifier: &str) -> Option<PathBuf> {
        let found = self.resolver.resolve_dts(self.on_disk(importer), specifier).ok()?;
        Some(found.into_path_buf())
    }

    /// Whether the package `specifier` has only `module` and `main`, and no names of types.
    pub fn is_plain(&self, importer: &str, specifier: &str) -> bool {
        let manifest = self.manifest(folder_of(importer), package_of(specifier).0);
        manifest.is_some_and(|one| {
            ["exports", "types", "typings"].iter().all(|field| one[field].is_null())
        })
    }

    /// The path in the tree of the file `at`, which a module of the folder `from` imports. `None`: it is in no package, and
    /// not below the root.
    fn name(&self, from: &str, at: &Path) -> Option<String> {
        let real = self.files.real(at).ok()?;
        // A file of the same package.
        if let Some((folder, _)) = package_folder(from)
            && let Ok(inside) = real.strip_prefix(self.on_disk(folder))
            && !inside.components().any(|part| part.as_os_str() == PACKAGES)
        {
            return Some(format!("{folder}/{}", inside.to_str()?));
        }
        let Some((folder, inside)) = package_folder(at.to_str()?) else {
            return Some(at.strip_prefix(&self.root).ok()?.to_str()?.to_owned());
        };
        let on_disk = self.files.real(Path::new(folder)).ok()?;
        let inside = real.strip_prefix(&on_disk).unwrap_or(Path::new(inside)).to_str()?;
        Some(format!("{}/{inside}", self.folder_in_tree(folder, on_disk)?))
    }

    /// The folder in the tree of the package `on_disk`, which an import found at `folder`: its path from the root when it is
    /// in a `node_modules` there, and else `node_modules/<name>`. Another package can have that name, for example another
    /// version: the folder is then `node_modules/.2/node_modules/<name>`.
    fn folder_in_tree(&self, folder: &str, on_disk: PathBuf) -> Option<String> {
        let mut folders = self.folders.lock().unwrap_or_else(PoisonError::into_inner);
        if let Some(known) = folders.in_tree.get(&on_disk) {
            return Some(known.clone());
        }
        let below = on_disk.strip_prefix(&self.root).ok().and_then(Path::to_str);
        let first = match below.filter(|path| package_folder(path).is_some()) {
            Some(path) => path.to_owned(),
            None => format!("{PACKAGES}/{}", name_in(folder)),
        };
        let mut name = first.clone();
        let mut next = 2;
        while folders.on_disk.contains_key(&name) {
            name = format!("{PACKAGES}/.{next}/{first}");
            next += 1;
        }
        folders.on_disk.insert(name.clone(), on_disk.clone());
        folders.in_tree.insert(on_disk, name.clone());
        Some(name)
    }

    /// The `package.json` of the package `name` for a module of the folder `from`. `None`: the package is not there.
    fn manifest(&self, from: &str, name: &str) -> Option<Value> {
        let from = self.on_disk(from);
        let package = from
            .ancestors()
            .map(|folder| folder.join(PACKAGES).join(name))
            .find(|at| self.files.stat(at, true).is_ok_and(|(kind, _)| kind == Kind::Folder))?;
        let text = self.files.read(&package.join("package.json")).unwrap_or_default();
        Some(serde_json::from_slice(&text).unwrap_or_default())
    }

    /// The error of the import of `specifier` in a module of the folder `from`, from the `error` of the library.
    fn problem(&self, from: &str, specifier: &str, error: &ResolveError) -> Diagnostic {
        match error {
            ResolveError::Builtin { .. } => {
                let fix = match package_folder(from) {
                    Some((folder, _)) => format!(
                        "use a package that needs no Node, in place of {:?}",
                        name_in(folder)
                    ),
                    None => "remove the import. For data, import a file of the project".to_owned(),
                };
                let what = format!("{specifier:?} is a module of Node, and a video has no Node");
                Diagnostic::error(what).hint(fix)
            }
            // A private name of a package can name another package, which is not there.
            ResolveError::NotFound(name) if !name.starts_with('#') => self.not_found(from, name),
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
        Diagnostic::error(text.replace(&format!("{}/", self.root.display()), "")).hint(RULES)
    }

    fn not_found(&self, from: &str, specifier: &str) -> Diagnostic {
        if is_relative(specifier) {
            let name = package_folder(from).map_or(from, |(folder, _)| name_in(folder));
            return package(name, &format!("has no file {specifier:?}"), AGAIN);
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
            return package(name, &format!("has no file {inside:?}"), "correct the path");
        }
        let field = |field: &str| manifest[field].as_str();
        match field("module").or(field("main")) {
            Some(file) => {
                package(name, &format!("names a file that it does not have: {file:?}"), AGAIN)
            }
            None if field("types").or(field("typings")).is_some() => only_types(name),
            None => package(
                name,
                "names no module: its package.json has no `exports`, `module` or `main`",
                "import a file of the package by its path, or use another package",
            ),
        }
    }

    /// The error of `specifier`, the path `subpath` in a package whose `exports` do not give it.
    fn not_exported(&self, from: &str, specifier: &str, subpath: &str) -> Diagnostic {
        let (name, _) = package_of(specifier);
        let manifest = self.manifest(from, name).unwrap_or_default();
        let exports = &manifest["exports"];
        let paths =
            exports.as_object().is_some_and(|all| all.keys().any(|key| key.starts_with('.')));
        let target = if paths { &exports[subpath] } else { exports };
        if let Value::Object(conditions) = target {
            if has(target, "require") {
                return common_js(&format!("{PACKAGES}/{name}/package.json"));
            }
            if conditions.keys().all(|key| key == "types") {
                return only_types(name);
            }
            let given: Vec<String> = conditions.keys().cloned().collect();
            let what = format!(
                "gives {specifier:?} only for {}, and aula takes `browser`, `import` and `default`",
                listed(&given)
            );
            return package(name, &what, "use another package");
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

/// The error of a file of the package `name`.
fn package(name: &str, what: &str, fix: &str) -> Diagnostic {
    Diagnostic::error(format!("the package {name:?} {what}")).hint(format!("{fix}. {RULES}"))
}

fn only_types(name: &str) -> Diagnostic {
    let what = format!("the package {name:?} has only types");
    Diagnostic::error(what).hint("write `import type` in place of `import`")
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

/// The folder of the last package in `path`, `…/node_modules/<name>`, and the path in it.
fn package_folder(path: &str) -> Option<(&str, &str)> {
    let start = match path.rfind("/node_modules/") {
        Some(at) => at + "/node_modules/".len(),
        None => path.starts_with("node_modules/").then_some("node_modules/".len())?,
    };
    let (name, inside) = package_of(&path[start..]);
    Some((&path[..start + name.len()], inside))
}

/// The name of the package with the folder `folder`.
fn name_in(folder: &str) -> &str {
    folder.rsplit_once("node_modules/").map_or(folder, |(_, name)| name)
}
