//! What the bundle of a repository is made of, from the modules that its `aula.json` names.

use aula_diagnostic::{Diagnostic, Location};
use serde::{Deserialize, Serialize};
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

/// What the repository of a folder declares.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryInput {
    /// The display path of `aula.json` from the working directory.
    pub shown: String,
    /// The working directory: display paths are from it.
    pub repository: String,
    /// The folder of `aula.json`.
    pub folder: String,
    /// The entry module, absolute.
    pub entry: String,
    /// The `entry` field, as written.
    pub entry_written: String,
    /// The theme module, absolute.
    pub theme: String,
    /// The `theme` field, as written.
    pub theme_written: String,
    /// True when the entry module exists.
    pub entry_exists: bool,
    /// True when the theme module exists.
    pub theme_exists: bool,
}

/// The plan of a repository from its `aula.json`.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RepositoryPlan {
    /// The folder of the tree of the bundle: `repository` when `folder` is inside it, else `folder`.
    pub tree_root: String,
    /// The path of the entry module from `tree_root`, with `/`.
    pub entry_path: String,
    /// The path of the theme module from `tree_root`, with `/`.
    pub theme_path: String,
    /// The display path of the entry module from `repository`.
    pub entry_name: String,
    /// The `bad-entry` diagnostic of the first module that is not in the folder of `aula.json` (ADR 58)
    /// or does not exist, in the order entry, then theme.
    #[ts(type = "Diagnostic | null")]
    pub problem: Option<Diagnostic>,
}

/// `at` as the messages name it from `repository`.
fn name_from(repository: &str, at: &str) -> String {
    let name = relative(repository, at);
    if name.is_empty() { at.to_owned() } else { name }
}

/// The plan of the repository described by `input`.
pub fn plan(input: &RepositoryInput) -> RepositoryPlan {
    let repository = resolve("/", &input.repository);
    let folder = resolve("/", &input.folder);
    let entry = resolve("/", &input.entry);
    let theme = resolve("/", &input.theme);
    let outside = relative(&repository, &folder).starts_with("..");
    let tree_root = if outside { folder.clone() } else { repository.clone() };
    let entry_name = name_from(&repository, &entry);
    let problem = |kind, written: &str, module: &str, exists: bool| {
        if relative(&folder, module).starts_with("../") {
            Some(outside_module(&input.shown, kind, written))
        } else if exists {
            None
        } else {
            Some(missing_module(&input.shown, kind, written, &name_from(&repository, module)))
        }
    };
    let problem = problem(ModuleKind::Entry, &input.entry_written, &entry, input.entry_exists)
        .or_else(|| problem(ModuleKind::Theme, &input.theme_written, &theme, input.theme_exists));
    let theme_path = relative(&tree_root, &theme);
    let entry_path = relative(&tree_root, &entry);
    RepositoryPlan { tree_root, entry_path, theme_path, entry_name, problem }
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

    fn input(entry_exists: bool, theme_exists: bool) -> RepositoryInput {
        RepositoryInput {
            shown: "aula.json".into(),
            repository: "/work".into(),
            folder: "/work/videos/en".into(),
            entry: "/work/videos/en/index.ts".into(),
            entry_written: "./index.ts".into(),
            theme: "/work/videos/en/theme.ts".into(),
            theme_written: "./theme.ts".into(),
            entry_exists,
            theme_exists,
        }
    }

    #[test]
    fn the_plan_names_the_tree_and_checks_the_entry_before_the_theme() {
        let both = plan(&input(false, false));
        assert_eq!(both.tree_root, "/work");
        assert_eq!(both.entry_path, "videos/en/index.ts");
        assert_eq!(both.theme_path, "videos/en/theme.ts");
        assert_eq!(both.entry_name, "videos/en/index.ts");
        let missing = both.problem.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares entry "./index.ts", but videos/en/index.ts does not exist"#
        );

        let missing = plan(&input(true, false)).problem.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares theme "./theme.ts", but videos/en/theme.ts does not exist"#
        );

        assert!(plan(&input(true, true)).problem.is_none());
    }

    #[test]
    fn the_tree_of_a_folder_outside_the_working_directory_is_that_folder() {
        let outside = RepositoryInput { repository: "/other".into(), ..input(true, true) };
        let outside = plan(&outside);
        assert_eq!(outside.tree_root, "/work/videos/en");
        assert_eq!(outside.entry_path, "index.ts");
        assert_eq!(outside.entry_name, "../work/videos/en/index.ts");
    }
}
