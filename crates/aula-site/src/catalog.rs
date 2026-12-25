//! The rules on the registry of the narration languages and of the voices
//! (`voices.rs`, written by `packages/dev-scripts/phonon-voices.ts`): which voice speaks
//! which language, the files of a voice in a language and the key of a kept speech, the voice of a
//! run with its errors (`voice-unknown`, `voice-language`), and the notice of a run: the notice of
//! the voice when its licence needs one, then the notice of the video (`run-notice`). The engine
//! gives them through WIT (`catalog`, `voice-files` and `run-notice` of the `site`
//! interface); TypeScript has no copy.

use aula_diagnostic::Diagnostic;
use serde::Serialize;
use ts_rs::TS;

use crate::PinnedFile;
pub use crate::voices::NarrationLanguage;
use crate::voices::{LANGUAGES, VOICES};
use aula_cdn::HOSTED_ORIGIN;
pub use aula_cdn::Pin;

/// The notice of a video that a non-commercial voice (Phonon 40M, `CC-BY-NC-4.0`) speaks.
pub const VOICE_NOTICE: &str =
    "Voice: Phonon 40M by Gradium (CC BY-NC 4.0). Not for commercial use.";

/// The samples a second of each voice and of the mix (`aula-voice-tts`).
pub const SAMPLE_RATE: u32 = aula_voice_tts::SAMPLE_RATE;

/// The frames a second of a chapter (`aula-stage`).
pub const FPS: u32 = aula_stage::chapter::FPS as u32;

/// The seconds of one frame of a chapter.
pub fn frame_seconds() -> f64 {
    aula_stage::Clock { rate: f64::from(SAMPLE_RATE), fps: aula_stage::chapter::FPS }
        .frame_seconds(1)
}

/// The most words of one sentence: the smallest limit of all the voices that aula ships. Today
/// the Phonon models set it: 200 tokens, 9 tokens for the longest word.
pub const SENTENCE_WORDS: usize = 22;

/// The family of a voice: the group of models that makes its sound, and the first part of its id.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum Family {
    /// aula-voice, which the engine runs.
    Aula,
    /// Phonon (Gradium).
    Phonon,
}

/// What the voices of a family read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Reader {
    /// The phonemes of aula: those of its G2P, or the `phonemes` of a reading.
    Phonemes,
    /// Words: the `say` of a reading, else the written word. aula cannot see how the voice says them.
    Text,
}

impl Family {
    /// What the voices of the family read. `aula check` gives a note about sounds only to a video
    /// that names a voice with its reader.
    pub const fn reader(self) -> Reader {
        match self {
            Self::Aula => Reader::Phonemes,
            Self::Phonon => Reader::Text,
        }
    }
}

/// How an install of aula-cloud makes the speech of a voice.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum CloudSpeech {
    /// `aula narrate` speaks it with the engine. It needs no speech server.
    Engine,
    /// The speech server of the install speaks each sentence, and `aula narrate` gives it the word
    /// times.
    Server,
}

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
    /// The family.
    pub family: Family,
    /// The locale of its speech (BCP 47).
    pub locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    pub gender: Gender,
    /// One line for the dialog of the voices.
    pub description: &'static str,
    /// The license of its model: a `CC-BY-NC-4.0` voice is non-commercial.
    pub license: &'static str,
    /// The files with which the engine speaks it, in a browser and in `aula export`: the weight
    /// file of an aula voice, or the weights, the tokenizer and the config of the model of a Phonon
    /// voice, then its own file. Empty: the engine does not speak it, and only a host that
    /// makes its speech plays it.
    pub files: &'static [Pin],
    /// How an install of aula-cloud makes its speech. None: no install makes it.
    pub cloud: Option<CloudSpeech>,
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

/// The voices, in the order of the dialog of the voices: the aula voices, then the Phonon voices.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// The voices that an install whose language has the tag `tag` makes. None for an unknown tag.
pub fn cloud_voices(tag: &str) -> impl Iterator<Item = &'static Voice> {
    let language = languages().iter().find(|row| row.tag == tag);
    voices().iter().filter(move |voice| {
        voice.cloud.is_some() && language.is_some_and(|row| voice.speaks(row.language))
    })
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
    voice(id).ok_or_else(|| unknown(id, false))
}

/// The default voice of `language`, from its row in the registry.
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

    /// The files of the voice speaking `language`: the files of the voice when it speaks
    /// `language`, and none otherwise.
    pub fn files_in(&self, language: NarrationLanguage) -> Vec<PinnedFile> {
        if self.speaks(language) { self.all_files() } else { Vec::new() }
    }

    /// Every file of the voice.
    pub fn all_files(&self) -> Vec<PinnedFile> {
        self.files.iter().map(pinned_file).collect()
    }

    /// The notice of a video that this voice speaks, when its licence needs one: a non-commercial
    /// voice (`CC-BY-NC-4.0`) says `VOICE_NOTICE`; another voice adds none.
    pub fn notice(&self) -> Option<&'static str> {
        match self.license {
            "CC-BY-NC-4.0" => Some(VOICE_NOTICE),
            _ => None,
        }
    }
}

/// The ids of `voices`, joined with `, `.
fn ids<'a>(voices: impl Iterator<Item = &'a Voice>) -> String {
    voices.map(|voice| voice.id).collect::<Vec<_>>().join(", ")
}

/// `voice-unknown`: `id` is not a voice, given as `--voice` when `given`.
fn unknown(id: &str, given: bool) -> Diagnostic {
    let message = if given {
        format!("--voice {id} is not a voice of aula")
    } else {
        format!("\"{id}\" is not a voice of aula")
    };
    Diagnostic::error(message)
        .code("voice-unknown")
        .hint(format!("give one of the voices: {}", ids(VOICES.iter())))
}

/// `voice-language`: `voice` does not speak `language`.
fn wrong_language(voice: &Voice, language: NarrationLanguage) -> Diagnostic {
    let tag = language.tag();
    Diagnostic::error(format!("--voice {} cannot speak a {tag} video", voice.id))
        .code("voice-language")
        .hint(format!("give a voice of {tag}: {}", ids(run_voices(language))))
}

/// The voices that a run in `language` can give, the default voice of the language first: each
/// live voice that speaks it.
fn run_voices(language: NarrationLanguage) -> impl Iterator<Item = &'static Voice> {
    let default = default_voice(language);
    let first = VOICES.iter().find(move |voice| voice.id == default);
    first.into_iter().chain(
        VOICES
            .iter()
            .filter(move |voice| voice.id != default && voice.live() && voice.speaks(language)),
    )
}

/// The files of the voice `id` speaking `language` and of the default voice in that language,
/// each one time, in the order of the default voice then the voice. `voice-unknown`
/// when `id` is not a voice, `voice-language` when it does not speak `language`.
pub fn voice_files(id: &str, language: NarrationLanguage) -> Result<Vec<PinnedFile>, Diagnostic> {
    let chosen = known_voice(id)?;
    if !chosen.speaks(language) {
        return Err(wrong_language(chosen, language));
    }
    let default = known_voice(default_voice(language))?;
    let mut seen = std::collections::HashSet::new();
    Ok(default
        .files_in(language)
        .into_iter()
        .chain(chosen.files_in(language))
        .filter(|file| seen.insert(file.sha256.clone()))
        .collect())
}

/// The voice of a run.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct RunVoice {
    /// Its id.
    pub id: String,
    /// Its notice, when its licence needs one.
    pub notice: Option<&'static str>,
}

/// The voice of a run in `language`: `given` (`--voice`), else `recommended` (the narrator of the
/// theme), and its notice. `voice-unknown` when it is not a voice, or an error of `check_run`.
pub fn run_voice(
    given: Option<&str>,
    recommended: &str,
    language: NarrationLanguage,
    hosted: bool,
) -> Result<RunVoice, Diagnostic> {
    let id = given.unwrap_or(recommended);
    let voice = voice(id).ok_or_else(|| unknown(id, given.is_some()))?;
    check_run(voice, language, hosted)?;
    Ok(RunVoice { id: voice.id.to_string(), notice: voice.notice() })
}

/// `voice-language` when `voice` does not speak `language`, `voice-not-live` when the engine does
/// not speak it and no host gives the speech of the run (`hosted`).
fn check_run(voice: &Voice, language: NarrationLanguage, hosted: bool) -> Result<(), Diagnostic> {
    if !voice.speaks(language) {
        return Err(wrong_language(voice, language));
    }
    if !hosted && !voice.live() {
        let fix = format!("give --voice with a voice of {}", language.tag());
        return Err(not_live(voice, language, &fix));
    }
    Ok(())
}

/// `voice-not-live`: the engine does not speak `voice`. `fix` comes before the voices that it can speak.
fn not_live(voice: &Voice, language: NarrationLanguage, fix: &str) -> Diagnostic {
    let message = format!("this computer cannot speak {}: only a host makes its speech", voice.id);
    Diagnostic::error(message)
        .code("voice-not-live")
        .hint(format!("{fix}: {}", ids(run_voices(language))))
}

/// `voice-not-live`: the first of `prebuilt_voices` that the engine does not speak, for
/// `aula build --prebuilt` of a video in `language`. The check of the video reports an id that is not a
/// voice, and a voice of another language.
pub fn unspoken(prebuilt_voices: &[String], language: NarrationLanguage) -> Option<Diagnostic> {
    let voice = prebuilt_voices.iter().filter_map(|id| voice(id)).find(|voice| !voice.live())?;
    let fix = "name only these voices in theme.narration.narrator and prebuiltVoices";
    Some(not_live(voice, language, fix))
}

/// The notice of a video that `voice` speaks: the notice of the voice when its licence needs one,
/// then the notice of the video (`video`), joined by ` · `; the one that exists, or none.
pub fn run_notice(id: &str, video: Option<&str>) -> Option<String> {
    let spoken = voice(id).and_then(Voice::notice);
    match (spoken, video) {
        (Some(voice), Some(video)) => Some(format!("{voice} · {video}")),
        (Some(voice), None) => Some(voice.to_string()),
        (None, Some(video)) => Some(video.to_string()),
        (None, None) => None,
    }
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
            named.extend(voice.all_files().into_iter().map(|file| file.sha256));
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
    fn each_voice_has_one_id_and_its_family_starts_it() {
        let mut seen = std::collections::HashSet::new();
        for voice in voices() {
            assert!(seen.insert(voice.id), "{} twice", voice.id);
            let family = match voice.family {
                Family::Aula => "aula/",
                Family::Phonon => "phonon/",
            };
            assert!(voice.id.starts_with(family));
        }
        assert_eq!(voices()[0].id, "aula/george");
    }

    #[test]
    fn each_language_default_voice_speaks_it_and_is_the_first_of_its_run_voices() {
        for language in languages() {
            let default = default_voice(language.language);
            let spoken = voice(default).expect("the default voice is in the registry");
            assert!(spoken.speaks(language.language), "{default} must speak {}", language.tag);
            assert_eq!(spoken.family, Family::Aula);
            let ids: Vec<&str> = run_voices(language.language).map(|voice| voice.id).collect();
            assert_eq!(ids.first(), Some(&default));
            assert!(ids[1].starts_with("phonon/"));
        }
        assert_eq!(default_voice(NarrationLanguage::En), "aula/george");
        assert_eq!(default_voice(NarrationLanguage::PtBr), "aula/dora-pt");
        assert_eq!(default_voice(NarrationLanguage::Es), "aula/dora-es");
    }

    #[test]
    fn an_aula_voice_speaks_only_its_language_with_its_own_file() {
        let george = voice_files("aula/george", NarrationLanguage::En).unwrap();
        assert_eq!(george.len(), 1);
        assert_eq!(george[0], pinned_file(&voice("aula/george").unwrap().files[0]));
        let dora_pt = voice_files("aula/dora-pt", NarrationLanguage::PtBr).unwrap();
        let dora_es = voice_files("aula/dora-es", NarrationLanguage::Es).unwrap();
        assert_eq!(dora_pt.len(), 1);
        assert_eq!(dora_es.len(), 1);
        assert_ne!(george, dora_pt);
        assert_ne!(dora_pt, dora_es);
        let wrong = voice_files("aula/george", NarrationLanguage::PtBr).unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("voice-language"));
        assert_eq!(wrong.message, "--voice aula/george cannot speak a pt-BR video");
        assert!(wrong.hint.unwrap().starts_with("give a voice of pt-BR: aula/dora-pt, phonon/"));
        let wrong_es = voice_files("aula/george", NarrationLanguage::Es).unwrap_err();
        assert_eq!(wrong_es.code.as_deref(), Some("voice-language"));
        assert!(wrong_es.hint.unwrap().starts_with("give a voice of es: aula/dora-es, phonon/"));
    }

    #[test]
    fn a_phonon_voice_speaks_only_its_language() {
        let hugh = voice("phonon/hugh").unwrap();
        assert!(hugh.speaks(NarrationLanguage::En));
        assert!(!hugh.speaks(NarrationLanguage::PtBr));
        assert!(hugh.files_in(NarrationLanguage::PtBr).is_empty());
        let spanish = voices()
            .iter()
            .filter(|voice| voice.family == Family::Phonon && voice.locale.starts_with("es-"))
            .count();
        assert_eq!(spanish, 25);
        let files = voice_files("phonon/hugh", NarrationLanguage::En).unwrap();
        assert_eq!(files.len(), 5);
        assert!(files[0].name.starts_with("aula-voice-"));
        assert_eq!(files[0], voice_files("aula/george", NarrationLanguage::En).unwrap()[0]);
    }

    #[test]
    fn the_voice_of_a_run_names_the_wrong_value() {
        let given =
            run_voice(Some("nope"), "aula/george", NarrationLanguage::En, false).unwrap_err();
        assert_eq!(given.code.as_deref(), Some("voice-unknown"));
        assert_eq!(given.message, "--voice nope is not a voice of aula");
        let wrong = run_voice(Some("phonon/hugh"), "aula/george", NarrationLanguage::PtBr, false)
            .unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("voice-language"));
        assert_eq!(wrong.message, "--voice phonon/hugh cannot speak a pt-BR video");
        assert!(wrong.hint.unwrap().starts_with("give a voice of pt-BR: aula/dora-pt, phonon/"));
        let theme = run_voice(None, "phonon/hugh", NarrationLanguage::En, false).unwrap();
        assert_eq!(theme.id, "phonon/hugh");
        let aula_wrong =
            run_voice(Some("aula/george"), "aula/dora-pt", NarrationLanguage::PtBr, false)
                .unwrap_err();
        assert_eq!(aula_wrong.code.as_deref(), Some("voice-language"));
        assert!(run_voice(Some("nope"), "aula/george", NarrationLanguage::En, true).is_err());
    }

    #[test]
    fn only_a_host_plays_a_voice_with_no_files() {
        let served = Voice { files: &[], ..*voice("phonon/hugh").unwrap() };
        let error = check_run(&served, NarrationLanguage::En, false).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("voice-not-live"));
        assert_eq!(
            error.message,
            "this computer cannot speak phonon/hugh: only a host makes its speech"
        );
        assert!(check_run(&served, NarrationLanguage::En, true).is_ok());
        let wrong = check_run(&served, NarrationLanguage::Es, true).unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("voice-language"));
    }

    #[test]
    fn a_prebuilt_voice_that_an_install_does_not_make_is_an_error() {
        let of = |tag: &str| ids(cloud_voices(tag));
        assert!(of("en").starts_with("aula/george, phonon/zoey, "));
        assert_eq!((of("pt-BR"), of("es")), ("aula/dora-pt".into(), "aula/dora-es".into()));
        let default = |tag| if tag == "en" { "aula/george" } else { "aula/dora-pt" };
        let second = |id: &str, tag| not_on_cloud("one", &[default(tag).into(), id.into()], tag);
        assert_eq!(second("phonon/zoey", "en"), None);
        for (id, tag) in [("phonon/debora", "pt-BR"), ("nope", "en")] {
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

    #[test]
    fn a_voice_has_notice_from_its_licence_and_run_notice_joins_the_notices() {
        assert_eq!(voice("aula/george").unwrap().notice(), None);
        assert_eq!(voice("phonon/hugh").unwrap().notice(), None);
        assert_eq!(voice("phonon/debora").unwrap().notice(), Some(VOICE_NOTICE));
        assert_eq!(run_notice("aula/george", None), None);
        assert_eq!(run_notice("aula/george", Some("Draft")), Some("Draft".to_string()));
        assert_eq!(run_notice("phonon/debora", None), Some(VOICE_NOTICE.to_string()));
        assert_eq!(
            run_notice("phonon/debora", Some("Draft")),
            Some(format!("{VOICE_NOTICE} · Draft"))
        );
        assert_eq!(run_notice("nope", Some("Draft")), Some("Draft".to_string()));
    }
}
