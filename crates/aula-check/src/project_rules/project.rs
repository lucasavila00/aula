//! The project of a folder: its `aula.json`, and the modules that the file names.

use aula_contract::NarrationLanguage;
use aula_contract::aula_json::{self, AulaJson, PartProblem};
use aula_contract::link_id::{self, LinkIdBytes};
use aula_diagnostic::{Diagnostic, Location};
use serde::Serialize;
use ts_rs::TS;

use crate::project_rules::paths::{relative, resolve};

/// The project that an `aula.json` declares. A path of a module is from the folder of `aula.json`, with `/`.
#[derive(Clone, Debug, PartialEq)]
pub struct DeclaredProject {
    /// The fields of `aula.json`. Its `cloud` is the origin of `--cloud`, when the command has one.
    pub json: AulaJson,
    /// The folder of `aula.json`, absolute.
    pub folder: String,
    /// The display path of `aula.json` from the working directory.
    pub shown: String,
    /// The path of the theme module.
    pub theme: String,
    /// The videos, in the order of `aula.json`.
    pub videos: Vec<RunVideo>,
    /// The problems of the modules and of the link ids, in the order of their places.
    pub problems: Vec<PartProblem>,
}

/// A place in a file of the project, with the path of the file from the folder of `aula.json`. A person reads the name of the
/// file, from the working directory: a [`Location`], which `Graph::place` and `placeOf` make from this.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct FilePlace {
    /// The path of the file, as the graph and the stack frames have it.
    pub id: String,
    /// The line, from 1.
    pub line: u32,
    /// The column, from 1. 0: it is not known.
    pub col: u32,
}

/// A video of `aula.json`, as the code of a run gets it. A path is from the folder of `aula.json`.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
#[serde(rename_all = "camelCase")]
pub struct RunVideo {
    /// Its `localId`.
    pub local_id: String,
    /// Its title.
    pub title: String,
    /// The place of its title in `aula.json`: that of an error of the video that no module has.
    pub place: FilePlace,
    /// The seed of its music. `None`: it has no music.
    pub seed: Option<String>,
    /// Its own theme module.
    pub theme: Option<String>,
    /// The module of its thumbnail.
    pub thumbnail: String,
    /// The module of its intro. `None`: the intro is only the title.
    pub intro: Option<String>,
    /// The module of each chapter, in order.
    pub chapters: Vec<String>,
    /// The theme module of its playlist.
    pub playlist_theme: Option<String>,
}

impl RunVideo {
    /// The number of its chapters: that of the last one. The intro is chapter 0.
    #[must_use]
    pub fn count(&self) -> u32 {
        u32::try_from(self.chapters.len()).unwrap_or(u32::MAX)
    }

    /// The module of the chapter `number`, with its path in the video of `aula.json`. An intro that is only the title has none.
    #[must_use]
    pub fn module(&self, number: u32) -> Option<(String, &str)> {
        let Some(at) = number.checked_sub(1) else {
            return self.intro.as_deref().map(|intro| ("intro".to_owned(), intro));
        };
        let chapter = self.chapters.get(at as usize)?;
        Some((format!("chapters/{at}"), chapter))
    }
}

/// What the code of a run gets of its project. It loads the modules that this names (ADR 16).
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
    pub videos: Vec<RunVideo>,
}

impl DeclaredProject {
    /// The project for a command that uses the videos `local_ids`.
    #[must_use]
    pub fn run(&self, local_ids: &[String]) -> RunProject {
        let videos = self.videos.iter().filter(|video| local_ids.contains(&video.local_id));
        RunProject {
            language: self.json.language,
            warnings_are_errors: self.json.warnings_are_errors,
            theme: self.theme.clone(),
            videos: videos.cloned().collect(),
        }
    }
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
/// of the file, or `None` when it cannot be read. `listed` gives the path of the module that a path of the file names, or its
/// error: then the module has the problem `bad-module`, and its path stays as written. `random` gives new random bytes for the
/// link id that a fix has. `cloud` is the origin of `--cloud`, which takes the place of the `cloud` of the file.
///
/// # Errors
///
/// Those of [`aula_json::read`].
pub fn declared(
    cwd: &str,
    folder: &str,
    text: Option<&str>,
    listed: impl Fn(&str) -> Result<String, Diagnostic>,
    random: impl FnMut() -> LinkIdBytes,
    cloud: Option<String>,
) -> Result<DeclaredProject, Vec<Diagnostic>> {
    let cwd = resolve("/", cwd);
    let folder = resolve("/", folder);
    let file = resolve(&folder, "aula.json");
    let shown = name_from(&cwd, &file);
    let mut json = aula_json::read(&shown, text)?;
    json.cloud = cloud.or(json.cloud);
    let text = text.unwrap_or_default();
    let place = |path: &str| aula_json::place(&shown, text, path);
    let mut problems = link_id::problems(&json, place, random);
    // The path of the module `written`, the value at `path` of the file.
    let mut module = |path: String, written: &str| {
        listed(written).unwrap_or_else(|mut problem| {
            problem.message = format!("{}: {}", aula_json::field(&path), problem.message);
            let problem = problem.code("bad-module").at(place(&path));
            problems.push(PartProblem { part: path, problem });
            written.to_owned()
        })
    };
    let theme = module("theme".to_owned(), &json.theme);
    let mut videos = Vec::new();
    for (at, playlist) in json.playlists.iter().enumerate() {
        let path = format!("playlists/{at}");
        let theme = playlist.theme.as_deref();
        let theme = theme.map(|written| module(format!("{path}/theme"), written));
        videos.extend(playlist.videos.iter().enumerate().map(|(at, video)| {
            let path = format!("{path}/videos/{at}");
            let chapters = video.chapters.iter().enumerate();
            RunVideo {
                local_id: video.local_id.clone(),
                title: video.title.clone(),
                place: {
                    let Location { line, col, .. } = place(&format!("{path}/title"));
                    FilePlace { id: "aula.json".to_owned(), line, col }
                },
                seed: video.music.clone(),
                theme: video.theme.as_deref().map(|at| module(format!("{path}/theme"), at)),
                thumbnail: module(format!("{path}/thumbnail"), &video.thumbnail),
                intro: video.intro.as_deref().map(|at| module(format!("{path}/intro"), at)),
                chapters: chapters
                    .map(|(at, chapter)| module(format!("{path}/chapters/{at}"), chapter))
                    .collect(),
                playlist_theme: theme.clone(),
            }
        }));
    }
    problems.sort_by(|a, b| a.problem.location.cmp(&b.problem.location));
    Ok(DeclaredProject { json, shown, theme, videos, folder, problems })
}

#[cfg(test)]
mod tests {
    use super::*;

    const TEXT: &str = r#"{"language": "en", "theme": "./theme.ts", "title": "All", "playlists": [
{"id": "a", "title": "A", "theme": "./a.ts", "videos": [{"localId": "one", "title": "One", "music": false, "theme": "./one/look.ts",
 "thumbnail": "./one/t.ts", "chapters": ["./one/2.ts", "./one/1.ts"]}]},
{"id": "b", "title": "B", "videos": [{"localId": "two", "title": "Two", "music": {"seed": "two"},
 "thumbnail": "./two/t.ts", "chapters": []}]}
]}"#;

    #[test]
    fn a_project_has_the_modules_that_its_graph_gives_and_each_error_at_its_place() {
        let of = |listed: &dyn Fn(&str) -> Result<String, Diagnostic>| {
            declared("/work", "/work/en", Some(TEXT), listed, LinkIdBytes::default, None)
        };
        let project = of(&|path| Ok(path.replace("./", "real/"))).unwrap();
        assert_eq!((&*project.folder, &*project.shown), ("/work/en", "en/aula.json"));
        assert_eq!(project.theme, "real/theme.ts");
        assert_eq!(project.videos[0].playlist_theme.as_deref(), Some("real/a.ts"));
        let run = project.run(&["one".to_owned()]);
        assert_eq!(run.videos.len(), 1);
        assert_eq!(run.videos[0].chapters, ["real/one/2.ts", "real/one/1.ts"]);
        assert_eq!(run.videos[0].place.id, "aula.json");
        let gone = |path: &str| match path {
            "./one/1.ts" | "./a.ts" => Err(Diagnostic::error("gone")),
            path => Ok(path.to_owned()),
        };
        let problems = of(&gone).unwrap().problems;
        let said = problems.iter().map(|PartProblem { part, problem }| {
            (&**part, &*problem.message, problem.location.as_ref().unwrap().line)
        });
        assert_eq!(
            said.collect::<Vec<_>>(),
            [
                ("playlists/0/theme", "playlists[0].theme: gone", 2),
                ("playlists/0/videos/0/chapters/1", "playlists[0].videos[0].chapters[1]: gone", 3)
            ]
        );
    }
}
