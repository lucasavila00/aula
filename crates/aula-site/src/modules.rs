//! The modules of a project, and the errors of an import. The graph that finds the files is in `aula-runtime`.
//!
//! Each path is from the folder of `aula.json`, with `/`.

use aula_diagnostic::{Diagnostic, Location};
use aula_media::{FileUse, extension, is_asset_file};

/// The `import` statements of a module.
#[derive(Debug)]
pub struct ModuleImports {
    /// The module.
    pub module: String,
    /// Whether it is a module of a package.
    pub package_module: bool,
    /// Its statements, in their order.
    pub imports: Vec<ModuleImport>,
}

/// One `import` statement.
#[derive(Debug)]
pub struct ModuleImport {
    /// The module that it imports.
    pub module: String,
    /// The place of the name of the module in the statement.
    pub place: Location,
}

/// The code of an import that leaves the folder of `aula.json`.
const OUTSIDE: &str = "import-outside";

/// The extensions of the modules with code that aula imports.
const MODULES: [&str; 4] = ["ts", "mts", "js", "mjs"];

/// The error of the import of `specifier` when there is no file at `looked`.
#[must_use]
pub fn missing_file(specifier: &str, looked: &str) -> Diagnostic {
    Diagnostic::error(format!("no file {specifier:?} (looked for {looked})"))
        .code("import-missing")
        .hint(
            "add the file, or correct the path: it starts at the folder of this file, like \"./pictures/shot.png\"",
        )
}

/// The error of the import of `specifier`, which is absolute or goes out of the folder of `aula.json` (ADR 24).
#[must_use]
pub fn outside_file(specifier: &str) -> Diagnostic {
    let (what, hint) = if specifier.starts_with('/') {
        ("is an absolute path", "write the path from the folder of this file, like \"./names.ts\"")
    } else {
        ("goes out of the folder of aula.json", "move the file into the folder of aula.json")
    };
    Diagnostic::error(format!("{specifier:?} {what}")).code(OUTSIDE).hint(hint)
}

/// The error of the import of `specifier`, a file that is neither a module nor a file that a scene loads.
#[must_use]
pub fn unknown_file(specifier: &str) -> Diagnostic {
    let modules = MODULES.map(|one| format!(".{one}")).join(", ");
    let kind = match &*extension(specifier) {
        "" => "a file with no type in its name".to_owned(),
        kind => format!("a .{kind} file"),
    };
    let mut assets: Vec<&str> = Vec::new();
    for one in FileUse::ALL.iter().flat_map(|used| used.extensions()) {
        if !assets.contains(one) {
            assets.push(one);
        }
    }
    Diagnostic::error(format!("{specifier:?} is {kind}: aula does not load this type"))
        .code("import-kind")
        .hint(format!(
            "aula loads modules ({modules}), data (.json) and files with one of these extensions: {}",
            assets.join(", ")
        ))
}

/// Whether the file `path` is a module with code.
#[must_use]
pub fn is_code_file(path: &str) -> bool {
    MODULES.contains(&extension(path).as_str())
}

/// Whether aula loads the file `path`: a module, or a file of a scene.
#[must_use]
pub fn is_known_file(path: &str) -> bool {
    is_code_file(path) || extension(path) == "json" || is_asset_file(path)
}

/// The name of the package of `specifier`, and the path in it: `@a/b/c` is `@a/b` and `c`.
#[must_use]
pub fn package_of(specifier: &str) -> (&str, &str) {
    let parts = if specifier.starts_with('@') { 2 } else { 1 };
    match specifier.match_indices('/').nth(parts - 1) {
        Some((at, _)) => (&specifier[..at], &specifier[at + 1..]),
        None => (specifier, ""),
    }
}

/// Whether `specifier` is a relative path, and not the name of a package.
#[must_use]
pub fn is_relative(specifier: &str) -> bool {
    matches!(specifier, "." | "..") || specifier.starts_with("./") || specifier.starts_with("../")
}
