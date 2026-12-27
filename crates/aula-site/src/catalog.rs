//! The rules on the registry of the narration languages and of the voices (`voices.rs`): which voice speaks
//! which language, the live voice of a language and its files, the errors of the voices of a video, and those of a
//! voice that a run cannot make (`voice-not-live`, `voice-not-on-cloud`). The engine gives the registry through WIT (`catalog` of
//! the `site` interface); TypeScript has no copy.

use std::collections::HashSet;

use aula_diagnostic::{Diagnostic, Location};

use crate::voices::{LANGUAGES, VOICES};
use aula_cdn::HOSTED_ORIGIN;
pub use aula_cdn::Pin;
pub use aula_contract::NarrationLanguage;
use aula_contract::{Gender, PinnedFile, PlayerVoice};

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

/// A narration language: its enum value, the ISO 639-2 code of its subtitle track in an MP4, the locales of the
/// voices that speak it (in the order of the dialog of the voices), and the id of its default
/// voice.
#[derive(Clone, Copy, Debug)]
pub struct Language {
    /// The language.
    pub language: NarrationLanguage,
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

/// The row of `language`.
pub fn info(language: NarrationLanguage) -> &'static Language {
    &LANGUAGES[language as usize]
}

/// The narration languages, in the order of [`NarrationLanguage`].
pub fn languages() -> &'static [Language] {
    &LANGUAGES
}

/// The voices, in the order of the dialog of the voices: the live voices, then the voices of the speech server.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// The voices that an install of `language` makes.
pub fn cloud_voices(language: NarrationLanguage) -> impl Iterator<Item = &'static Voice> {
    voices().iter().filter(move |voice| voice.speaks(language))
}

/// `voice-not-on-cloud`: the first voice of `prebuilt_voices` of the video `video` that an install of
/// `language` does not make.
pub fn not_on_cloud(
    video: &str,
    prebuilt_voices: &[String],
    language: NarrationLanguage,
) -> Option<Diagnostic> {
    let id =
        prebuilt_voices.iter().find(|id| cloud_voices(language).all(|voice| voice.id != **id))?;
    let message = format!(
        "the video {video} has the prebuilt voice {id}, but aula-cloud does not make this voice"
    );
    Some(Diagnostic::error(message).code("voice-not-on-cloud").hint(format!(
        "name only these voices in theme.narration.narrator and prebuiltVoices: {}",
        ids(cloud_voices(language))
    )))
}

/// The voice `id`, or `voice-unknown`.
pub fn known_voice(id: &str) -> Result<&'static Voice, Diagnostic> {
    voice(id).ok_or_else(|| unknown(id))
}

/// The default voice of `language`, from its row in the registry: its live voice.
pub fn default_voice(language: NarrationLanguage) -> &'static str {
    info(language).default_voice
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
        info(language).locales.contains(&self.locale)
    }

    /// What the player knows of the voice.
    pub fn for_player(&self) -> PlayerVoice {
        let Voice { id, name, locale, gender, description, .. } = *self;
        let (id, name) = (id.to_owned(), name.to_owned());
        let (locale, description) = (locale.to_owned(), description.to_owned());
        PlayerVoice { id, name, locale, gender, description }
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

/// The errors of the voices of a video in `language`, at its `AulaVideo` call `place`: `narrator` is not one of
/// `prebuilt_voices` (`narrator-not-prebuilt`), and each voice that is not a voice of aula (`voice-unknown`) or
/// that speaks another language (`voice-language`).
pub fn voice_problems(
    narrator: &str,
    prebuilt_voices: Option<&[String]>,
    language: NarrationLanguage,
    place: &Location,
) -> Vec<Diagnostic> {
    let prebuilt = prebuilt_voices.unwrap_or_default();
    let mut problems = Vec::new();
    if prebuilt_voices.is_some() && prebuilt.iter().all(|id| id != narrator) {
        let message =
            format!("AulaVideo: theme.narration.prebuiltVoices must include \"{narrator}\"");
        let problem = Diagnostic::error(message).code("narrator-not-prebuilt");
        problems.push(problem.hint("include the initial narrator or omit prebuiltVoices"));
    }
    let mut seen = HashSet::new();
    let all = std::iter::once(narrator).chain(prebuilt.iter().map(String::as_str));
    for id in all.filter(|id| seen.insert(*id)) {
        let mut problem = match voice(id) {
            None => unknown(id),
            Some(voice) if !voice.speaks(language) => {
                let tag = language.tag();
                Diagnostic::error(format!("\"{id}\" cannot speak a {tag} video"))
                    .code("voice-language")
                    .hint(format!("give a voice of {tag}: {}", ids(cloud_voices(language))))
            }
            Some(_) => continue,
        };
        let field = if id == narrator { "narrator" } else { "prebuiltVoices" };
        problem.message = format!("AulaVideo: theme.narration.{field}: {}", problem.message);
        problems.push(problem);
    }
    problems.into_iter().map(|problem| problem.at(place.clone())).collect()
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
        let tags: Vec<_> = languages().iter().map(|row| row.language.tag()).collect();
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
            assert!(
                voice(id).unwrap().speaks(row.language),
                "{id} must speak {}",
                row.language.tag()
            );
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
        let error = |code: &str, message: &str| (code.to_owned(), format!("AulaVideo: {message}"));
        let zoey = "phonon/zoey";
        assert_eq!(of("aula/george", None, En), []);
        assert_eq!(of(zoey, Some(&[zoey, "aula/george"]), En), []);
        assert_eq!(
            of(zoey, Some(&["aula/george"]), En),
            [error(
                "narrator-not-prebuilt",
                "theme.narration.prebuiltVoices must include \"phonon/zoey\""
            )]
        );
        assert_eq!(
            of(zoey, Some(&[zoey, "zoey", "aula/dora-pt", "zoey"]), En),
            [
                error(
                    "voice-unknown",
                    "theme.narration.prebuiltVoices: \"zoey\" is not a voice of aula"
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

    #[test]
    fn a_prebuilt_voice_that_an_install_does_not_make_is_an_error() {
        use NarrationLanguage::{En, Es, PtBr};
        let of = |language| ids(cloud_voices(language));
        assert!(of(En).starts_with("aula/george, phonon/zoey, "));
        assert_eq!((of(PtBr), of(Es)), ("aula/dora-pt".into(), "aula/dora-es".into()));
        let default = |language| if language == En { "aula/george" } else { "aula/dora-pt" };
        let second = |id: &str, language| {
            not_on_cloud("one", &[default(language).into(), id.into()], language)
        };
        assert_eq!(second("phonon/zoey", En), None);
        for (id, language) in [("phonon/zoey", PtBr), ("nope", En)] {
            let error = second(id, language).unwrap();
            assert_eq!(error.code.as_deref(), Some("voice-not-on-cloud"));
            assert_eq!(
                error.message,
                format!(
                    "the video one has the prebuilt voice {id}, but aula-cloud does not make this voice"
                )
            );
            assert!(error.hint.unwrap().ends_with(&format!(" prebuiltVoices: {}", of(language))));
        }
    }
}
