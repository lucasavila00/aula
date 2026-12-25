//! The rules on the registry of the narration languages and of the voices (`voices.rs`): which voice speaks
//! which language, the live voice of a language and its files, and the errors of a voice that a run cannot
//! make (`voice-not-live`, `voice-not-on-cloud`). The engine gives the registry through WIT (`catalog` and
//! `voice-files` of the `site` interface); TypeScript has no copy.

use aula_diagnostic::Diagnostic;
use serde::Serialize;
use ts_rs::TS;

use crate::PinnedFile;
pub use crate::voices::NarrationLanguage;
use crate::voices::{LANGUAGES, VOICES};
use aula_cdn::HOSTED_ORIGIN;
pub use aula_cdn::Pin;

/// The samples a second of each voice and of the mix (`aula-voice-tts`).
pub const SAMPLE_RATE: u32 = aula_voice_tts::SAMPLE_RATE;

/// The frames a second of a chapter (`aula-stage`).
pub const FPS: u32 = aula_stage::chapter::FPS as u32;

/// The seconds of one frame of a chapter.
pub fn frame_seconds() -> f64 {
    aula_stage::Clock { rate: f64::from(SAMPLE_RATE), fps: aula_stage::chapter::FPS }
        .frame_seconds(1)
}

/// The most words of one sentence: the limit of the speech server of aula-cloud, whose model takes 200
/// tokens, 9 tokens for the longest word. A live voice has no limit.
pub const SENTENCE_WORDS: usize = 22;

/// The gender of a voice, for the dialog of the voices.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Gender {
    /// A female voice.
    Female,
    /// A male voice.
    Male,
}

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

/// A narration language: its enum value, its tag (BCP 47, as
/// `aula.json` gives it), the ISO 639-2 code of its subtitle track in an MP4, the locales of the
/// voices that speak it (in the order of the dialog of the voices), and the id of its default
/// voice.
#[derive(Clone, Copy, Debug)]
pub struct Language {
    /// The language.
    pub language: NarrationLanguage,
    /// The tag of `aula.json`.
    pub tag: &'static str,
    /// The ISO 639-2 code of the subtitle track: `eng`, `por` or `spa`.
    pub subtitle: &'static str,
    /// The locales of the voices that speak it.
    pub locales: &'static [&'static str],
    /// The id of the default voice of the language.
    pub default_voice: &'static str,
}

/// A voice (`docs/contracts/voices.md`).
#[derive(Clone, Copy, Debug)]
pub struct Voice {
    /// `<family>/<speaker>`. It never changes, and it says nothing of who speaks the voice.
    pub id: &'static str,
    /// The locale of its speech (BCP 47).
    pub locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    pub gender: Gender,
    /// One line for the dialog of the voices.
    pub description: &'static str,
    /// The license of its model.
    pub license: &'static str,
    /// The files with which the engine speaks it, in a browser and in the `aula` program: its weight file. Empty:
    /// the engine does not speak it, and only the speech server of an aula-cloud install makes its speech.
    pub files: &'static [Pin],
    /// Its cache number, a part of the name of each speech of the voice in each store. Add 1 by hand when
    /// the voice speaks better than its stored speech (a new model, or a better reading of words): all
    /// speech of this voice, and only of this voice, is then made again. The number of the default voice
    /// of a language is also the number of the predicted times of that language: add 1 when its duration
    /// model changes. Nothing else makes stored speech again.
    pub cache: u32,
}

impl NarrationLanguage {
    /// The row of the language.
    pub fn info(self) -> &'static Language {
        &LANGUAGES[self as usize]
    }

    /// The tag of the language, as `aula.json` gives it: `en`, `pt-BR` or `es`.
    pub fn tag(self) -> &'static str {
        self.info().tag
    }
}

/// The narration languages, in the order of [`NarrationLanguage`].
pub fn languages() -> &'static [Language] {
    &LANGUAGES
}

/// The voices, in the order of the dialog of the voices: the live voices, then the voices of the speech server.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// The voices that an install of aula-cloud whose language has the tag `tag` makes: each voice that speaks it. None for an
/// unknown tag.
pub fn cloud_voices(tag: &str) -> impl Iterator<Item = &'static Voice> {
    let language = languages().iter().find(|row| row.tag == tag);
    voices().iter().filter(move |voice| language.is_some_and(|row| voice.speaks(row.language)))
}

/// `voice-not-on-cloud`: the first voice of `prebuilt_voices` of the video `video` that an install of
/// `tag` does not make.
pub fn not_on_cloud(video: &str, prebuilt_voices: &[String], tag: &str) -> Option<Diagnostic> {
    let id = prebuilt_voices.iter().find(|id| cloud_voices(tag).all(|voice| voice.id != **id))?;
    let message = format!(
        "the video {video} has the prebuilt voice {id}, but aula-cloud does not make this voice"
    );
    Some(Diagnostic::error(message).code("voice-not-on-cloud").hint(format!(
        "name only these voices in theme.narration.narrator and prebuiltVoices: {}",
        ids(cloud_voices(tag))
    )))
}

/// The voice `id`, or `voice-unknown`.
pub fn known_voice(id: &str) -> Result<&'static Voice, Diagnostic> {
    voice(id).ok_or_else(|| unknown(id))
}

/// The default voice of `language`, from its row in the registry: its live voice.
pub fn default_voice(language: NarrationLanguage) -> &'static str {
    language.info().default_voice
}

/// The voice `id`, if aula has it.
pub fn voice(id: &str) -> Option<&'static Voice> {
    VOICES.iter().find(|voice| voice.id == id)
}

impl Voice {
    /// True when the engine speaks it on this computer.
    pub fn live(&self) -> bool {
        !self.files.is_empty()
    }

    /// True when the voice speaks `language`: the language whose locales have its locale.
    pub fn speaks(&self, language: NarrationLanguage) -> bool {
        language.info().locales.contains(&self.locale)
    }

    /// The files of the voice.
    pub fn pinned_files(&self) -> Vec<PinnedFile> {
        self.files.iter().map(pinned_file).collect()
    }
}

/// The ids of `voices`, joined with `, `.
fn ids<'a>(voices: impl Iterator<Item = &'a Voice>) -> String {
    voices.map(|voice| voice.id).collect::<Vec<_>>().join(", ")
}

/// `voice-unknown`: `id` is not a voice.
fn unknown(id: &str) -> Diagnostic {
    Diagnostic::error(format!("\"{id}\" is not a voice of aula"))
        .code("voice-unknown")
        .hint(format!("give one of the voices: {}", ids(VOICES.iter())))
}

/// The files of the live voice of `language`.
pub fn voice_files(language: NarrationLanguage) -> Vec<PinnedFile> {
    voice(default_voice(language)).map(Voice::pinned_files).unwrap_or_default()
}

/// `voice-not-live`: the first of `voices` that the engine does not speak, for a run that makes the speech of a
/// video in `language` on this computer (`aula export`, `aula build --prebuilt`). The check of the video reports
/// an id that is not a voice, and a voice of another language.
pub fn not_live(voices: &[String], language: NarrationLanguage) -> Option<Diagnostic> {
    let voice = voices.iter().filter_map(|id| voice(id)).find(|voice| !voice.live())?;
    let message = format!(
        "this computer cannot speak {}: only an aula-cloud install makes its speech",
        voice.id
    );
    Some(Diagnostic::error(message).code("voice-not-live").hint(format!(
        "push the video to aula-cloud, or name only {} in theme.narration.narrator and prebuiltVoices",
        default_voice(language)
    )))
}

#[cfg(test)]
mod tests {
    use std::collections::BTreeSet;

    use super::*;
    use crate::stems;
    use crate::text_models;

    #[test]
    fn a_language_a_voice_a_text_model_or_a_track_names_each_file_of_the_role_engine() {
        let mut named = BTreeSet::new();
        for voice in voices() {
            named.extend(voice.pinned_files().into_iter().map(|file| file.sha256));
        }
        for (_, files) in text_models::text_models() {
            named.extend(files.into_iter().map(|file| file.sha256));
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
    fn the_languages_are_in_the_order_of_the_enum() {
        for (index, language) in LANGUAGES.iter().enumerate() {
            assert_eq!(language.language as usize, index);
        }
        let tags: Vec<_> = languages().iter().map(|language| language.tag).collect();
        assert_eq!(tags, ["en", "pt-BR", "es"]);
    }

    #[test]
    fn each_voice_has_one_id_and_a_language_has_one_live_voice() {
        let mut seen = std::collections::HashSet::new();
        for voice in voices() {
            assert!(seen.insert(voice.id), "{} twice", voice.id);
        }
        let live: Vec<_> = voices().iter().filter(|voice| voice.live()).map(|v| v.id).collect();
        assert_eq!(live, ["aula/george", "aula/dora-pt", "aula/dora-es"]);
        for (row, id) in languages().iter().zip(live) {
            assert_eq!(default_voice(row.language), id);
            assert!(voice(id).unwrap().speaks(row.language), "{id} must speak {}", row.tag);
            assert_eq!(voice_files(row.language).len(), 1);
        }
    }

    #[test]
    fn a_voice_that_this_computer_does_not_speak_is_an_error() {
        let of = |ids: &[&str]| {
            let ids: Vec<String> = ids.iter().map(ToString::to_string).collect();
            not_live(&ids, NarrationLanguage::En)
        };
        assert_eq!(of(&["aula/george"]), None);
        let error = of(&["aula/george", "phonon/hugh"]).unwrap();
        assert_eq!(error.code.as_deref(), Some("voice-not-live"));
        assert_eq!(
            error.message,
            "this computer cannot speak phonon/hugh: only an aula-cloud install makes its speech"
        );
        assert_eq!(
            error.hint.unwrap(),
            "push the video to aula-cloud, or name only aula/george in theme.narration.narrator and prebuiltVoices"
        );
    }

    #[test]
    fn a_prebuilt_voice_that_an_install_does_not_make_is_an_error() {
        let of = |tag: &str| ids(cloud_voices(tag));
        assert!(of("en").starts_with("aula/george, phonon/zoey, "));
        assert_eq!((of("pt-BR"), of("es")), ("aula/dora-pt".into(), "aula/dora-es".into()));
        let default = |tag| if tag == "en" { "aula/george" } else { "aula/dora-pt" };
        let second = |id: &str, tag| not_on_cloud("one", &[default(tag).into(), id.into()], tag);
        assert_eq!(second("phonon/zoey", "en"), None);
        for (id, tag) in [("phonon/zoey", "pt-BR"), ("nope", "en")] {
            let error = second(id, tag).unwrap();
            assert_eq!(error.code.as_deref(), Some("voice-not-on-cloud"));
            assert_eq!(
                error.message,
                format!(
                    "the video one has the prebuilt voice {id}, but aula-cloud does not make this voice"
                )
            );
            assert!(error.hint.unwrap().ends_with(&format!(" prebuiltVoices: {}", of(tag))));
        }
    }
}
