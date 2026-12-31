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
use crate::script::{Part, SpokenSentence, VideoText};
use crate::speech::{self, Call, Frames, Said, SentenceTime, SpokenSpeech, g2p_of};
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
    front_end: FrontEnd,
    g2p: NeuralG2p,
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

    /// One with the same weights in memory and a work space of its own.
    #[must_use]
    pub fn another(&self) -> Self {
        Self { front_end: self.front_end, g2p: self.g2p.another() }
    }

    pub(crate) fn reader(&mut self) -> Reader<'_> {
        Reader { front_end: self.front_end, g2p: &mut self.g2p }
    }

    /// Reads the part `part` of `text`: 0 is the title. [`VideoText::script`] makes the script of all of them.
    pub fn read(&mut self, text: &VideoText, part: usize) -> Part {
        text.read(part, &mut self.reader())
    }

    /// The speech of `sentence`: `voice` speaks its call ([`VoiceModel::speak`]).
    ///
    /// # Errors
    ///
    /// The voice cannot speak the sentence.
    pub fn speech(
        &mut self,
        sentence: &SpokenSentence,
        voice: impl FnOnce(&Call) -> Result<Said, Diagnostic>,
    ) -> Result<SpokenSpeech, Diagnostic> {
        speech::speak(&mut self.reader(), sentence, voice)
    }

    /// The predicted time of `sentence`: `voice` gives the lengths of its call ([`VoiceModel::lengths`]).
    ///
    /// # Errors
    ///
    /// As [`Self::speech`].
    pub fn time(
        &mut self,
        sentence: &SpokenSentence,
        voice: impl FnOnce(&Call) -> Result<Frames, Diagnostic>,
    ) -> Result<SentenceTime, Diagnostic> {
        speech::predict(&mut self.reader(), sentence, voice)
    }
}

/// The model that speaks a language, for one thread.
pub struct VoiceModel(Engine);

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

    /// As [`TextModel::another`].
    #[must_use]
    pub fn another(&self) -> Self {
        Self(self.0.another())
    }

    /// What it says for `call`, the call of `sentence`.
    ///
    /// # Errors
    ///
    /// The model cannot speak the call, or it gives no sound.
    pub fn speak(&mut self, call: &Call, sentence: &SpokenSentence) -> Result<Said, Diagnostic> {
        let Self(engine) = self;
        let spoken = engine.speak(&call.tokens, &call.options()).map_err(|error| failed(&error))?;
        let rate = engine.rate();
        let (mut samples, sound) =
            speech_by_level(&spoken.audio, &sentence.plain, rate.hertz().into())
                .map_err(|error| failed(&error))?;
        engine.equalize(&mut samples);
        Ok(Said { samples, sound, frames: Frames { tokens: spoken.durations, rate } })
    }

    /// The lengths of the tokens of `call`, with no sound.
    ///
    /// # Errors
    ///
    /// The model cannot speak the call.
    pub fn lengths(&mut self, call: &Call) -> Result<Frames, Diagnostic> {
        let rate = self.0.rate();
        let frames = self.0.durations(&call.tokens, &call.options());
        let tokens = frames.map_err(|error| failed(&error))?.to_vec();
        Ok(Frames { tokens, rate })
    }
}
