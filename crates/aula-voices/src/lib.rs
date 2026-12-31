//! # What it is
//!
//! The voices of aula, one for each language of a narration. A voice has an id, a name, a version and its weight file. The crate
//! also has the file of the model that reads the text of each language. A voice that is not of aula is of a speech server
//! ([the contract](../../docs/contracts/speech-server.md)), and only that server has the list of its voices. This crate reads
//! such a list.
//!
//! It is one crate because the `aula` program, the site and the two servers of aula-cloud name the same voices, and the server
//! that shows the pages must not get the code that speaks.
//!
//! # What it refuses
//!
//! - **Why a command cannot use a voice.** It looks right here, because it is a rule on voices. But its text names an option of
//!   a command or a field of a theme, and only the commands of `aula-runtime` give it.
//! - **A model.** It names a file by its hash. A program that only needs the name of a voice does not get the code that reads
//!   the file.
//!
//! # What it exports
//!
//! | Concept | Why it is here |
//! | --- | --- |
//! | `live_voice` | The one voice of aula for a language. Its id and its version are in the name of each stored speech, and a page loads its weight file. All must take the same voice, or a stored speech is not found |
//! | `voice` | The voice of aula with an id, which comes from a person or from a request. A server speaks it with no payment. `None`: it is not of aula |
//! | `family` | The maker in an id: `acme` of `acme/zoey`. The commands and the readers of a list of voices use the same form of an id |
//! | `server_voices`, `voices_of_others` | The voices in the answer of a speech server. The server can be the program of another person, so the answer is checked, in one way for the program and for the servers |
//! | `own_voices` | The voices of aula in the form of that answer: aula-cloud is a speech server too, and its list starts with them |
//! | `speaks`, `speaking`, `language_of_locale` | A voice has a locale, such as `en-GB`, and a video has a language, such as `en`. The rule between the two is in one place |
//! | `text_model` of `text_models` | The file of the model that reads the text of a language. It changes together with the voices |
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Say why a voice cannot speak | `aula-runtime` |
//! | Speak a sentence, and read its text | `aula-narration` |
//! | Give the URL of a file, and its license | `aula-cdn` |
//! | Get a file | `aula-runtime` and `aula-cloud-git-build` |

pub mod text_models;
mod voices;

use crate::voices::{DORA, GEORGE, JORGE, VOICES};
use aula_cdn::Pin;
use aula_contract::{Dollars, Gender, NarrationLanguage, PlayerVoice, ServerVoice, ServerVoices};

/// A voice of aula (`docs/contracts/voices.md`): the engine speaks it.
#[derive(Clone, Copy, Debug)]
pub struct Voice {
    /// `aula/<speaker>`. It never changes.
    pub id: &'static str,
    /// The locale of its speech (BCP 47).
    locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    gender: Gender,
    /// One line for the dialog of the voices.
    description: &'static str,
    /// The weight file with which the engine speaks it, in a browser and in the `aula` program.
    pub weights: Pin,
    /// Its version: the release of aula-voice that its weight file comes from, with no `v`. It is a part of the name of each
    /// speech of the voice in each store, so a new release makes all speech of this voice, and only of this voice, again.
    /// Nothing else does. The version of the default voice of a language is also that of the predicted times of that
    /// language.
    pub version: &'static str,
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
    VOICES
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
    NarrationLanguage::ALL.into_iter().find(|&language| speaks(locale, language))
}

/// The live voice of `language`.
pub fn live_voice(language: NarrationLanguage) -> &'static Voice {
    match language {
        NarrationLanguage::En => &GEORGE,
        NarrationLanguage::PtBr => &DORA,
        NarrationLanguage::Es => &JORGE,
    }
}

/// The voice `id`, when it is one of aula.
pub fn voice(id: &str) -> Option<&'static Voice> {
    VOICES.iter().find(|voice| voice.id == id)
}

impl Voice {
    /// The narration language that it speaks.
    pub fn language(&self) -> NarrationLanguage {
        language_of_locale(self.locale).expect("each voice of aula speaks a narration language")
    }

    /// What the player knows of the voice.
    fn for_player(&self) -> PlayerVoice {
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_version_of_a_voice_is_the_release_of_its_weight_file() {
        for voice in &VOICES {
            let mut files = aula_cdn::ENGINE_FILES.iter();
            let (_, source) = files.find(|(sha256, _)| *sha256 == voice.weights.sha256).unwrap();
            let releases = "https://github.com/lucasavila00/aula-voice/releases/download";
            assert_eq!(*source, format!("{releases}/v{}/aula-voice.avw", voice.version));
        }
    }

    #[test]
    fn each_language_has_its_live_voice() {
        let live = NarrationLanguage::ALL.map(|language| {
            let live = live_voice(language);
            assert_eq!(live.language(), language);
            assert_eq!(voice(live.id).unwrap().version, live.version);
            live.id
        });
        assert_eq!(live, ["aula/george", "aula/dora-pt", "aula/jorge"]);
        assert_eq!(VOICES.map(|voice| voice.id), live);
        assert!(voice("acme/zoey").is_none());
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
