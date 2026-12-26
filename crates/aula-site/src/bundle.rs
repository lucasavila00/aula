//! The bundle of a repository, as the bundler of the `aula` program gives it, and the rules of an import.
//! The bundler is in `aula-runtime`, which has V8. Its types are here, as those of `render`: `pnpm install`
//! makes the TypeScript of this crate.
//!
//! Each path is from the root of the tree, `/`-separated, with no `/` at its start. The tree is the
//! folder that has the repository and its packages.

use aula_diagnostic::{Diagnostic, Location};
use aula_media::{FileUse, extension, is_asset_file};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::CodeOutput;

/// What the bundler bundles.
#[derive(Debug, PartialEq, Eq, Deserialize, TS)]
pub struct BundleInput {
    /// The absolute path of the root of the tree.
    pub root: String,
    /// The folder of `aula.json`: `""` for the root.
    pub folder: String,
    /// The path of the entry module, which is no file.
    pub entry: String,
    /// The text of the entry module.
    pub text: String,
    /// The code on stdin of `aula draw`, a module that is no file too: its path and its text.
    pub stdin: Option<(String, String)>,
    /// The packages of aula that the host provides: they stay imports.
    pub provided: Vec<String>,
}

/// The bundle of a repository, split at each `import()` (ADR 16).
#[derive(Debug, Serialize, TS)]
pub struct RepositoryBundle {
    /// The path of the entry file in `files`.
    pub entry: String,
    /// The entry file, one file for each module that an `import()` loads, and the files of the code that
    /// they share.
    pub files: Vec<CodeOutput>,
    /// Each module and the modules that it imports with `import()`.
    pub lazy: Vec<(String, Vec<String>)>,
    /// What loads with what.
    #[ts(type = "BundleGraph")]
    pub graph: BundleGraph,
    /// Each module and the names in its imports that the bundler found, as written.
    pub found: Vec<(String, Vec<String>)>,
    /// The files that the bundler read: the modules, and the files that the scenes import.
    pub inputs: Vec<String>,
    /// The errors of the modules that do not build. Each of them is a module that throws its error, and
    /// loads only with a lazy part.
    #[ts(type = "Array<Diagnostic>")]
    pub broken: Vec<Diagnostic>,
}

/// What a bundle loads (`bundle-graph` of the engine, which has the TypeScript types).
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct BundleGraph {
    /// The entry file, and the file of each `import()`.
    pub parts: Vec<BundlePart>,
    /// The `import` statements of each module.
    pub imports: Vec<ModuleImports>,
}

/// A file that the page loads by itself.
#[derive(Debug, Serialize)]
pub struct BundlePart {
    /// The module whose `import()` it is the entry of; none for the entry file.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub module: Option<String>,
    /// The modules that load with it.
    pub loads: Vec<String>,
}

/// The `import` statements of a module.
#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ModuleImports {
    /// The module.
    pub module: String,
    /// Whether it is a module of a package.
    pub package_module: bool,
    /// Its statements, in their order.
    pub imports: Vec<ModuleImport>,
}

/// One `import` statement.
#[derive(Debug, Serialize)]
pub struct ModuleImport {
    /// The module that it imports.
    pub module: String,
    /// The place of the name of the module in the statement.
    pub place: Location,
}

/// What the check of the types of a repository starts with, before its bundle.
#[derive(Debug, Deserialize, TS)]
pub struct TypesInput {
    /// The absolute path of the root of the tree.
    pub root: String,
    /// The folder of `aula.json`: `""` for the root.
    pub folder: String,
    /// The path of the entry module, which is no file.
    pub entry: String,
    /// The text of the entry module.
    pub text: String,
    /// The code on stdin of `aula draw`, a module that is no file too: its path and its text.
    pub stdin: Option<(String, String)>,
    /// The packages that aula provides, and their dependencies: the absolute path of a `node_modules` folder with
    /// the types of each one.
    pub types: String,
    /// The names of the packages that aula provides.
    pub provided: Vec<String>,
}

/// What the check of the types needs of the bundle.
#[derive(Debug, Deserialize, TS)]
pub struct TypesBundle {
    /// `broken` of the bundle.
    #[ts(type = "Array<Diagnostic>")]
    pub broken: Vec<Diagnostic>,
    /// `found` of the bundle.
    pub found: Vec<(String, Vec<String>)>,
    /// The URL of the file of each lazy part, and its module.
    pub parts: Vec<(String, String)>,
}

/// The code of an import that leaves the folder of `aula.json`.
pub const OUTSIDE: &str = "import-outside";

/// The extensions of the modules that aula imports.
const MODULES: [&str; 7] = ["ts", "mts", "cts", "js", "mjs", "cjs", "json"];

/// `text` in quotes, as in JavaScript.
fn quoted(text: &str) -> String {
    serde_json::Value::from(text).to_string()
}

/// The error of the import of `specifier` when there is no file at `looked`.
#[must_use]
pub fn missing_file(specifier: &str, looked: &str) -> Diagnostic {
    Diagnostic::error(format!("no file {} (looked for {looked})", quoted(specifier)))
        .code("import-missing")
        .hint(
            "add the file, or correct the path: it starts at the folder of this file, like \"./pictures/shot.png\"",
        )
}

/// The error of the import of `specifier`, which is absolute or goes out of the folder of `aula.json` (ADR 58).
#[must_use]
pub fn outside_file(specifier: &str) -> Diagnostic {
    let (what, hint) = if specifier.starts_with('/') {
        ("is an absolute path", "write the path from the folder of this file, like \"./names.ts\"")
    } else {
        ("goes out of the folder of aula.json", "move the file into the folder of aula.json")
    };
    Diagnostic::error(format!("{} {what}", quoted(specifier))).code(OUTSIDE).hint(hint)
}

/// The error of the import of `specifier`, a file that is neither a module nor a file that a scene loads.
#[must_use]
pub fn unknown_file(specifier: &str) -> Diagnostic {
    let modules = MODULES.map(|one| format!(".{one}")).join(", ");
    let mut assets: Vec<&str> = Vec::new();
    for one in FileUse::ALL.iter().flat_map(|used| used.extensions()) {
        if !assets.contains(one) {
            assets.push(one);
        }
    }
    Diagnostic::error(format!("{} is not a module or a file that aula loads", quoted(specifier)))
        .code("import-kind")
        .hint(format!(
            "import a module ({modules}) or a file with one of these extensions: {}",
            assets.join(", ")
        ))
}

/// Whether aula loads the file `path`: a module, or a file of a scene.
#[must_use]
pub fn is_known_file(path: &str) -> bool {
    MODULES.contains(&extension(path).as_str()) || is_asset_file(path)
}

/// The folder of `path`.
#[must_use]
pub fn folder_of(path: &str) -> &str {
    path.rfind('/').map_or("", |at| &path[..at])
}

/// `relative` from the folder `from`.
#[must_use]
pub fn join(from: &str, relative: &str) -> String {
    let mut parts: Vec<&str> = from.split('/').filter(|part| !part.is_empty()).collect();
    for part in relative.split('/') {
        match part {
            "" | "." => {}
            ".." if parts.last().is_some_and(|last| *last != "..") => {
                parts.pop();
            }
            _ => parts.push(part),
        }
    }
    parts.join("/")
}

/// Whether `path` is in a package: `node_modules/<name>/…`.
#[must_use]
pub fn in_package(path: &str) -> bool {
    !path.starts_with("../")
        && (path.starts_with("node_modules/") || path.contains("/node_modules/"))
}

/// The path of `file` from `folder`, or none when it is not in it.
fn path_in<'a>(folder: &str, file: &'a str) -> Option<&'a str> {
    if file == ".." || file.starts_with("../") {
        return None;
    }
    if folder.is_empty() {
        return Some(file);
    }
    file.strip_prefix(folder)?.strip_prefix('/')
}

/// Whether `file` is in the folder `folder` of `aula.json`, or below it.
#[must_use]
pub fn in_folder(folder: &str, file: &str) -> bool {
    path_in(folder, file).is_some()
}

/// Whether `specifier` is a relative path, and not the name of a package.
#[must_use]
pub fn is_relative(specifier: &str) -> bool {
    matches!(specifier, "." | "..") || specifier.starts_with("./") || specifier.starts_with("../")
}

/// The error of the import of `specifier` in the module `importer`, when it is a path that leaves the folder
/// `folder` of `aula.json` (ADR 58). It reads the path as written: a symbolic link in the folder is a file of
/// the folder. A module of a package and the name of a package give none: the bundler checks the file that
/// they find.
#[must_use]
pub fn outside_import(folder: &str, importer: &str, specifier: &str) -> Option<Diagnostic> {
    if specifier.starts_with('/') {
        return Some(outside_file(specifier));
    }
    let own = path_in(folder, importer).filter(|_| is_relative(specifier))?;
    let path = join(folder_of(own), specifier);
    (!in_folder("", &path)).then(|| outside_file(specifier))
}
