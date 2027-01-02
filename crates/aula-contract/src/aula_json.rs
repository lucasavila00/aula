//! The `aula.json` of a project: its look, its playlists and their videos. The CLI and the host of a build read it with
//! [`read`], before they run code of the project.

use std::collections::BTreeMap;

use aula_diagnostic::{Diagnostic, Location};
use serde::de::Error as _;
use serde::{Deserialize, Deserializer};
use serde_json::value::RawValue;

use crate::NarrationLanguage;

/// The smallest `aula.json`, as the errors show it.
pub const EXAMPLE: &str = r#"{"language": "en", "theme": "theme.ts", "title": "My videos", "playlists": [{"id": "basics", "title": "Basics", "videos": [{"localId": "first-video", "title": "First video", "music": false, "thumbnail": "first-video/thumbnail.ts", "chapters": ["first-video/first-chapter.ts"]}]}]}"#;

/// The fields of an `aula.json`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, expecting = "an object")]
pub struct AulaJson {
    /// The language of the narration.
    pub language: NarrationLanguage,
    /// The path of the theme module, as written.
    pub theme: String,
    /// The title of the project.
    pub title: String,
    /// What the project is about.
    pub description: Option<String>,
    /// The playlists, in order. There is one or more.
    pub playlists: Vec<DeclaredPlaylist>,
    warnings_are_errors: Option<bool>,
    /// The URL of the aula-cloud install that the hosted files come from, with no `/` at its end.
    #[serde(default, deserialize_with = "cloud")]
    pub cloud: Option<String>,
}

/// A playlist of an `aula.json`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(deny_unknown_fields, expecting = "an object")]
pub struct DeclaredPlaylist {
    /// Its id: the ids of the playlists and of the videos are one namespace, because each one is a URL.
    pub id: String,
    /// Its title.
    pub title: String,
    /// What it is about.
    pub description: Option<String>,
    /// The path of its theme module, as written.
    pub theme: Option<String>,
    /// Its videos, in order. There is one or more.
    pub videos: Vec<DeclaredVideo>,
}

/// A video of an `aula.json`.
#[derive(Clone, Debug, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields, expecting = "an object")]
pub struct DeclaredVideo {
    /// Its id for the work on the files, and its URL in a site. It can change: only `link_id` says which video it is.
    pub local_id: String,
    /// The end of its link on aula-cloud, as written.
    pub link_id: Option<String>,
    /// Its title: the card of its intro shows it.
    pub title: String,
    /// The seed that picks the take of each instrument of its music. `None` for `false`: no music.
    #[serde(deserialize_with = "seed")]
    pub music: Option<String>,
    /// The path of its theme module, as written.
    pub theme: Option<String>,
    /// The path of the module of its thumbnail, as written.
    pub thumbnail: String,
    /// The path of the module of its intro, as written: what comes after its title. `None`: the intro is only the title.
    pub intro: Option<String>,
    /// The path of the module of each chapter, in order, as written.
    pub chapters: Vec<String>,
}

impl AulaJson {
    /// Whether each warning is an error: false when the file does not say it.
    #[must_use]
    pub fn warnings_are_errors(&self) -> bool {
        self.warnings_are_errors.unwrap_or_default()
    }

    /// Each playlist with its path in the file (`playlists/0`), in order.
    pub fn playlists(&self) -> impl Iterator<Item = (&DeclaredPlaylist, String)> {
        let one = |(at, playlist)| (playlist, format!("playlists/{at}"));
        self.playlists.iter().enumerate().map(one)
    }

    /// Each video with its playlist and its path in the file (`playlists/0/videos/1`), in order.
    pub fn videos(&self) -> impl Iterator<Item = (&DeclaredPlaylist, &DeclaredVideo, String)> {
        self.playlists().flat_map(|(playlist, path)| {
            playlist.videos_at(path).map(move |(video, path)| (playlist, video, path))
        })
    }

    /// The video `local_id`.
    #[must_use]
    pub fn video(&self, local_id: &str) -> Option<&DeclaredVideo> {
        self.playlists
            .iter()
            .flat_map(|playlist| &playlist.videos)
            .find(|video| video.local_id == local_id)
    }
}

impl DeclaredPlaylist {
    /// Each video with its path in the file (`playlists/0/videos/1`), in order. `path` is that of the playlist.
    pub fn videos_at(&self, path: String) -> impl Iterator<Item = (&DeclaredVideo, String)> {
        let one = move |(at, video)| (video, format!("{path}/videos/{at}"));
        self.videos.iter().enumerate().map(one)
    }
}

/// A problem of a module or of a link id that an `aula.json` names. It stops only a command that uses this part.
#[derive(Clone, Debug, PartialEq)]
pub struct PartProblem {
    /// The path of the part in the file: `playlists/0/videos/1/thumbnail`.
    pub part: String,
    /// The problem, at its place.
    pub problem: Diagnostic,
}

/// The fields of the `aula.json` `shown` from its `text`, which is `None` when the file cannot be read.
///
/// # Errors
///
/// `bad-aula-json` for the first value of a wrong type. Else each value that is wrong, with each `null`, and each `id-duplicate`: an id, or a
/// chapter of a video, that is there two times. Each one has its line, the field and the fix.
pub fn read(shown: &str, text: Option<&str>) -> Result<AulaJson, Vec<Diagnostic>> {
    let text = text.ok_or_else(|| {
        vec![bad(Location::new(shown, 1, 0), "the file cannot be read".to_owned())]
    })?;
    let mut json = serde_json::Deserializer::from_str(text);
    let fields: AulaJson = serde_path_to_error::deserialize(&mut json).map_err(|error| {
        let field = error.path().to_string();
        let message = match (&*field, reason(error.inner())) {
            (".", reason) => reason,
            (field, reason) => format!("{field}: {reason}"),
        };
        vec![at(shown, error.inner(), message)]
    })?;
    json.end().map_err(|error| vec![at(shown, &error, reason(&error))])?;
    let problems = problems(shown, text, &fields);
    if problems.is_empty() { Ok(fields) } else { Err(problems) }
}

/// The place in the `aula.json` `shown` of the value at `path` (`playlists/0/id`), or of the nearest value around it when
/// it is not there. `text` is that of a file that [`read`] took.
#[must_use]
pub fn place(shown: &str, text: &str, path: &str) -> Location {
    let mut value = text.trim_start();
    for part in path.split('/') {
        let next = match part.parse::<usize>() {
            Ok(at) => serde_json::from_str::<Vec<&RawValue>>(value)
                .ok()
                .and_then(|all| all.get(at).copied()),
            Err(_) => serde_json::from_str::<BTreeMap<String, &RawValue>>(value)
                .ok()
                .and_then(|all| all.get(part).copied()),
        };
        let Some(next) = next else { break };
        value = next.get();
    }
    let before = &text[..value.as_ptr() as usize - text.as_ptr() as usize];
    let line = before.rsplit('\n').next().unwrap_or_default();
    let count = |number: usize| u32::try_from(number).unwrap_or(u32::MAX);
    Location::new(shown, count(before.matches('\n').count() + 1), count(line.chars().count() + 1))
}

/// What the types of the fields do not say.
fn problems(shown: &str, text: &str, json: &AulaJson) -> Vec<Diagnostic> {
    let place = |path: &str| place(shown, text, path);
    let mut problems = Vec::new();
    let mut titles = vec![("title".to_owned(), &json.title)];
    let mut lists = vec![("playlists".to_owned(), json.playlists.is_empty())];
    // The first use of each id, by its path in the file.
    let mut ids: BTreeMap<String, String> = BTreeMap::new();
    let mut id = |path: String, id: &str, problems: &mut Vec<Diagnostic>| {
        if !is_id(id) {
            let message = format!(
                "{}: the id {id:?} is not lowercase letters and digits, in words joined by one \"-\"",
                field(&path)
            );
            problems.push(bad(place(&path), message).hint("write an id like \"bank-funding\""));
        } else if let Some(first) = ids.get(id) {
            problems.push(
                duplicate(format!("two parts of the site have the name {id:?}"), place(&path))
                    .hint("give each playlist its own id and each video its own localId: the commands and the URLs of a site use it")
                    .related("the first one", place(first)),
            );
        } else {
            ids.insert(id.to_owned(), path);
        }
    };
    for (playlist, path) in json.playlists() {
        id(format!("{path}/id"), &playlist.id, &mut problems);
        titles.push((format!("{path}/title"), &playlist.title));
        lists.push((format!("{path}/videos"), playlist.videos.is_empty()));
    }
    for (_, video, path) in json.videos() {
        id(format!("{path}/localId"), &video.local_id, &mut problems);
        titles.push((format!("{path}/title"), &video.title));
        let mut chapters: BTreeMap<&str, String> = BTreeMap::new();
        let intro = video.intro.iter().map(|intro| (format!("{path}/intro"), intro));
        let own = video.chapters.iter().enumerate();
        let own = own.map(|(at, chapter)| (format!("{path}/chapters/{at}"), chapter));
        for (path, chapter) in intro.chain(own) {
            if let Some(first) = chapters.get(chapter.trim_start_matches("./")) {
                let message =
                    format!("the video {} has the chapter {chapter:?} two times", video.local_id);
                problems.push(
                    duplicate(message, place(&path))
                        .hint("list each chapter one time")
                        .related("the first one", place(first)),
                );
            } else {
                chapters.insert(chapter.trim_start_matches("./"), path);
            }
        }
    }
    let empty = titles.into_iter().filter(|(_, title)| title.trim().is_empty());
    problems.extend(empty.map(|(path, _)| {
        let message = format!("{}: the title is empty", field(&path));
        bad(place(&path), message).hint("write the title that people read, like \"Basics\"")
    }));
    // Each other field refuses `null` by its type.
    let nulls = serde_json::from_str(text).map(nulls);
    problems.extend(nulls.into_iter().flatten().map(|path| {
        bad(place(&path), format!("{}: {NULL}", field(&path)))
            .hint("write a value, or delete the field")
    }));
    problems.extend(lists.into_iter().filter(|(_, empty)| *empty).map(|(path, _)| {
        bad(place(&path), format!("{}: the list is empty: it needs one or more", field(&path)))
    }));
    problems.sort_by(|a, b| a.location.cmp(&b.location));
    problems
}

/// What is wrong with a `null` in a JSON file that a person writes.
pub(crate) const NULL: &str = "null is not a value";

/// The path of each `null` in the value `all` of a file that a person writes.
pub(crate) fn nulls(all: serde_json::Value) -> Vec<String> {
    let mut found = Vec::new();
    let mut waiting = vec![(String::new(), all)];
    while let Some((path, value)) = waiting.pop() {
        let inside = |part: &str| format!("{path}/{part}").trim_start_matches('/').to_owned();
        match value {
            serde_json::Value::Null => found.push(path),
            serde_json::Value::Array(all) => {
                let all = all.into_iter().enumerate();
                waiting.extend(all.map(|(at, one)| (inside(&at.to_string()), one)));
            }
            serde_json::Value::Object(all) => {
                waiting.extend(all.into_iter().map(|(name, one)| (inside(&name), one)));
            }
            _ => {}
        }
    }
    found
}

/// `path` as the messages name it: `playlists[0].id`.
#[must_use]
pub fn field(path: &str) -> String {
    let parts = path.split('/').map(|part| match part.parse::<usize>() {
        Ok(at) => format!("[{at}]"),
        Err(_) => format!(".{part}"),
    });
    parts.collect::<String>().trim_start_matches('.').to_owned()
}

/// Whether `id` is lowercase letters and digits, in words joined by one `-`.
fn is_id(id: &str) -> bool {
    let word = |word: &str| {
        !word.is_empty() && word.bytes().all(|b| b.is_ascii_lowercase() || b.is_ascii_digit())
    };
    id.split('-').all(word)
}

fn duplicate(message: String, place: Location) -> Diagnostic {
    Diagnostic::error(message).code("id-duplicate").at(place)
}

/// The text of `error`, with no place: the diagnostic has it.
fn reason(error: &serde_json::Error) -> String {
    let text = error.to_string();
    let place = format!(" at line {} column {}", error.line(), error.column());
    text.strip_suffix(&place).unwrap_or(&text).to_owned()
}

/// The diagnostic of `message` at the place of `error`.
fn at(shown: &str, error: &serde_json::Error, message: String) -> Diagnostic {
    let place = |number| u32::try_from(number).unwrap_or(u32::MAX);
    bad(Location::new(shown, place(error.line()).max(1), place(error.column())), message)
}

fn bad(place: Location, message: String) -> Diagnostic {
    let languages = NarrationLanguage::ALL.map(|language| format!("\"{}\"", language.tag()));
    Diagnostic::error(message).code("bad-aula-json").at(place).hint(format!(
        r#"write {EXAMPLE}. "language" is one of {}. The optional fields are "description", "warningsAreErrors": true and "cloud": "https://videos.example.com"; "description" and "theme" of a playlist; "linkId", "theme" and "intro" of a video"#,
        languages.join(", ")
    ))
}

/// The music of a video: `false`, or `{"seed": "…"}`.
fn seed<'de, D: Deserializer<'de>>(field: D) -> Result<Option<String>, D::Error> {
    let given = serde_json::Value::deserialize(field)?;
    let fields = given.as_object().filter(|fields| fields.len() == 1);
    let seed = fields.and_then(|fields| fields.get("seed")?.as_str());
    match (&given, seed) {
        (serde_json::Value::Bool(false), _) => Ok(None),
        (_, Some(seed)) if !seed.trim().is_empty() => Ok(Some(seed.to_owned())),
        _ => Err(D::Error::custom(format!(
            "expected false for no music, or {{\"seed\": \"my-video\"}}, and not {given}"
        ))),
    }
}

/// The URL of an install: `http://` or `https://`, a host, and no query or fragment.
fn cloud<'de, D: Deserializer<'de>>(field: D) -> Result<Option<String>, D::Error> {
    let Some(given) = Option::<String>::deserialize(field)? else { return Ok(None) };
    let rest = given.strip_prefix("https://").or_else(|| given.strip_prefix("http://"));
    let bad = |c: char| c.is_whitespace() || c == '?' || c == '#';
    if rest.is_none_or(|rest| rest.is_empty() || rest.starts_with('/') || rest.contains(bad)) {
        return Err(D::Error::custom(format!(
            "expected the URL of an aula-cloud install, like \"https://videos.example.com\", and not {given:?}"
        )));
    }
    Ok(Some(given.trim_end_matches('/').to_owned()))
}

#[cfg(test)]
mod tests {
    use super::*;

    const GOOD: &str = r#""language": "pt-BR", "theme": "./theme.ts", "title": "All",
"playlists": [{"id": "a", "title": "A", "videos": [{"localId": "one", "title": "One", "music": false, "thumbnail": "./t.ts", "chapters": []}]}]"#;

    fn with(more: &str) -> Result<AulaJson, Vec<Diagnostic>> {
        read("aula.json", Some(&format!("{{{GOOD}{more}}}")))
    }

    #[test]
    fn a_field_that_is_not_there_has_its_default_and_null_is_an_error() {
        let fields = with("").unwrap();
        assert_eq!(fields.language, NarrationLanguage::PtBr);
        assert_eq!((fields.warnings_are_errors(), &fields.cloud), (false, &None));
        let problems = |text: &str| -> Vec<String> {
            let each = |problem: Diagnostic| {
                assert_eq!(problem.code.as_deref(), Some("bad-aula-json"));
                assert_eq!(problem.hint.unwrap(), "write a value, or delete the field");
                let at = problem.location.unwrap();
                format!("{}:{} {}", at.line, at.col, problem.message)
            };
            read("aula.json", Some(text)).unwrap_err().into_iter().map(each).collect()
        };
        let null = ",\n\"description\": null,\n\"warningsAreErrors\": null,\n\"cloud\": null";
        assert_eq!(
            problems(&format!("{{{GOOD}{null}}}")),
            [
                "3:16 description: null is not a value",
                "4:22 warningsAreErrors: null is not a value",
                "5:10 cloud: null is not a value",
            ]
        );
        let of_video = format!("{{{GOOD}}}").replace(
            "\"chapters\"",
            "\n\"linkId\": null, \"theme\": null, \"intro\": null, \"chapters\"",
        );
        assert_eq!(
            problems(&of_video),
            [
                "3:11 playlists[0].videos[0].linkId: null is not a value",
                "3:26 playlists[0].videos[0].theme: null is not a value",
                "3:41 playlists[0].videos[0].intro: null is not a value",
            ]
        );

        let set = r#", "warningsAreErrors": true, "cloud": "https://videos.example.com/""#;
        let set = with(set).unwrap();
        assert!(set.warnings_are_errors());
        assert_eq!(set.cloud.as_deref(), Some("https://videos.example.com"));
    }

    #[test]
    fn the_place_of_a_value_that_is_not_there_is_that_of_the_value_around_it() {
        let text = format!("{{{GOOD}}}");
        let at = |path| {
            let place = place("aula.json", &text, path);
            (place.line, place.col)
        };
        assert_eq!(at("theme"), (1, 32));
        assert_eq!(at("playlists/0/videos/0/localId"), (2, 64));
        assert_eq!(at("playlists/0/videos/0/linkId"), (2, 52));
    }

    #[test]
    fn a_cloud_is_the_url_of_an_install() {
        for given in ["videos.example.com", "https:///"] {
            let error = with(&format!(",\n\"cloud\": \"{given}\"")).unwrap_err().remove(0);
            let expected = format!(
                "cloud: expected the URL of an aula-cloud install, like \"https://videos.example.com\", and not {given:?}"
            );
            assert_eq!((error.message, error.location.unwrap().line), (expected, 3));
        }
    }
}
