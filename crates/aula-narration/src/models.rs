//! The two models of a language, from the bytes of their files, and the speech of a sentence with them. A program keeps its
//! models with [`voice`](crate::voice). A page has one of each.

use aula_cdn::{HostedFile, hosted_file};
use aula_contract::NarrationLanguage;
use aula_diagnostic::Diagnostic;
use aula_script::pace::speech_by_level;
use aula_voice_g2p::neural::NeuralG2p;
use aula_voice_tts::Engine;
use aula_voices::live_voice;
use aula_voices::text_models::text_model;

use crate::lexicon::FrontEnd;
use crate::script::SpokenSentence;
use crate::speech::{self, Frames, ModelInput, Said, SentenceSpeech, g2p_of};
use crate::text::{Reader, check_symbols};

/// The model file of the G2P of `language`. `cloud` is the origin of the aula-cloud install that has it.
#[must_use]
pub fn g2p_file(language: NarrationLanguage, cloud: Option<&str>) -> HostedFile {
    hosted_file(&text_model(language), cloud)
}

/// The weight file of the voice of `language`, as `g2p_file`.
#[must_use]
pub fn weight_file(language: NarrationLanguage, cloud: Option<&str>) -> HostedFile {
    hosted_file(&live_voice(language).weights, cloud)
}

pub(crate) fn failed(error: &impl ToString) -> Diagnostic {
    Diagnostic::error(error.to_string())
}

/// The model that reads the texts of a language, for one thread.
pub struct TextModel {
    pub(crate) front_end: FrontEnd,
    pub(crate) g2p: NeuralG2p,
}

impl TextModel {
    /// That of `language`, in the bytes of [`g2p_file`].
    ///
    /// # Errors
    ///
    /// The bytes are not those of a model of the language.
    pub fn new(language: NarrationLanguage, file: &[u8]) -> Result<Self, Diagnostic> {
        let front_end = FrontEnd::of(language);
        let g2p = NeuralG2p::new(front_end.language(), file).map_err(|error| failed(&error))?;
        check_symbols(front_end, g2p.symbols())?;
        Ok(Self { front_end, g2p })
    }

    pub(crate) fn reader(&mut self) -> Reader<'_> {
        Reader { front_end: self.front_end, g2p: &mut self.g2p }
    }

    /// The speech of `sentence`: `voice` speaks its call ([`VoiceModel::speak`]).
    ///
    /// # Errors
    ///
    /// The voice cannot speak the sentence.
    pub fn speech(
        &mut self,
        sentence: &SpokenSentence,
        voice: impl FnOnce(&ModelInput) -> Result<Said, Diagnostic>,
    ) -> Result<SentenceSpeech, Diagnostic> {
        speech::speak(&mut self.reader(), sentence, voice)
    }
}

/// The model that speaks a language, for one thread.
pub struct VoiceModel(pub(crate) Engine);

impl VoiceModel {
    /// That of `language`, in the bytes of [`weight_file`].
    ///
    /// # Errors
    ///
    /// The bytes are not those of a voice of the language.
    pub fn new(language: NarrationLanguage, file: &[u8]) -> Result<Self, Diagnostic> {
        let engine = Engine::new(file).map_err(|error| failed(&error))?;
        engine.check_g2p(g2p_of(language)).map_err(|error| failed(&error))?;
        Ok(Self(engine))
    }

    /// What it says for `call`, the call of `sentence`.
    ///
    /// # Errors
    ///
    /// The model cannot speak the call, or it gives no sound.
    pub fn speak(
        &mut self,
        call: &ModelInput,
        sentence: &SpokenSentence,
    ) -> Result<Said, Diagnostic> {
        let Self(engine) = self;
        let spoken = engine.speak(&call.tokens, &call.options()).map_err(|error| failed(&error))?;
        let rate = engine.rate();
        let (mut samples, sound) =
            speech_by_level(&spoken.audio, &sentence.plain, rate.hertz().into())
                .map_err(|error| failed(&error))?;
        engine.equalize(&mut samples);
        Ok(Said { samples, sound, frames: Frames { tokens: spoken.durations, rate } })
    }
}
