//! The rules on the registry of the narration languages and of the voices (`voices.rs`): which voice speaks
//! which language, the live voice of a language and its files, the errors of the voices of a video, and those of a
//! voice that a run cannot make (`voice-not-live`, `voice-not-on-server`). A voice that is not of aula is of a speech server
//! (docs/contracts/speech-server.md), which has the only list of its voices.

use std::collections::HashSet;

use aula_diagnostic::{Diagnostic, Location};

use crate::voices::{LANGUAGES, VOICES};
use aula_cdn::HOSTED_ORIGIN;
pub use aula_cdn::Pin;
pub use aula_contract::NarrationLanguage;
use aula_contract::{Dollars, Gender, PinnedFile, PlayerVoice, ServerVoice, ServerVoices};

/// The most words of one sentence, for each voice (ADR 22). The model of a speech server can have a limit, for example 200
/// tokens, with 9 tokens for the longest word. A voice of aula has none.
pub const SENTENCE_WORDS: usize = 22;

/// The pinned file `pin` as a [`PinnedFile`]: its host is the origin of aula's host, the CDN
/// folder and the prefix.
pub fn pinned_file(pin: &Pin) -> PinnedFile {
    PinnedFile {
        host: format!("{HOSTED_ORIGIN}/{}{}", crate::SITE_CDN, pin.prefix),
        name: pin.name.to_string(),
        bytes: pin.bytes,
        sha256: pin.sha256.to_string(),
    }
}

/// A narration language: its enum value, the ISO 639-2 code of its subtitle track in an MP4, and the id
/// of its default voice.
#[derive(Clone, Copy, Debug)]
pub struct Language {
    /// The language.
    pub language: NarrationLanguage,
    /// The ISO 639-2 code of the subtitle track: `eng`, `por` or `spa`.
    pub subtitle: &'static str,
    /// The id of the default voice of the language.
    pub default_voice: &'static str,
}

/// A voice of aula (`docs/contracts/voices.md`): the engine speaks it.
#[derive(Clone, Copy, Debug)]
pub struct Voice {
    /// `aula/<speaker>`. It never changes.
    pub id: &'static str,
    /// The locale of its speech (BCP 47).
    pub locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    pub gender: Gender,
    /// One line for the dialog of the voices.
    pub description: &'static str,
    /// The files with which the engine speaks it, in a browser and in the `aula` program: its weight file.
    pub files: &'static [Pin],
    /// Its version: the release of aula-voice that its weight file comes from, with no `v`. It is a part of the name of each
    /// speech of the voice in each store, so a new release makes all speech of this voice, and only of this voice, again.
    /// Nothing else does. The version of the default voice of a language is also that of the predicted times of that
    /// language.
    pub version: &'static str,
}

/// The row of `language`.
pub fn info(language: NarrationLanguage) -> &'static Language {
    &LANGUAGES[language as usize]
}

/// The voices of aula.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// Whether `id` is of the family of aula. Each other voice is of a speech server.
fn of_aula(id: &str) -> bool {
    id.starts_with("aula/")
}

/// Whether `id` has the form `<family>/<speaker>`.
fn is_voice_id(id: &str) -> bool {
    id.split_once('/').is_some_and(|(family, speaker)| {
        !family.is_empty() && !speaker.is_empty() && !speaker.contains('/')
    })
}

/// Whether a voice with the locale `locale` speaks `language`: `en-US` and `en-GB` speak `en`.
fn speaks(locale: &str, language: NarrationLanguage) -> bool {
    let main = |tag: &str| tag.split('-').next().unwrap_or_default().to_lowercase();
    main(locale) == main(language.tag())
}

/// The voices of `json`, the answer of a speech server to `GET /voices`. That of aula-cloud has the voices of aula too.
///
/// # Errors
///
/// It is not the JSON of the contract, or an id has another form.
pub fn server_voices(json: &[u8]) -> Result<Vec<ServerVoice>, String> {
    let ServerVoices { voices } = serde_json::from_slice(json).map_err(|why| why.to_string())?;
    match voices.iter().map(|one| &one.voice.id).find(|id| !is_voice_id(id)) {
        Some(id) => Err(format!("\"{id}\" is not an id of the form <family>/<speaker>")),
        None => Ok(voices),
    }
}

/// The voices of `json`, the answer of a server of `speechServers` to `GET /voices`: it has no voice of aula.
///
/// # Errors
///
/// As [`server_voices`], or an id is of aula.
pub fn voices_of_others(json: &[u8]) -> Result<Vec<ServerVoice>, String> {
    let voices = server_voices(json)?;
    match voices.iter().map(|one| &one.voice.id).find(|id| of_aula(id)) {
        Some(id) => {
            Err(format!("\"{id}\" has the family aula, which is only for the voices of aula"))
        }
        None => Ok(voices),
    }
}

/// The voices of aula, as a speech server lists them.
pub fn own_voices() -> impl Iterator<Item = ServerVoice> {
    voices()
        .iter()
        .map(|voice| ServerVoice { voice: voice.for_player(), dollars_per_minute: Dollars::ZERO })
}

/// The voices of `voices` that speak `language`.
pub fn speaking(
    language: NarrationLanguage,
    voices: impl IntoIterator<Item = ServerVoice>,
) -> Vec<ServerVoice> {
    voices.into_iter().filter(|one| speaks(&one.voice.locale, language)).collect()
}

/// The voices of a run in `language`: that of aula, which the run speaks itself, and those of `server`, the voices of its
/// speech server. A voice of aula in `server` is not used.
pub fn voices_of_run(language: NarrationLanguage, server: Vec<ServerVoice>) -> Vec<ServerVoice> {
    let others = server.into_iter().filter(|one| !of_aula(&one.voice.id));
    speaking(language, own_voices().chain(others))
}

/// The narration language of a voice with the locale `locale`. `None`: aula does not have it.
pub fn language_of_locale(locale: &str) -> Option<NarrationLanguage> {
    LANGUAGES.iter().map(|row| row.language).find(|&language| speaks(locale, language))
}

/// `voice-not-on-server`: the first of `ids`, the voices of the video `video`, that is not one of `voices`, those that a run
/// with a speech server can speak ([`voices_of_run`]).
pub fn not_on_server(video: &str, ids: &[String], voices: &[ServerVoice]) -> Option<Diagnostic> {
    let id = ids.iter().find(|id| voices.iter().all(|one| one.voice.id != **id))?;
    Some(no_such_voice(
        format!("the video {video} has the voice {id}, but the speech server does not have it"),
        voices,
    ))
}

/// The error `message` of a voice that is not one of `voices`.
pub fn no_such_voice(message: String, voices: &[ServerVoice]) -> Diagnostic {
    let ids: Vec<_> = voices.iter().map(|one| &*one.voice.id).collect();
    let hint = format!("give one of these voices: {}", ids.join(", "));
    Diagnostic::error(message).code("voice-not-on-server").hint(hint)
}

/// Whether one of `ids` is not a voice of aula: only the speech server has its version and its name.
pub fn needs_speech_server<'a>(ids: impl IntoIterator<Item = &'a String>) -> bool {
    ids.into_iter().any(|id| !of_aula(id))
}

/// The default voice of `language`, from its row in the registry: its live voice.
pub fn default_voice(language: NarrationLanguage) -> &'static str {
    info(language).default_voice
}

/// The language whose live voice has the id `id`, or `None` when `id` is no voice of aula.
pub fn language_of(id: &str) -> Option<NarrationLanguage> {
    LANGUAGES.iter().find(|row| row.default_voice == id).map(|row| row.language)
}

/// The live voice of `language`.
pub fn live_voice(language: NarrationLanguage) -> &'static Voice {
    voice(default_voice(language)).expect("the registry has the default voice of each language")
}

/// The voice `id`, when it is one of aula.
pub fn voice(id: &str) -> Option<&'static Voice> {
    VOICES.iter().find(|voice| voice.id == id)
}

impl Voice {
    /// What the player knows of the voice.
    pub fn for_player(&self) -> PlayerVoice {
        PlayerVoice {
            id: self.id.to_owned(),
            name: self.name.to_owned(),
            locale: self.locale.to_owned(),
            gender: self.gender,
            description: self.description.to_owned(),
            version: self.version.to_owned(),
            provider: Some("aula".to_owned()),
        }
    }

    /// The files of the voice.
    pub fn pinned_files(&self) -> Vec<PinnedFile> {
        self.files.iter().map(pinned_file).collect()
    }
}

/// `voice-unknown`: `id` is not a voice.
fn unknown(id: &str) -> Diagnostic {
    let ids: Vec<_> = VOICES.iter().map(|voice| voice.id).collect();
    Diagnostic::error(format!("\"{id}\" is not a voice of aula")).code("voice-unknown").hint(format!(
        "give one of the voices {}, or the id <family>/<speaker> of a voice of your aula-cloud install",
        ids.join(", ")
    ))
}

/// Why the voice `id` cannot speak a video in `language`: aula does not have it (`voice-unknown`), or it speaks another
/// language (`voice-language`). A voice that is not of aula gives no error: only a speech server knows its voices.
pub fn voice_problem(id: &str, language: NarrationLanguage) -> Option<Diagnostic> {
    if !of_aula(id) && is_voice_id(id) {
        return None;
    }
    let Some(voice) = voice(id) else { return Some(unknown(id)) };
    let tag = language.tag();
    (!speaks(voice.locale, language)).then(|| {
        Diagnostic::error(format!("\"{id}\" cannot speak a {tag} video"))
            .code("voice-language")
            .hint(format!("give a voice of {tag}, for example {}", default_voice(language)))
    })
}

/// The errors of the voices of a video in `language`, at `place`, that of the video in `aula.json`: `narrator` is not one of
/// `prebuilt_voices` (`narrator-not-prebuilt`), and the error of each voice ([`voice_problem`]).
pub fn voice_problems(
    narrator: &str,
    prebuilt_voices: Option<&[String]>,
    language: NarrationLanguage,
    place: &Location,
) -> Vec<Diagnostic> {
    let prebuilt = prebuilt_voices.unwrap_or_default();
    let mut problems = Vec::new();
    if prebuilt_voices.is_some() && prebuilt.iter().all(|id| id != narrator) {
        let message = format!("theme.narration.prebuiltVoices must include \"{narrator}\"");
        let problem = Diagnostic::error(message).code("narrator-not-prebuilt");
        problems.push(problem.hint("include the initial narrator or omit prebuiltVoices"));
    }
    let mut seen = HashSet::new();
    let all = std::iter::once(narrator).chain(prebuilt.iter().map(String::as_str));
    for id in all.filter(|id| seen.insert(*id)) {
        let Some(mut problem) = voice_problem(id, language) else { continue };
        let field = if id == narrator { "narrator" } else { "prebuiltVoices" };
        problem.message = format!("theme.narration.{field}: {}", problem.message);
        problems.push(problem);
    }
    problems.into_iter().map(|problem| problem.at(place.clone())).collect()
}

/// The files of the live voice of `language`.
pub fn voice_files(language: NarrationLanguage) -> Vec<PinnedFile> {
    live_voice(language).pinned_files()
}

/// `voice-not-live`: the first of `voices` that is not of aula, for a run with no speech server that makes the speech of a
/// video on this computer (`aula export`, `aula build --prebuilt`). The check of the video reports an id that is not a voice,
/// and a voice of another language. `more` is what else the person can do.
pub fn not_live(voices: &[String], more: &str) -> Option<Diagnostic> {
    let voice = voices.iter().find(|id| is_voice_id(id) && !of_aula(id))?;
    let message = format!("this computer cannot speak {voice}: it is a voice of aula-cloud");
    Some(Diagnostic::error(message).code("voice-not-live").hint(format!(
        "make a narration URL with the MCP tool make_narration_url of aula-cloud and add --speech-server <url>{more}"
    )))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::stems;
    use crate::text_models::text_model;

    #[test]
    fn a_language_a_voice_a_text_model_or_a_track_names_each_file_of_the_role_engine() {
        let mut named = BTreeSet::new();
        for voice in voices() {
            named.extend(voice.pinned_files().into_iter().map(|file| file.sha256));
        }
        for language in LANGUAGES {
            named.extend(text_model(language.language).into_iter().map(|file| file.sha256));
        }
        for track in stems::tracks() {
            for instrument in track.instruments {
                named.extend(instrument.takes.iter().map(|take| take.sha256.to_owned()));
            }
        }
        let unnamed: Vec<&str> = aula_cdn::HOSTED
            .iter()
            .map(|pin| pin.sha256)
            .filter(|sha256| !named.contains(*sha256))
            .collect();
        assert!(
            unnamed.is_empty(),
            "hosted.tsv has files of the role engine that no registry names: {unnamed:?}"
        );
    }

    #[test]
    fn the_version_of_a_voice_is_the_release_of_its_weight_file() {
        for voice in voices() {
            let [file] = voice.files else { panic!("{} has one weight file", voice.id) };
            let hosted = include_str!("../../aula-cdn/hosted.tsv").lines();
            let row = hosted.map(|row| row.split('\t').collect::<Vec<_>>());
            let source = row.filter(|row| row[1] == file.sha256).map(|row| row[5]).next().unwrap();
            let releases = "https://github.com/lucasavila00/aula-voice/releases/download";
            assert_eq!(source, format!("{releases}/v{}/aula-voice.avw", voice.version));
        }
    }

    #[test]
    fn the_languages_are_in_the_order_of_the_enum() {
        for (index, language) in LANGUAGES.iter().enumerate() {
            assert_eq!(language.language as usize, index);
        }
        let tags: Vec<_> = LANGUAGES.iter().map(|row| row.language.tag()).collect();
        assert_eq!(tags, ["en", "pt-BR", "es"]);
    }

    #[test]
    fn each_voice_has_one_id_and_a_language_has_one_live_voice() {
        let mut seen = std::collections::HashSet::new();
        for voice in voices() {
            assert!(seen.insert(voice.id), "{} twice", voice.id);
        }
        let ids: Vec<_> = voices().iter().map(|voice| voice.id).collect();
        assert_eq!(ids, ["aula/george", "aula/dora-pt", "aula/dora-es"]);
        for (row, id) in LANGUAGES.iter().zip(ids) {
            assert_eq!(default_voice(row.language), id);
            assert!(speaks(voice(id).unwrap().locale, row.language), "{}", row.language.tag());
            assert_eq!(voice_files(row.language).len(), 1);
        }
    }

    #[test]
    fn a_voice_of_a_video_is_a_voice_of_its_language_and_the_narrator_is_prebuilt() {
        use NarrationLanguage::{En, PtBr};
        let place = Location { file: "index.ts".into(), line: 2, col: 3 };
        let of = |narrator: &str, prebuilt: Option<&[&str]>, language| {
            let prebuilt: Option<Vec<String>> =
                prebuilt.map(|ids| ids.iter().map(ToString::to_string).collect());
            let found = voice_problems(narrator, prebuilt.as_deref(), language, &place);
            assert!(found.iter().all(|one| one.location.as_ref() == Some(&place)));
            found.into_iter().map(|one| (one.code.unwrap(), one.message)).collect::<Vec<_>>()
        };
        let error = |code: &str, message: &str| (code.to_owned(), message.to_owned());
        let zoey = "acme/zoey";
        assert_eq!(of("aula/george", None, En), []);
        assert_eq!(of(zoey, Some(&[zoey, "aula/george"]), En), []);
        assert_eq!(
            of(zoey, Some(&["aula/george"]), En),
            [error(
                "narrator-not-prebuilt",
                "theme.narration.prebuiltVoices must include \"acme/zoey\""
            )]
        );
        assert_eq!(
            of(zoey, Some(&[zoey, "zoey", "aula/zoey", "aula/dora-pt", "zoey"]), En),
            [
                error(
                    "voice-unknown",
                    "theme.narration.prebuiltVoices: \"zoey\" is not a voice of aula"
                ),
                error(
                    "voice-unknown",
                    "theme.narration.prebuiltVoices: \"aula/zoey\" is not a voice of aula"
                ),
                error(
                    "voice-language",
                    "theme.narration.prebuiltVoices: \"aula/dora-pt\" cannot speak a en video"
                ),
            ]
        );
        assert_eq!(
            of("aula/george", None, PtBr),
            [error(
                "voice-language",
                "theme.narration.narrator: \"aula/george\" cannot speak a pt-BR video"
            )]
        );
    }

    /// The answer of a speech server with the voices `ids`, each with its locale.
    fn answer(ids: &[(&str, &str)]) -> Vec<u8> {
        let voices = ids.iter().map(|(id, locale)| {
            serde_json::json!({ "id": id, "name": "A name", "gender": "female", "locale": locale,
                "description": "A line.", "version": "2", "dollarsPerMinute": 0.072, "more": 1 })
        });
        serde_json::to_vec(&serde_json::json!({ "voices": voices.collect::<Vec<_>>() })).unwrap()
    }

    #[test]
    fn a_prebuilt_voice_that_an_install_does_not_make_is_an_error() {
        use NarrationLanguage::{En, PtBr};
        // aula-cloud lists the voices of aula too: a run has its own one.
        let server =
            answer(&[("aula/george", "en-GB"), ("acme/zoey", "en-AU"), ("acme/lia", "pt-PT")]);
        let server = server_voices(&server).unwrap();
        let of = |language| voices_of_run(language, server.clone());
        let ids = |language| of(language).into_iter().map(|one| one.voice.id).collect::<Vec<_>>();
        assert_eq!(ids(En), ["aula/george", "acme/zoey"]);
        assert_eq!(ids(PtBr), ["aula/dora-pt", "acme/lia"]);
        let of_video = |id: &str| not_on_server("one", &["aula/george".into(), id.into()], &of(En));
        assert_eq!(of_video("acme/zoey"), None);
        for id in ["acme/lia", "acme/nobody"] {
            let error = of_video(id).unwrap();
            assert_eq!(error.code.as_deref(), Some("voice-not-on-server"));
            assert_eq!(
                error.message,
                format!("the video one has the voice {id}, but the speech server does not have it")
            );
            assert!(error.hint.unwrap().ends_with(" voices: aula/george, acme/zoey"));
        }
    }

    #[test]
    fn a_speech_server_of_an_install_gives_no_voice_of_aula() {
        let error = voices_of_others(&answer(&[("aula/george", "en-US")])).unwrap_err();
        assert!(error.starts_with("\"aula/george\" has the family aula"), "{error}");
        for id in ["zoey", "acme/", "/zoey", "acme/a/b"] {
            let error = server_voices(&answer(&[(id, "en-US")])).unwrap_err();
            assert!(error.starts_with(&format!("\"{id}\" is not an id")), "{error}");
        }
        assert!(server_voices(b"{}").unwrap_err().starts_with("missing field `voices`"));
    }
}
