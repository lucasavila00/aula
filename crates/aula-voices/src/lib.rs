//! The one table of the narration languages and of the voices of aula (`voices.rs`), the files of the model that reads
//! the text of each language (`text_models`), and the facts on them: which voice speaks which language, the live voice of
//! a language and its files. A voice that is not of aula is of a speech server
//! ([the contract](../../docs/contracts/speech-server.md)), which has the only list of its voices. The program that needs a
//! voice says why it cannot use one.
//!
//! It is a separate crate because the check of a project, the speech, the site and the servers of aula-cloud ask the same
//! questions about a voice, and most of them make no site. It has facts and files by their hash, and no model: a program
//! that only needs the name of a voice does not get the code that speaks.

pub mod text_models;
mod voices;

use crate::voices::{LANGUAGES, VOICES};
use aula_cdn::Pin;
use aula_contract::{Dollars, Gender, NarrationLanguage, PlayerVoice, ServerVoice, ServerVoices};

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

/// The family of the voice `id`: that of aula is `aula`, and each other voice is of a speech server. `None`: `id` has not the
/// form `<family>/<speaker>`.
pub fn family(id: &str) -> Option<&str> {
    let (family, speaker) = id.split_once('/')?;
    (!family.is_empty() && !speaker.is_empty() && !speaker.contains('/')).then_some(family)
}

/// Whether a voice with the locale `locale` speaks `language`: `en-US` and `en-GB` speak `en`.
pub fn speaks(locale: &str, language: NarrationLanguage) -> bool {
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
    match voices.iter().map(|one| &one.voice.id).find(|id| family(id).is_none()) {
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
    match voices.iter().map(|one| &one.voice.id).find(|id| family(id) == Some("aula")) {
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

/// The narration language of a voice with the locale `locale`. `None`: aula does not have it.
pub fn language_of_locale(locale: &str) -> Option<NarrationLanguage> {
    LANGUAGES.iter().map(|row| row.language).find(|&language| speaks(locale, language))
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
}

/// The files of the live voice of `language`.
pub fn voice_files(language: NarrationLanguage) -> &'static [Pin] {
    live_voice(language).files
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_of_a_voice_is_the_release_of_its_weight_file() {
        for voice in voices() {
            let [file] = voice.files else { panic!("{} has one weight file", voice.id) };
            let mut files = aula_cdn::ENGINE_FILES.iter();
            let (_, source) = files.find(|(sha256, _)| *sha256 == file.sha256).unwrap();
            let releases = "https://github.com/lucasavila00/aula-voice/releases/download";
            assert_eq!(*source, format!("{releases}/v{}/aula-voice.avw", voice.version));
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
        assert_eq!(ids, ["aula/george", "aula/dora-pt", "aula/jorge"]);
        for (row, id) in LANGUAGES.iter().zip(ids) {
            assert_eq!(default_voice(row.language), id);
            assert!(speaks(voice(id).unwrap().locale, row.language), "{}", row.language.tag());
            assert_eq!(voice_files(row.language).len(), 1);
        }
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
