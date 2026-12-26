//! The public API: [`Engine::new`], [`Engine::speak`], [`Engine::equalize`] and [`Engine::durations`].
//!
//! The engine has no fused multiply-add, no fast-math and no host math; its exp, erf, log, sin
//! and cos are its own code. The order of operations of each value is that of ONNX Runtime 1.31.1
//! (one thread, graph optimizations disabled), with fused kernels.
//!
//! Two builds:
//!
//! - the default (`optimized`) does the inverse DFT of the inverse STFT with an FFT;
//! - the parity build ([`Engine::set_parity`]) does it as the ONNX graph does: a matrix product.
//!   Its audio is the bytes of ONNX Runtime Web (packages/tts-tests/scripts/compare.ts checks it).
//!
//! Both give the same durations; the audio of the two builds is within 1e-5 of the peak (SNR above
//! 100 dB) on the random weights of the tests.

use std::sync::Arc;

use crate::config::Settings;
use crate::model::{HOP, Model, Scratch};
use crate::weights::{CHANNELS, Weights};

/// The sample rate of the audio, in Hz.
pub const SAMPLE_RATE: u32 = 24_000;
/// The most tokens in one call.
pub const MAX_TOKENS: usize = 10_000;
/// The most frames in one call (625 s of audio).
pub const MAX_FRAMES: usize = 50_000;

/// An error: bad input or a bad weight file. The message says what is wrong.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Error {
    message: String,
}

impl Error {
    pub(crate) fn new(message: impl Into<String>) -> Error {
        Error { message: message.into() }
    }
}

impl core::fmt::Display for Error {
    fn fmt(&self, f: &mut core::fmt::Formatter<'_>) -> core::fmt::Result {
        f.write_str(&self.message)
    }
}

impl std::error::Error for Error {}

/// The options of a call. `Options::default()` gives the defaults. There is no speed: the model's
/// speed is always 1 (`model::SPEED`), because another speed adds a vowel at the end of a
/// short input (aula issue #527).
#[derive(Clone, Copy, Debug, Default)]
pub struct Options<'a> {
    /// The voice. Default 0.
    pub voice: Option<u32>,
    /// The frames of each token, in place of the predicted ones.
    pub durations: Option<&'a [u32]>,
}

/// The output of [`Engine::speak`].
#[derive(Clone, Debug, PartialEq)]
pub struct Speech {
    /// The audio at 24 kHz (`SAMPLE_RATE`): the sum of the durations times [`Engine::hop`] samples.
    pub audio: Vec<f32>,
    /// The frames of each token.
    pub durations: Vec<u32>,
}

/// The output of [`Engine::encode`].
#[derive(Clone, Debug, PartialEq)]
pub struct Encoding {
    /// The encoder output [tokens, 192].
    pub encoder: Vec<f32>,
    /// The duration logit of each token.
    pub logits: Vec<f32>,
}

/// An engine: one model and its work space. It keeps no state between calls except the work space
/// (it grows to the longest input, then stays), so every call gives the same bytes for the same input. The work space of a
/// sentence of 15 seconds is about 60 MB, and the weights are 40 MB: [`Engine::another`] shares the weights, for a
/// thread of its own.
///
/// ```no_run
/// use aula_voice_tts::{Engine, Options};
///
/// let weights: Vec<u8> = std::fs::read("student.avw").unwrap();
/// let mut engine = Engine::new(&weights).unwrap();
/// let speech = engine.speak(&[0, 50, 83, 156, 0], &Options::default()).unwrap();
/// assert_eq!(speech.audio.len(), speech.durations.iter().sum::<u32>() as usize * engine.hop());
/// ```
pub struct Engine {
    voice: Arc<Voice>,
    scratch: Scratch,
}

/// What does not change after the load.
struct Voice {
    settings: Settings,
    model: Model,
}

/// The checked input of a call.
struct Call<'a> {
    voice: usize,
    given: Option<&'a [u32]>,
}

impl Engine {
    /// An engine from the bytes of a weight file ("AVW2", see weights.rs). The
    /// file is checked: its header, the model's settings against the engine's constants (each key
    /// that the engine relies on must be in the header's `student_config` with the engine's value),
    /// the names and shapes of its tensors, its size and its values.
    pub fn new(weight_file: &[u8]) -> Result<Engine, Error> {
        let weights = Weights::read(weight_file)?;
        let voice = Voice { settings: weights.settings.clone(), model: Model::new(weights) };
        Ok(Engine { voice: Arc::new(voice), scratch: Scratch::default() })
    }

    /// An engine with the same weights in memory and a work space of its own.
    pub fn another(&self) -> Engine {
        Engine { voice: Arc::clone(&self.voice), scratch: Scratch::default() }
    }

    /// An error when the model does not read the phonemes of the G2P with the name `writes` ([`G2p::name`]).
    pub fn check_g2p(&self, writes: &str) -> Result<(), Error> {
        let reads = self.voice.settings.g2p.name();
        if reads == writes {
            return Ok(());
        }
        Err(Error::new(format!(
            "the model of the voice reads the phonemes of {reads}, and the text has those of {writes}"
        )))
    }

    /// Samples a frame: [`HOP`].
    pub fn hop(&self) -> usize {
        HOP
    }

    /// The bytes that the engine holds: the weights and the work space.
    pub fn memory_bytes(&self) -> usize {
        self.weight_bytes() + self.work_bytes()
    }

    /// The bytes of the weights, which the engines of [`Engine::another`] share.
    pub fn weight_bytes(&self) -> usize {
        self.voice.model.weight_bytes()
    }

    /// The bytes of the work space of this engine.
    pub fn work_bytes(&self) -> usize {
        self.scratch.bytes()
    }

    /// Chooses the inverse DFT: a matrix product, as ONNX Runtime does (`true`), or an FFT
    /// (`false`, the default). For tests.
    #[doc(hidden)]
    pub fn set_parity(&mut self, parity: bool) {
        let voice = Arc::get_mut(&mut self.voice).expect("the only engine of its weights");
        voice.model.set_parity(parity);
    }

    fn check<'a>(&self, ids: &[u32], o: &Options<'a>) -> Result<Call<'a>, Error> {
        if ids.is_empty() {
            return Err(Error::new("no tokens"));
        }
        if ids.len() > MAX_TOKENS {
            return Err(Error::new(format!(
                "too many tokens: {}; the limit is {MAX_TOKENS}",
                ids.len()
            )));
        }
        let vocab = self.voice.model.vocab;
        if let Some((i, id)) = ids.iter().enumerate().find(|&(_, &id)| id as usize >= vocab) {
            return Err(Error::new(format!(
                "token id {id} (at {i}) is out of range: the ids are below {vocab}"
            )));
        }
        let voice = o.voice.unwrap_or(0) as usize;
        if voice >= self.voice.model.voices {
            return Err(Error::new(format!(
                "no voice {voice}: the voices are below {}",
                self.voice.model.voices
            )));
        }
        if let Some(d) = o.durations {
            if d.len() != ids.len() {
                return Err(Error::new(format!("{} durations for {} tokens", d.len(), ids.len())));
            }
            frame_count(d)?;
        }
        Ok(Call { voice, given: o.durations })
    }

    /// The frames of each token, without the audio. The slice is the engine's buffer, or the
    /// durations the caller passed in. It allocates only for a text that is longer than
    /// those before.
    pub fn durations<'a>(&'a mut self, ids: &[u32], o: &Options<'a>) -> Result<&'a [u32], Error> {
        let call = self.check(ids, o)?;
        self.voice.model.encode(ids, call.voice, &mut self.scratch);
        if let Some(given) = call.given {
            return Ok(given);
        }
        let n = ids.len();
        let model = &self.voice.model;
        let scratch = &mut self.scratch;
        model.durations(&scratch.logits[..n], &mut scratch.duration_out[..n]);
        Ok(&scratch.duration_out[..n])
    }

    /// The audio and the frames of each token, before the equalizer of the voice ([`Engine::equalize`]).
    pub fn speak(&mut self, ids: &[u32], o: &Options) -> Result<Speech, Error> {
        let call = self.check(ids, o)?;
        self.voice.model.encode(ids, call.voice, &mut self.scratch);
        let n = ids.len();
        let durations = if let Some(given) = call.given {
            given.to_vec()
        } else {
            let model = &self.voice.model;
            let scratch = &mut self.scratch;
            model.durations(&scratch.logits[..n], &mut scratch.duration_out[..n]);
            scratch.duration_out[..n].to_vec()
        };
        let frames = frame_count(&durations)?;
        if frames == 0 {
            return Err(Error::new("the utterance has no frames"));
        }
        let audio = self.voice.model.audio(ids, &durations, call.voice, &mut self.scratch);
        Ok(Speech { audio, durations })
    }

    /// Applies the equalizer of the voice (`eq` of the model's settings) to `samples`, the whole speech of a
    /// sentence. It is the last step of a sentence, after the cut to its sound. It does not change the length of a
    /// sentence or the times of its words. A model with no equalizer changes no sample.
    pub fn equalize(&self, samples: &mut [f32]) {
        if let Some(eq) = &self.voice.settings.eq {
            eq.apply(samples);
        }
    }

    /// The spectrum that the model asks for in `speech`, the last call of [`Engine::speak`]: for
    /// each frame, the log magnitude, the phase and the log magnitude of the noise of each bin. For
    /// tests: its levels do not depend on the phase, and those of the audio do.
    pub fn spectrum(&self, speech: &Speech) -> Vec<f32> {
        self.voice.model.trunk(speech.audio.len() / HOP, &self.scratch).to_vec()
    }

    /// The encoder output and the duration logits, for tests that compare the engine with ONNX
    /// Runtime stage by stage.
    pub fn encode(&mut self, ids: &[u32], o: &Options) -> Result<Encoding, Error> {
        let call = self.check(ids, o)?;
        self.voice.model.encode(ids, call.voice, &mut self.scratch);
        Ok(Encoding {
            encoder: self.scratch.hidden[..ids.len() * CHANNELS].to_vec(),
            logits: self.scratch.logits[..ids.len()].to_vec(),
        })
    }
}

/// The sum of the durations, if it is at most [`MAX_FRAMES`].
fn frame_count(durations: &[u32]) -> Result<usize, Error> {
    let total = durations.iter().map(|&d| d as u64).sum::<u64>();
    if total > MAX_FRAMES as u64 {
        return Err(Error::new(format!("too many frames: {total}; the limit is {MAX_FRAMES}")));
    }
    Ok(total as usize)
}
