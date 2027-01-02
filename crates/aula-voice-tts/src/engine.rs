//! The engine: a model, its work space and its checks.
//!
//! It has no host math: its exp, erf, log, sin and cos are its own code. In the portable form of the kernels, the
//! order of operations of each value is that of ONNX Runtime 1.31.1 (one thread, graph optimizations disabled).
//!
//! The inverse STFT has an FFT. The tests can choose the matrix product of the ONNX graph (`Engine::set_parity`). The
//! lengths are then the same, and the audio is within 1e-5 of the peak (SNR above 100 dB) on the random weights of the
//! tests.

use std::sync::Arc;

use crate::config::{G2p, Settings};
use crate::model::{Model, Scratch};
use crate::rate::SampleRate;
use crate::weights::Weights;
use aula_diagnostic::count;

/// The most tokens in one call.
const MAX_TOKENS: usize = 10_000;
/// The most frames in one call (625 s of audio).
const MAX_FRAMES: usize = 50_000;

/// An error: bad input or a bad weight file. The message says what is wrong.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct EngineError {
    message: String,
}

impl EngineError {
    pub(crate) fn new(message: impl Into<String>) -> EngineError {
        EngineError { message: message.into() }
    }
}

impl core::fmt::Display for EngineError {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for EngineError {}

/// The options of a call. `SpeechOptions::default()` gives the defaults. There is no speed: the model's
/// speed is always 1 (`model::SPEED`), because another speed adds a vowel at the end of a
/// short input (aula issue #527).
#[derive(Clone, Copy, Debug, Default)]
pub struct SpeechOptions<'a> {
    /// The frames of each token, in place of the predicted ones.
    pub durations: Option<&'a [u32]>,
    /// The words and the marks of the sentence, with a space between them. A voice with a language model needs it, and
    /// another voice does not read it.
    pub text: &'a str,
    /// For each token, the number of its word or mark in `text`, from 1, or 0 for none. As `text`.
    pub words: &'a [u32],
}

/// The output of [`Engine::speak`].
#[derive(Clone, Debug, PartialEq)]
pub struct Speech {
    /// The audio at the rate of the voice ([`Engine::rate`]): the sum of the durations times the samples of a frame.
    pub audio: Vec<f32>,
    /// The frames of each token.
    pub durations: Vec<u32>,
}

/// The output of [`Engine::encode`].
#[cfg(test)]
pub(crate) struct Encoding {
    /// The output of the encoder of the sound part [tokens, 192].
    pub(crate) encoder: Vec<f32>,
    /// The duration logit of each token.
    pub(crate) logits: Vec<f32>,
}

/// An engine: one model and its work space. It keeps no state between calls except the work space
/// (it grows to the longest input, then stays), so every call gives the same bytes for the same input. The work space of a
/// sentence of 15 seconds is about 60 MB at 24 kHz and 90 MB at 48 kHz, and the weights are up to 143 MB: [`Engine::another`] shares the weights, for a
/// thread of its own.
///
/// ```no_run
/// use aula_voice_tts::{Engine, SpeechOptions};
///
/// let weights: Vec<u8> = std::fs::read("student.avw").unwrap();
/// let mut engine = Engine::new(&weights).unwrap();
/// let speech = engine.speak(&[0, 50, 83, 156, 0], &SpeechOptions::default()).unwrap();
/// assert_eq!(speech.audio.len(), speech.durations.iter().sum::<u32>() as usize * engine.rate().hop());
/// ```
pub struct Engine {
    voice: Arc<Voice>,
    pub(crate) scratch: Scratch,
}

/// What does not change after the load.
struct Voice {
    settings: Settings,
    model: Model,
}

impl Engine {
    /// An engine from the bytes of a weight file ("AVW2", see weights.rs). The
    /// file is checked: its header, the model's settings against the engine's constants (each key
    /// that the engine relies on must be in the header's `student_config` with the engine's value),
    /// the names and shapes of its tensors, its size and its values.
    pub fn new(weight_file: &[u8]) -> Result<Engine, EngineError> {
        Ok(Engine::of(Weights::read(weight_file)?))
    }

    /// An engine of checked weights.
    pub(crate) fn of(weights: Weights) -> Engine {
        let voice = Voice { settings: weights.settings.clone(), model: Model::new(weights) };
        Engine { voice: Arc::new(voice), scratch: Scratch::default() }
    }

    /// An engine with the same weights in memory and a work space of its own.
    pub fn another(&self) -> Engine {
        Engine { voice: Arc::clone(&self.voice), scratch: Scratch::default() }
    }

    /// An error when the model does not read the phonemes of `writes`.
    pub fn check_g2p(&self, writes: G2p) -> Result<(), EngineError> {
        let reads = self.voice.settings.g2p;
        if reads == writes {
            return Ok(());
        }
        Err(EngineError::new(format!(
            "the model of the voice reads the phonemes of {}, and the text has those of {}",
            reads.name(),
            writes.name()
        )))
    }

    /// The sample rate of the voice.
    pub fn rate(&self) -> SampleRate {
        self.voice.settings.rate
    }

    /// Chooses the inverse DFT: a matrix product, as ONNX Runtime does (`true`), or an FFT
    /// (`false`, the default).
    #[cfg(test)]
    pub(crate) fn set_parity(&mut self, parity: bool) {
        let voice = Arc::get_mut(&mut self.voice).expect("the only engine of its weights");
        voice.model.set_parity(parity);
    }

    fn check(&self, ids: &[u32], o: &SpeechOptions) -> Result<(), EngineError> {
        if ids.is_empty() {
            return Err(EngineError::new("no tokens"));
        }
        if ids.len() > MAX_TOKENS {
            return Err(EngineError::new(format!(
                "too many tokens: {}; the limit is {}",
                count(ids.len()),
                count(MAX_TOKENS)
            )));
        }
        let vocab = self.voice.model.vocab;
        if let Some((i, id)) = ids.iter().enumerate().find(|&(_, &id)| id as usize >= vocab) {
            return Err(EngineError::new(format!(
                "token id {id} (at {i}) is out of range: the ids are below {}",
                count(vocab)
            )));
        }
        if let Some(d) = o.durations {
            if d.len() != ids.len() {
                return Err(EngineError::new(format!(
                    "{} durations for {} tokens",
                    count(d.len()),
                    count(ids.len())
                )));
            }
            frame_count(d)?;
        }
        if self.voice.model.knows_words() && o.words.len() != ids.len() {
            return Err(EngineError::new(format!(
                "the voice needs the word of each token: {} words for {} tokens",
                count(o.words.len()),
                count(ids.len())
            )));
        }
        Ok(())
    }

    /// The frames of each token, without the audio. The slice is the engine's buffer, or the
    /// durations the caller passed in. It allocates only for a text that is longer than
    /// those before, and for the words of a language model.
    pub fn durations<'a>(
        &'a mut self,
        ids: &[u32],
        o: &SpeechOptions<'a>,
    ) -> Result<&'a [u32], EngineError> {
        self.check(ids, o)?;
        if let Some(given) = o.durations {
            return Ok(given);
        }
        self.voice.model.read(ids, o.text, o.words, &mut self.scratch)?;
        Ok(self.voice.model.durations(ids, &mut self.scratch))
    }

    /// The audio and the frames of each token. The equalizer of the voice (`eq` of the model's settings) has changed
    /// only its voiced frames (`voiced_filters`): [`Engine::equalize`] is the rest of it.
    pub fn speak(&mut self, ids: &[u32], o: &SpeechOptions) -> Result<Speech, EngineError> {
        self.check(ids, o)?;
        self.voice.model.read(ids, o.text, o.words, &mut self.scratch)?;
        self.voice.model.encode(ids, &mut self.scratch);
        let durations = match o.durations {
            Some(given) => given.to_vec(),
            None => self.voice.model.durations(ids, &mut self.scratch).to_vec(),
        };
        let frames = frame_count(&durations)?;
        if frames == 0 {
            return Err(EngineError::new("the utterance has no frames"));
        }
        let mut audio = self.voice.model.audio(ids, &durations, &mut self.scratch);
        if let Some(eq) = &self.voice.settings.eq {
            eq.apply_voiced(&mut audio, &self.scratch.voiced(frames));
        }
        Ok(Speech { audio, durations })
    }

    /// Applies `gain` and `filters` of the equalizer of the voice to `samples`, the whole speech of a
    /// sentence. It is the last step of a sentence, after the cut to its sound. It does not change the length of a
    /// sentence or the times of its words. A model with no equalizer changes no sample.
    pub fn equalize(&self, samples: &mut [f32]) {
        if let Some(eq) = &self.voice.settings.eq {
            eq.apply(samples);
        }
    }

    /// The spectrum that the model asks for in `speech`, the last call of [`Engine::speak`]: for
    /// each frame, the log magnitude, the phase and the log magnitude of the noise of each bin. Its levels do not depend on
    /// the phase, and those of the audio do.
    #[cfg(any(test, feature = "test-support"))]
    pub fn spectrum(&self, speech: &Speech) -> Vec<f32> {
        self.voice.model.trunk(speech.audio.len() / self.rate().hop(), &self.scratch).to_vec()
    }

    /// The encoder output and the duration logits.
    #[cfg(test)]
    pub(crate) fn encode(
        &mut self,
        ids: &[u32],
        o: &SpeechOptions,
    ) -> Result<Encoding, EngineError> {
        self.check(ids, o)?;
        self.voice.model.read(ids, o.text, o.words, &mut self.scratch)?;
        self.voice.model.encode(ids, &mut self.scratch);
        let logits = self.voice.model.logits(ids, &mut self.scratch).to_vec();
        Ok(Encoding {
            encoder: self.scratch.hidden[..ids.len() * crate::weights::CHANNELS].to_vec(),
            logits,
        })
    }
}

/// The sum of the durations, if it is at most [`MAX_FRAMES`].
fn frame_count(durations: &[u32]) -> Result<usize, EngineError> {
    let total = durations.iter().map(|&d| d as u64).sum::<u64>();
    if total > MAX_FRAMES as u64 {
        return Err(EngineError::new(format!(
            "too many frames: {}; the limit is {}",
            count(total),
            count(MAX_FRAMES)
        )));
    }
    Ok(total as usize)
}
