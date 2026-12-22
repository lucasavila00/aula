//! The rules on the registry of the narration languages and of the voices
//! (`voices.rs`, written by `packages/dev-scripts/phonon-voices.ts`): which voice speaks
//! which language, the files of a voice in a language and the key of a kept speech, the voice of a
//! run with its errors (`voice-unknown`, `voice-language`), and the notice of a run: the notice of
//! the voice when its licence needs one, then the notice of the video (`run-notice`). The engine
//! gives them through WIT (`catalog`, `voice-files`, `run-voice` and `run-notice` of the `site`
//! interface); TypeScript has no copy.

use aula_diagnostic::Diagnostic;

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

/// The most words of one sentence: the smallest limit of all the voices that aula ships. Today
/// the Phonon models set it: 200 tokens, 9 tokens for the longest word.
pub const SENTENCE_WORDS: usize = 22;

/// The provider of a voice: the narrator code that runs it, and the first part of its id.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Provider {
    /// aula-voice, which the engine runs: it reads phonemes.
    Aula,
    /// A voice of Phonon (Gradium), on the runtime `phonon-tts`: it reads text.
    Phonon,
}

/// The gender of a voice, for the dialog of the voices.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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

/// A narration language: its enum value, its id (the case of the WIT enum), its tag (BCP 47, as
/// `aula.json` gives it), the ISO 639-2 code of its subtitle track in an MP4, the locales of the
/// voices that speak it (in the order of the dialog of the voices), and the id of its default
/// voice.
#[derive(Clone, Copy, Debug)]
pub struct Language {
    /// The language.
    pub language: NarrationLanguage,
    /// The case of the WIT enum `narration-language`.
    pub id: &'static str,
    /// The tag of `aula.json`.
    pub tag: &'static str,
    /// The ISO 639-2 code of the subtitle track: `eng`, `por` or `spa`.
    pub subtitle: &'static str,
    /// The locales of the voices that speak it.
    pub locales: &'static [&'static str],
    /// The id of the default voice of the language.
    pub default_voice: &'static str,
}

/// A voice: its id (`<provider>/<voice>`), its provider, the locale of its speech (BCP 47), its
/// name, its gender, a description of one line, the license of its model (a `CC-BY-NC-4.0` voice
/// is non-commercial), and its files.
#[derive(Clone, Copy, Debug)]
pub struct Voice {
    /// `<provider>/<voice>`.
    pub id: &'static str,
    /// The provider.
    pub provider: Provider,
    /// The locale of its speech.
    pub locale: &'static str,
    /// Its name.
    pub name: &'static str,
    /// Its gender.
    pub gender: Gender,
    /// One line for the dialog of the voices.
    pub description: &'static str,
    /// The license of its model.
    pub license: &'static str,
    /// The files of an aula voice (its weight file) or a Phonon voice (the weights, the tokenizer
    /// and the config of its model, then its own file).
    pub files: &'static [Pin],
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

/// The voices, in the order of the dialog of the voices: the aula voices, the voices of
/// aula-cloud, then the Phonon voices.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// The voices that speak the language `tag` on the computer of the viewer: all but those of aula-cloud.
/// None for an unknown tag.
pub fn local_voices(tag: &str) -> impl Iterator<Item = &'static Voice> {
    let language = languages().iter().find(|row| row.tag == tag);
    voices().iter().filter(move |voice| {
        language.is_some_and(|row| voice.speaks(row.language)) && !voice.id.starts_with("cloud-")
    })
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

/// The files of a voice that speaks a language, with the files of the default voice in that
/// language (each file one time), and its key in the key of a kept clock or speech: its id and
/// the first 12 hex digits of the SHA-256 of each file. A new pin never uses an old sound.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct VoiceFiles {
    /// The files.
    pub files: Vec<PinnedFile>,
    /// The key.
    pub key: String,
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
/// voice that speaks it, but the voices of aula-cloud.
fn run_voices(language: NarrationLanguage) -> impl Iterator<Item = &'static Voice> {
    let default = default_voice(language);
    let first = VOICES.iter().find(move |voice| voice.id == default);
    first
        .into_iter()
        .chain(VOICES.iter().filter(move |voice| voice.id != default && voice.speaks(language)))
}

/// The files of the voice `id` speaking `language` and of the default voice in that language,
/// each one time, in the order of the default voice then the voice; and its key. `voice-unknown`
/// when `id` is not a voice, `voice-language` when it does not speak `language`.
pub fn voice_files(id: &str, language: NarrationLanguage) -> Result<VoiceFiles, Diagnostic> {
    let chosen = voice(id).ok_or_else(|| unknown(id, false))?;
    if !chosen.speaks(language) {
        return Err(wrong_language(chosen, language));
    }
    let default =
        voice(default_voice(language)).ok_or_else(|| unknown(default_voice(language), false))?;
    let mut seen = std::collections::HashSet::new();
    let files: Vec<PinnedFile> = default
        .files_in(language)
        .into_iter()
        .chain(chosen.files_in(language))
        .filter(|file| seen.insert(file.sha256.clone()))
        .collect();
    let key = std::iter::once(chosen.id)
        .chain(files.iter().map(|file| &file.sha256[..12.min(file.sha256.len())]))
        .collect::<Vec<_>>()
        .join(":");
    Ok(VoiceFiles { files, key })
}

/// The voice of a run in `language`: `given` (`--voice`), else `recommended` (the narrator of the
/// theme), and its notice. `voice-unknown` when it is not a voice, `voice-cloud` for a voice of
/// aula-cloud unless a host gives the finished cues of the run (`hosted`), `voice-language` when it
/// does not speak `language`.
pub fn run_voice(
    given: Option<&str>,
    recommended: &str,
    language: NarrationLanguage,
    hosted: bool,
) -> Result<(String, Option<&'static str>), Diagnostic> {
    let id = given.unwrap_or(recommended);
    if id.starts_with("cloud-") {
        if hosted {
            return Ok((id.to_string(), None));
        }
        return Err(Diagnostic::error(format!("only aula-cloud speaks {id}"))
            .code("voice-cloud")
            .hint(format!(
                "give --voice with a voice of {}: {}",
                language.tag(),
                ids(run_voices(language))
            )));
    }
    let voice = voice(id).ok_or_else(|| unknown(id, given.is_some()))?;
    if !voice.speaks(language) {
        return Err(wrong_language(voice, language));
    }
    Ok((voice.id.to_string(), voice.notice()))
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
    fn each_voice_has_one_id_and_its_provider_starts_it() {
        let mut seen = std::collections::HashSet::new();
        for voice in voices() {
            assert!(seen.insert(voice.id), "{} twice", voice.id);
            let provider = match voice.provider {
                Provider::Aula => "aula/",
                Provider::Phonon => "phonon/",
            };
            assert!(voice.id.starts_with(provider));
        }
        assert_eq!(voices()[0].id, "aula/george");
        assert!(voice("aula/legacy").is_none());
    }

    #[test]
    fn each_language_default_voice_speaks_it_and_is_the_first_of_its_run_voices() {
        for language in languages() {
            let default = default_voice(language.language);
            let spoken = voice(default).expect("the default voice is in the registry");
            assert!(spoken.speaks(language.language), "{default} must speak {}", language.tag);
            assert_eq!(spoken.provider, Provider::Aula);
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
        assert_eq!(george.files.len(), 1);
        assert_eq!(george.files[0], pinned_file(&voice("aula/george").unwrap().files[0]));
        assert!(george.key.starts_with("aula/george:"));
        let dora_pt = voice_files("aula/dora-pt", NarrationLanguage::PtBr).unwrap();
        let dora_es = voice_files("aula/dora-es", NarrationLanguage::Es).unwrap();
        assert_eq!(dora_pt.files.len(), 1);
        assert_eq!(dora_es.files.len(), 1);
        assert_ne!(george.key, dora_pt.key);
        assert_ne!(dora_pt.key, dora_es.key);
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
            .filter(|voice| voice.provider == Provider::Phonon && voice.locale.starts_with("es-"))
            .count();
        assert_eq!(spanish, 25);
        let files = voice_files("phonon/hugh", NarrationLanguage::En).unwrap();
        assert_eq!(files.files.len(), 5);
        assert!(files.files[0].name.starts_with("aula-voice-"));
        assert_eq!(
            files.files[0],
            voice_files("aula/george", NarrationLanguage::En).unwrap().files[0]
        );
        assert!(files.key.starts_with("phonon/hugh:"));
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
        assert_eq!(theme.0, "phonon/hugh");
        let aula_wrong =
            run_voice(Some("aula/george"), "aula/dora-pt", NarrationLanguage::PtBr, false)
                .unwrap_err();
        assert_eq!(aula_wrong.code.as_deref(), Some("voice-language"));
        let cloud =
            run_voice(Some("cloud-gemini/kore"), "aula/george", NarrationLanguage::PtBr, false)
                .unwrap_err();
        assert_eq!(cloud.code.as_deref(), Some("voice-cloud"));
        assert_eq!(cloud.message, "only aula-cloud speaks cloud-gemini/kore");
        let hosted = run_voice(None, "cloud-gemini/kore", NarrationLanguage::PtBr, true).unwrap();
        assert_eq!(hosted, ("cloud-gemini/kore".to_string(), None));
        assert!(run_voice(Some("nope"), "aula/george", NarrationLanguage::En, true).is_err());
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
