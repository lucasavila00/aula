//! What the bundle of a repository is made of, from the modules that its `aula.json` names.

use aula_diagnostic::Diagnostic;
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::aula_json::{ModuleKind, missing_module};
use crate::paths::{relative, resolve};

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
    /// The theme module, absolute; none for a package specifier.
    pub theme: Option<String>,
    /// The `theme` field, as written.
    pub theme_written: String,
    /// The `theme` field when it is a package specifier (#1444).
    pub theme_specifier: Option<String>,
    /// True when the entry module exists.
    pub entry_exists: bool,
    /// True when the theme module exists; not read when `theme` is none.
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
    /// The path of the theme module from `tree_root` with `/`, or its package specifier as written.
    pub theme_path: String,
    /// The display path of the entry module from `repository`.
    pub entry_name: String,
    /// The `bad-entry` diagnostic of the first module that does not exist, in the order entry, then
    /// theme; a theme package specifier is not checked.
    #[ts(type = "Diagnostic | null")]
    pub missing: Option<Diagnostic>,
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
    let theme = input.theme.as_ref().map(|theme| resolve("/", theme));
    let tree_root =
        if relative(&repository, &folder).starts_with("..") { folder } else { repository.clone() };
    let entry_name = name_from(&repository, &entry);
    let theme_path = match (&input.theme_specifier, &theme) {
        (Some(specifier), _) => specifier.clone(),
        (None, Some(theme)) => relative(&tree_root, theme),
        (None, None) => input.theme_written.clone(),
    };
    let missing = |kind, written: &str, name: &str| {
        Some(missing_module(&input.shown, kind, written, Some(name)))
    };
    let missing = match &theme {
        _ if !input.entry_exists => missing(ModuleKind::Entry, &input.entry_written, &entry_name),
        Some(theme) if !input.theme_exists => {
            missing(ModuleKind::Theme, &input.theme_written, &name_from(&repository, theme))
        }
        _ => None,
    };
    let entry_path = relative(&tree_root, &entry);
    RepositoryPlan { tree_root, entry_path, theme_path, entry_name, missing }
}

/// The `bad-entry` diagnostic of a repository whose bundle failed because its `theme` package
/// specifier (`theme_specifier`) could not be found: one of `errors` names it as missing, or has its
/// place at line 1 of the synthetic repository entry (`aula-entry.ts`). None when the theme is not a
/// package specifier or no error is about it.
pub fn theme_error(
    errors: &[Diagnostic],
    shown: &str,
    theme_written: &str,
    theme_specifier: Option<&str>,
) -> Option<Diagnostic> {
    let specifier = theme_specifier?;
    let missing = format!(
        "cannot find the package \"{specifier}\" in node_modules or the workspace packages"
    );
    let at_repository_entry = |d: &Diagnostic| {
        d.location.as_ref().is_some_and(|at| at.file == "aula-entry.ts" && at.line == 1)
    };
    errors
        .iter()
        .any(|d| d.message == missing || at_repository_entry(d))
        .then(|| missing_module(shown, ModuleKind::Theme, theme_written, None))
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
            theme: Some("/work/videos/en/theme.ts".into()),
            theme_written: "./theme.ts".into(),
            theme_specifier: None,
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
        let missing = both.missing.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares entry "./index.ts", but videos/en/index.ts does not exist"#
        );

        let missing = plan(&input(true, false)).missing.unwrap();
        assert_eq!(missing.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            missing.message,
            r#"aula.json declares theme "./theme.ts", but videos/en/theme.ts does not exist"#
        );

        assert!(plan(&input(true, true)).missing.is_none());
    }

    #[test]
    fn the_tree_of_a_folder_outside_the_working_directory_is_that_folder() {
        let outside = RepositoryInput { repository: "/other".into(), ..input(true, true) };
        let outside = plan(&outside);
        assert_eq!(outside.tree_root, "/work/videos/en");
        assert_eq!(outside.entry_path, "index.ts");
        assert_eq!(outside.entry_name, "../work/videos/en/index.ts");
    }

    #[test]
    fn the_plan_keeps_a_theme_specifier() {
        let specifier = plan(&RepositoryInput {
            theme: None,
            theme_written: "my-kit/theme".into(),
            theme_specifier: Some("my-kit/theme".into()),
            ..input(true, true)
        });
        assert_eq!(specifier.theme_path, "my-kit/theme");
        assert!(specifier.missing.is_none());
    }

    #[test]
    fn the_error_of_a_missing_theme_package_names_aula_json() {
        let error = Diagnostic::error(
            r#"cannot find the package "missing-kit/theme" in node_modules or the workspace packages"#,
        );
        let written = "missing-kit/theme";
        let found =
            theme_error(std::slice::from_ref(&error), "aula.json", written, Some(written)).unwrap();
        assert_eq!(found.code.as_deref(), Some("bad-entry"));
        assert_eq!(
            found.message,
            r#"aula.json declares theme "missing-kit/theme", but it does not exist"#
        );
        assert!(theme_error(&[], "aula.json", written, Some(written)).is_none());
        assert!(theme_error(&[error], "aula.json", "./theme.ts", None).is_none());
    }
}
