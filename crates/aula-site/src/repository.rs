//! The repository of a folder: its `aula.json`, and the two modules that the file names.

use aula_contract::aula_json::{self, AulaJson};
use aula_diagnostic::{Diagnostic, Location};
use serde::Serialize;
use ts_rs::TS;

use crate::paths::{relative, resolve};

/// The module that an `aula.json` names: its entry module or its theme module.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum ModuleKind {
    /// The `entry` module.
    Entry,
    /// The `theme` module.
    Theme,
}

impl ModuleKind {
    /// `entry` or `theme`, as the messages name it.
    fn name(self) -> &'static str {
        match self {
            ModuleKind::Entry => "entry",
            ModuleKind::Theme => "theme",
        }
    }
}

/// The repository that an `aula.json` declares.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct DeclaredRepository {
    /// The fields of `aula.json`.
    #[serde(flatten)]
    pub json: AulaJson,
    /// The folder of `aula.json`, absolute.
    pub folder: String,
    /// The folder of the tree of the modules, absolute: the working directory when `folder` is inside it,
    /// else `folder`.
    pub tree_root: String,
    /// The path of `aula.json` from `tree_root`, with `/`.
    pub file: String,
    /// The path of the entry module from `tree_root`, with `/`.
    pub entry_path: String,
    /// The path of the theme module from `tree_root`, with `/`.
    pub theme_path: String,
    /// The display path of the entry module from the working directory.
    pub entry_name: String,
}

/// `at` as the messages name it from the working directory `cwd`.
fn name_from(cwd: &str, at: &str) -> String {
    let name = relative(cwd, at);
    if name.is_empty() { at.to_owned() } else { name }
}

/// The repository that the `aula.json` of `folder` declares, with the working directory `cwd`. `text` is the text
/// of the file, or `None` when it cannot be read. `exists` says if a file is there.
///
/// # Errors
///
/// `bad-aula-json` for a malformed file. `bad-entry` for the first module that is not in `folder` (ADR 58) or
/// does not exist, in the order entry, then theme.
pub fn declared(
    cwd: &str,
    folder: &str,
    text: Option<&str>,
    exists: impl Fn(&str) -> bool,
) -> Result<DeclaredRepository, Diagnostic> {
    let cwd = resolve("/", cwd);
    let folder = resolve("/", folder);
    let file = resolve(&folder, "aula.json");
    let shown = name_from(&cwd, &file);
    let json = aula_json::read(&shown, text)?.known(&shown)?;
    let module = |kind, written: &str| {
        let module = resolve(&folder, written);
        if relative(&folder, &module).starts_with("../") {
            Err(outside_module(&shown, kind, written))
        } else if exists(&module) {
            Ok(module)
        } else {
            Err(missing_module(&shown, kind, written, &name_from(&cwd, &module)))
        }
    };
    let entry = module(ModuleKind::Entry, &json.entry)?;
    let theme = module(ModuleKind::Theme, &json.theme)?;
    let outside = relative(&cwd, &folder).starts_with("..");
    let tree_root = if outside { folder.clone() } else { cwd.clone() };
    Ok(DeclaredRepository {
        file: relative(&tree_root, &file),
        entry_path: relative(&tree_root, &entry),
        theme_path: relative(&tree_root, &theme),
        entry_name: name_from(&cwd, &entry),
        json,
        folder,
        tree_root,
    })
}

/// The `bad-entry` diagnostic of the module `written` that `aula.json` `shown` names as `kind`:
/// it does not exist. `module` is the display path of the module.
fn missing_module(shown: &str, kind: ModuleKind, written: &str, module: &str) -> Diagnostic {
    let kind = kind.name();
    Diagnostic::error(format!("{shown} declares {kind} \"{written}\", but {module} does not exist"))
        .code("bad-entry")
        .at(Location::new(shown, 1, 0))
        .hint(format!("create the {kind} module, or fix the {kind} field of aula.json"))
}

/// The `bad-entry` diagnostic of the module `written` that `aula.json` `shown` names as `kind`:
/// it is not in the folder of `aula.json`, or below it.
fn outside_module(shown: &str, kind: ModuleKind, written: &str) -> Diagnostic {
    let kind = kind.name();
    Diagnostic::error(format!(
        "{shown} declares {kind} \"{written}\", which is not in the folder of aula.json"
    ))
    .code("bad-entry")
    .at(Location::new(shown, 1, 0))
    .hint(format!("move the {kind} module into the folder of aula.json"))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The repository of `/work/videos/en` from `cwd`, with only the modules `there`.
    fn from(cwd: &str, there: &[&str]) -> Result<DeclaredRepository, Diagnostic> {
        let text = r#"{"entry": "./index.ts", "theme": "./theme.ts", "language": "en"}"#;
        let exists = |at: &str| there.iter().any(|name| at == format!("/work/videos/en/{name}"));
        declared(cwd, "/work/videos/en", Some(text), exists)
    }

    #[test]
    fn a_repository_has_its_paths_and_checks_the_entry_before_the_theme() {
        let both = from("/work", &["index.ts", "theme.ts"]).unwrap();
        assert_eq!((&*both.tree_root, &*both.folder), ("/work", "/work/videos/en"));
        assert_eq!(both.file, "videos/en/aula.json");
        assert_eq!((&*both.json.entry, &*both.json.theme), ("./index.ts", "./theme.ts"));
        assert_eq!(both.entry_path, "videos/en/index.ts");
        assert_eq!(both.theme_path, "videos/en/theme.ts");
        assert_eq!(both.entry_name, "videos/en/index.ts");

        let missing = from("/work", &[]).unwrap_err();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"videos/en/aula.json declares entry "./index.ts", but videos/en/index.ts does not exist"#
        );

        let missing = from("/work", &["index.ts"]).unwrap_err();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"videos/en/aula.json declares theme "./theme.ts", but videos/en/theme.ts does not exist"#
        );
    }

    #[test]
    fn the_tree_of_a_folder_outside_the_working_directory_is_that_folder() {
        let outside = from("/other", &["index.ts", "theme.ts"]).unwrap();
        assert_eq!(outside.tree_root, "/work/videos/en");
        assert_eq!((&*outside.file, &*outside.entry_path), ("aula.json", "index.ts"));
        assert_eq!(outside.entry_name, "../work/videos/en/index.ts");
    }
}
