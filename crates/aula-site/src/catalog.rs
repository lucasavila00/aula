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
    /// Cloudflare AI on aula-cloud: the build of a commit makes each cue, and the player reads it.
    /// It reads text. No other place speaks it.
    Cloud,
}

/// The gender of a voice, for the dialog of the voices.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Gender {
    /// A female voice.
    Female,
    /// A male voice.
    Male,
}

/// The pinned file `pin` as a [`PinnedFile`]: its host is the origin of aula's host and the prefix.
pub fn pinned_file(pin: &Pin) -> PinnedFile {
    PinnedFile {
        host: format!("{HOSTED_ORIGIN}/{}", pin.prefix),
        name: pin.name.to_string(),
        bytes: pin.bytes,
        sha256: pin.sha256.to_string(),
    }
}

/// A narration language: its enum value, its id (the case of the WIT enum), its tag (BCP 47, as
/// `aula.json` gives it), the ISO 639-2 code of its subtitle track in an MP4, the locales of the
/// Phonon voices that speak it (in the order of the dialog of the voices), and the weight file of
/// its aula-voice.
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
    /// The locales of the Phonon voices that speak it.
    pub locales: &'static [&'static str],
    /// The weight file of aula-voice of the language.
    pub aula_voice: Pin,
}

/// A voice: its id (`<provider>/<voice>`), its provider, the locale of its speech (BCP 47), its
/// name, its gender, a description of one line, the license of its model (a `CC-BY-NC-4.0` voice
/// is non-commercial), and its files. `aula/aula` has no files of its own: the language gives
/// them ([`Voice::files_in`]).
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
    /// The files of a Phonon voice: the weights, the tokenizer and the config of its model, then
    /// its own file.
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

/// The voices, in the order of the dialog of the voices: `aula/aula`, then the Phonon voices.
pub fn voices() -> &'static [Voice] {
    &VOICES
}

/// The default voice of a run: the first voice of the registry (`aula/aula`).
pub fn default_voice() -> &'static str {
    VOICES[0].id
}

/// The voice `id`, if aula has it.
pub fn voice(id: &str) -> Option<&'static Voice> {
    VOICES.iter().find(|voice| voice.id == id)
}

impl Voice {
    /// True when the voice speaks `language`: `aula/aula` speaks every language (the language
    /// gives the model of aula-voice); another voice speaks the language whose locales have its
    /// locale.
    pub fn speaks(&self, language: NarrationLanguage) -> bool {
        self.provider == Provider::Aula || language.info().locales.contains(&self.locale)
    }

    /// The files of the voice speaking `language`: the aula-voice weight file of the language for
    /// `aula/aula`, the files of the voice for a Phonon voice, and none for a Phonon voice that
    /// does not speak `language`.
    pub fn files_in(&self, language: NarrationLanguage) -> Vec<PinnedFile> {
        match self.provider {
            Provider::Aula => vec![pinned_file(&language.info().aula_voice)],
            Provider::Phonon if self.speaks(language) => {
                self.files.iter().map(pinned_file).collect()
            }
            Provider::Phonon => Vec::new(),
            Provider::Cloud => Vec::new(),
        }
    }

    /// Every file of the voice: of `aula/aula`, the weight file of each language.
    pub fn all_files(&self) -> Vec<PinnedFile> {
        match self.provider {
            Provider::Aula => {
                LANGUAGES.iter().map(|language| pinned_file(&language.aula_voice)).collect()
            }
            Provider::Phonon => self.files.iter().map(pinned_file).collect(),
            Provider::Cloud => Vec::new(),
        }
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

/// The voices that a run in `language` can give: each voice that speaks it, but the voices of
/// aula-cloud.
fn run_voices(language: NarrationLanguage) -> impl Iterator<Item = &'static Voice> {
    VOICES.iter().filter(move |each| each.provider != Provider::Cloud && each.speaks(language))
}

/// The files of the voice `id` speaking `language` and of the default voice in that language,
/// each one time, in the order of the default voice then the voice; and its key. `voice-unknown`
/// when `id` is not a voice, `voice-language` when it does not speak `language`.
pub fn voice_files(id: &str, language: NarrationLanguage) -> Result<VoiceFiles, Diagnostic> {
    let chosen = voice(id).ok_or_else(|| unknown(id, false))?;
    if !chosen.speaks(language) {
        return Err(wrong_language(chosen, language));
    }
    let default = voice(default_voice()).ok_or_else(|| unknown(default_voice(), false))?;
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
/// theme). `voice-unknown` when it is not a voice, `voice-cloud` for a voice of aula-cloud (only
/// the build of aula-cloud makes its cues), `voice-language` when it does not speak `language`.
pub fn run_voice(
    given: Option<&str>,
    recommended: &str,
    language: NarrationLanguage,
) -> Result<&'static Voice, Diagnostic> {
    let id = given.unwrap_or(recommended);
    let voice = voice(id).ok_or_else(|| unknown(id, given.is_some()))?;
    if voice.provider == Provider::Cloud {
        return Err(Diagnostic::error(format!("only aula-cloud speaks {}", voice.id))
            .code("voice-cloud")
            .hint(format!("give a voice of {}: {}", language.tag(), ids(run_voices(language)))));
    }
    if !voice.speaks(language) {
        return Err(wrong_language(voice, language));
    }
    Ok(voice)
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
    use crate::taggers;

    #[test]
    fn a_language_a_voice_a_tagger_or_a_track_names_each_file_of_the_role_engine() {
        let mut named = BTreeSet::new();
        for voice in voices() {
            named.extend(voice.all_files().into_iter().map(|file| file.sha256));
        }
        for (_, tagger) in taggers::taggers() {
            named.extend(tagger.files().into_iter().map(|file| file.sha256));
        }
        for track in stems::tracks() {
            for instrument in track.instruments {
                named.extend(instrument.takes.iter().map(|take| take.sha256.to_owned()));
            }
        }
        let unnamed: Vec<&str> = aula_cdn::HOSTED
            .iter()
            .filter(|row| row.engine && !named.contains(row.pin.sha256))
            .map(|row| row.pin.sha256)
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
                Provider::Cloud => "cloud-",
            };
            assert!(voice.id.starts_with(provider));
        }
        assert_eq!(voices()[0].id, "aula/aula");
    }

    #[test]
    fn aula_voice_speaks_every_language_with_the_file_of_the_language() {
        let en = voice_files("aula/aula", NarrationLanguage::En).unwrap();
        let pt = voice_files("aula/aula", NarrationLanguage::PtBr).unwrap();
        assert_ne!(en.key, pt.key);
        assert!(pt.key.contains("b9ce01b0f64c"));
        assert_eq!(pt.files.len(), 1);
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
        assert_eq!(files.files[0].name, "aula-voice.avw");
        assert!(files.key.starts_with("phonon/hugh:"));
    }

    #[test]
    fn the_voice_of_a_run_names_the_wrong_value() {
        let given = run_voice(Some("nope"), "aula/aula", NarrationLanguage::En).unwrap_err();
        assert_eq!(given.code.as_deref(), Some("voice-unknown"));
        assert_eq!(given.message, "--voice nope is not a voice of aula");
        let wrong =
            run_voice(Some("phonon/hugh"), "aula/aula", NarrationLanguage::PtBr).unwrap_err();
        assert_eq!(wrong.code.as_deref(), Some("voice-language"));
        assert_eq!(wrong.message, "--voice phonon/hugh cannot speak a pt-BR video");
        assert!(wrong.hint.unwrap().starts_with("give a voice of pt-BR: aula/aula, phonon/"));
        let theme = run_voice(None, "phonon/hugh", NarrationLanguage::En).unwrap();
        assert_eq!(theme.id, "phonon/hugh");
        let cloud =
            run_voice(Some("cloud-gemini/kore"), "aula/aula", NarrationLanguage::PtBr).unwrap_err();
        assert_eq!(cloud.code.as_deref(), Some("voice-cloud"));
        assert_eq!(cloud.message, "only aula-cloud speaks cloud-gemini/kore");
        assert!(voice("cloud-gemini/kore").unwrap().speaks(NarrationLanguage::PtBr));
        assert!(!voice("cloud-aura2/pandora").unwrap().speaks(NarrationLanguage::Es));
    }

    #[test]
    fn a_voice_has_notice_from_its_licence_and_run_notice_joins_the_notices() {
        assert_eq!(voice("aula/aula").unwrap().notice(), None);
        assert_eq!(voice("phonon/hugh").unwrap().notice(), None);
        assert_eq!(voice("phonon/debora").unwrap().notice(), Some(VOICE_NOTICE));
        assert_eq!(run_notice("aula/aula", None), None);
        assert_eq!(run_notice("aula/aula", Some("Draft")), Some("Draft".to_string()));
        assert_eq!(run_notice("phonon/debora", None), Some(VOICE_NOTICE.to_string()));
        assert_eq!(
            run_notice("phonon/debora", Some("Draft")),
            Some(format!("{VOICE_NOTICE} · Draft"))
        );
        assert_eq!(run_notice("nope", Some("Draft")), Some("Draft".to_string()));
    }
}
