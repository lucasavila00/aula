//! The project of a folder: its `aula.json`, and the modules that the file names.

use std::collections::BTreeSet;
use std::fmt::Write as _;

use aula_contract::NarrationLanguage;
use aula_contract::aula_json::{self, AulaJson};
use aula_diagnostic::Diagnostic;
use serde::Serialize;
use ts_rs::TS;

use crate::link_id::{self, Random};
use crate::modules::{folder_of, package_file};
use crate::paths::{relative, resolve};

/// The module that a command imports first, from the root of the tree. It is no file: aula writes it.
pub const ENTRY: &str = "aula-entry.ts";

/// The project that an `aula.json` declares. A path of a module is from `tree_root`, with `/`.
#[derive(Clone, Debug, PartialEq)]
pub struct DeclaredProject {
    /// The fields of `aula.json`.
    pub json: AulaJson,
    /// The folder of `aula.json`, absolute.
    pub folder: String,
    /// The folder of the tree of the modules, absolute: the working directory when `folder` is inside it,
    /// else `folder`.
    pub tree_root: String,
    /// The path of `aula.json` from `tree_root`, with `/`.
    pub file: String,
    /// The display path of `aula.json` from the working directory.
    pub shown: String,
    /// The path of the theme module.
    pub theme: String,
    /// The modules of each video, in the order of `aula.json`.
    pub videos: Vec<VideoModules>,
}

/// The modules of a video. A path is from the root of the tree.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct VideoModules {
    /// The id of the video.
    pub id: String,
    /// Its own module.
    pub module: String,
    /// The theme module of its playlist.
    pub playlist_theme: Option<String>,
}

/// What the code of a run gets of its project. [`RunProject::entry`] imports the modules that it names.
#[derive(Clone, Debug, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RunProject {
    /// The language of the narration.
    #[ts(type = "NarrationLanguage")]
    pub language: NarrationLanguage,
    /// Whether each warning is an error.
    pub warnings_are_errors: bool,
    /// The path of the theme module.
    pub theme: String,
    /// The videos of the command, in the order of `aula.json`.
    pub videos: Vec<VideoModules>,
}

impl RunProject {
    /// The text of the module [`ENTRY`]: its default export has the exports of each module, by its path. `code` is the
    /// module of the code of `aula draw`, a lazy part.
    #[must_use]
    pub fn entry(&self, code: Option<&str>) -> String {
        let of_videos =
            self.videos.iter().flat_map(|video| video.playlist_theme.iter().chain([&video.module]));
        let modules: BTreeSet<_> = of_videos.chain([&self.theme]).collect();
        let mut imports = String::new();
        let mut exports = String::new();
        for (at, path) in modules.into_iter().enumerate() {
            let _ =
                writeln!(imports, "import * as module{at} from {};", quoted(&format!("./{path}")));
            let _ = write!(exports, " {}: module{at},", quoted(path));
        }
        let code = code.map(|path| {
            format!("export const code = () => import({});\n", quoted(&format!("./{path}")))
        });
        format!("{imports}export default {{{exports} }};\n{}", code.unwrap_or_default())
    }
}

impl DeclaredProject {
    /// The folder of `aula.json` from `tree_root`: `""` for the root.
    #[must_use]
    pub fn json_folder(&self) -> &str {
        folder_of(&self.file)
    }

    /// The theme modules: that of the project, then those of its playlists.
    #[must_use]
    pub fn themes(&self) -> Vec<&str> {
        let mut themes = vec![&*self.theme];
        for theme in self.videos.iter().filter_map(|video| video.playlist_theme.as_deref()) {
            if !themes.contains(&theme) {
                themes.push(theme);
            }
        }
        themes
    }

    /// The project for a command that uses the videos `ids`.
    #[must_use]
    pub fn run(&self, ids: &[String]) -> RunProject {
        let videos = self.videos.iter().filter(|video| ids.contains(&video.id));
        RunProject {
            language: self.json.language,
            warnings_are_errors: self.json.warnings_are_errors,
            theme: self.theme.clone(),
            videos: videos.cloned().collect(),
        }
    }

    /// The name of the module or the file `path` of the tree, as the messages show it from the working directory
    /// `cwd`: `node_modules/<name>/…` for a file of a package. `None` for a file of aula.
    #[must_use]
    pub fn name(&self, cwd: &str, path: &str) -> Option<String> {
        match package_file(path) {
            Some((package, _)) if package.starts_with("@beff/aula") => None,
            Some((package, file)) => Some(format!("node_modules/{package}/{file}")),
            None => Some(relative(cwd, &resolve(&self.tree_root, path))),
        }
    }
}

/// `text` as a string of JavaScript.
fn quoted(text: &str) -> String {
    serde_json::Value::from(text).to_string()
}

/// The error of the folder `folder`, which has no `aula.json`.
#[must_use]
pub fn no_aula_json(folder: &str) -> Diagnostic {
    Diagnostic::error(format!("no aula.json in {folder}"))
        .code("no-aula-json")
        .hint(format!("create {folder}/aula.json: {}", aula_json::EXAMPLE))
}

/// `at` as the messages name it from the working directory `cwd`.
fn name_from(cwd: &str, at: &str) -> String {
    let name = relative(cwd, at);
    if name.is_empty() { at.to_owned() } else { name }
}

/// The project that the `aula.json` of `folder` declares, with the working directory `cwd`. `text` is the text
/// of the file, or `None` when it cannot be read. `exists` says if a file is there. `random` gives new random bytes for the
/// link id that a fix has.
///
/// # Errors
///
/// Those of [`aula_json::read`]. Else `bad-module` for each module that is not in `folder` (ADR 24) or does not exist, and
/// the problem of each link id.
pub fn declared(
    cwd: &str,
    folder: &str,
    text: Option<&str>,
    exists: impl Fn(&str) -> bool,
    random: impl FnMut() -> Random,
) -> Result<DeclaredProject, Vec<Diagnostic>> {
    let cwd = resolve("/", cwd);
    let folder = resolve("/", folder);
    let file = resolve(&folder, "aula.json");
    let shown = name_from(&cwd, &file);
    let json = aula_json::read(&shown, text)?;
    let place = |path: &str| aula_json::place(&shown, text.unwrap_or_default(), path);
    let outside = relative(&cwd, &folder).starts_with("..");
    let tree_root = if outside { folder.clone() } else { cwd.clone() };
    let mut problems = Vec::new();
    // The path from the root of the tree of the module `written`, the value at `path` of the file.
    let mut module = |path: String, written: &str| {
        let module = resolve(&folder, written);
        let problem = |message: String| {
            let message = format!("{}: {message}", aula_json::field(&path));
            Diagnostic::error(message).code("bad-module").at(place(&path))
        };
        if relative(&folder, &module).starts_with("../") {
            let message = format!("{written:?} is not in the folder of aula.json");
            problems.push(problem(message).hint("move the module into the folder of aula.json"));
        } else if !exists(&module) {
            let message = format!("{} does not exist", name_from(&cwd, &module));
            problems.push(problem(message).hint("create the module, or correct the path"));
        }
        relative(&tree_root, &module)
    };
    let theme = module("theme".to_owned(), &json.theme);
    let mut videos = Vec::new();
    for (at, playlist) in json.playlists.iter().enumerate() {
        let path = format!("playlists/{at}");
        let theme = playlist.theme.as_deref();
        let theme = theme.map(|written| module(format!("{path}/theme"), written));
        videos.extend(playlist.videos.iter().enumerate().map(|(at, video)| VideoModules {
            id: video.id.clone(),
            module: module(format!("{path}/videos/{at}/module"), &video.module),
            playlist_theme: theme.clone(),
        }));
    }
    problems.extend(link_id::problems(&json, place, random));
    if !problems.is_empty() {
        problems.sort_by(|a, b| a.location.cmp(&b.location));
        return Err(problems);
    }
    let file = relative(&tree_root, &file);
    Ok(DeclaredProject { json, file, shown, theme, videos, folder, tree_root })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = r#"{"language": "en", "theme": "./theme.ts", "title": "All", "playlists": [
{"id": "a", "title": "A", "theme": "./a.ts", "videos": [{"id": "one", "module": "./one/index.ts"}]},
{"id": "b", "title": "B", "videos": [{"id": "two", "module": "./two/index.ts"}]}
]}"#;
    const THERE: &[&str] = &["theme.ts", "a.ts", "one/index.ts", "two/index.ts"];

    /// The project of `/work/videos/en` from `cwd`, with only the modules `there`.
    fn from(cwd: &str, there: &[&str]) -> Result<DeclaredProject, Vec<Diagnostic>> {
        let exists = |at: &str| there.iter().any(|name| at == format!("/work/videos/en/{name}"));
        declared(cwd, "/work/videos/en", Some(TEXT), exists, Random::default)
    }

    #[test]
    fn a_run_imports_only_the_modules_of_its_videos() {
        let project = from("/work", THERE).unwrap();
        assert_eq!((&*project.tree_root, &*project.folder), ("/work", "/work/videos/en"));
        assert_eq!(
            (&*project.file, &*project.shown),
            ("videos/en/aula.json", "videos/en/aula.json")
        );
        let entry = |id: &str| project.run(&[id.to_owned()]).entry(None);
        assert_eq!(
            entry("one"),
            r#"import * as module0 from "./videos/en/a.ts";
import * as module1 from "./videos/en/one/index.ts";
import * as module2 from "./videos/en/theme.ts";
export default { "videos/en/a.ts": module0, "videos/en/one/index.ts": module1, "videos/en/theme.ts": module2, };
"#
        );
        assert!(!entry("two").contains("one"));
        let drawing = project.run(&[]).entry(Some("videos/<stdin>.ts"));
        assert!(drawing.ends_with("export const code = () => import(\"./videos/<stdin>.ts\");\n"));
    }

    #[test]
    fn the_tree_of_a_folder_outside_the_working_directory_is_that_folder() {
        let outside = from("/other", THERE).unwrap();
        assert_eq!(outside.tree_root, "/work/videos/en");
        assert_eq!((&*outside.file, &*outside.theme), ("aula.json", "theme.ts"));
        assert_eq!(outside.shown, "../work/videos/en/aula.json");
        assert_eq!(outside.name("/other", "a.ts").as_deref(), Some("../work/videos/en/a.ts"));
    }

    #[test]
    fn a_file_has_its_name_from_the_working_directory_and_aula_has_none() {
        let project = from("/work/videos", THERE).unwrap();
        for (path, name) in [
            ("en/a.ts", Some("en/a.ts")),
            ("node_modules/kit/logo.svg", Some("node_modules/kit/logo.svg")),
            ("en/node_modules/@a/kit/b/logo.svg", Some("node_modules/@a/kit/b/logo.svg")),
            ("node_modules/@beff/aula/x.ts", None),
        ] {
            assert_eq!(project.name("/work/videos", path).as_deref(), name, "{path}");
        }
    }
}
