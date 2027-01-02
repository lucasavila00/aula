//! # What it is
//!
//! A voice model: from phonemes to the samples of a sentence, with the length of each phoneme. It runs the models of
//! [aula-voice](https://github.com/lucasavila00/aula-voice), as `piper` runs those of VITS.
//!
//! aula must give the same bytes on every run, and the same lengths and nearly the same audio in WebAssembly (a page) and in
//! native code (the `aula` program). A general runtime does not promise that, so this engine is plain Rust with its own math.
//!
//! It is one crate because the page and the native programs speak with it. The page must not get the model that reads text, and
//! the module that draws a video must not get the voice.
//!
//! # What it refuses
//!
//! - **The sound of a word that the caller gives.** The model reads phonemes, so a list of words belongs to
//!   `aula-narration`.
//! - **The name of a voice.** A voice is the bytes of a weight file.
//!
//! Its API has no file, no clock and no thread: a call runs on the thread of the caller. Only a loop of `aula-kernels` can split,
//! in the module of a page with threads.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `Engine`: `new`, `another`, `rate`, `durations`, `speak`, `equalize` | The model of a voice and its work space. `another` has the same weights in memory, for another thread | `InferenceSession` of ONNX Runtime |
//! | `tokens::Tokens` | The input of a call: the ids of some phonemes with the pads, and the place that each one came from | The tokenizer of Kokoro |
//! | `SpeechOptions`, `Speech`, `EngineError` | The words of the sentence and the given lengths; the samples and the lengths; what is wrong with an input or a file | |
//! | `G2p`, `Engine::check_g2p` | Which phonemes the model learned. Those of another text model are an error | |
//! | `SampleRate` | The sample rate of a model: 24 or 48 kHz | |
//! | `tokens::is_sound`, `is_stress`, `is_nasal`, `MAX_CALL_PHONEMES` | What each phoneme is, and how many of them a call takes | |
//! | `warp`, `WARP_RATE` | The place of each word in the sound of a voice that gives no lengths, from the sound of a voice of aula | `librosa.sequence.dtw` |
//! | `weight_file` | The weight file of a release of aula-voice | |
//!
//! With the feature `test-support`, `synthetic_weight_file` makes a small model with random weights, and `Engine::spectrum`
//! gives the numbers before the last transform.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Turn a text into phonemes | `aula-voice-g2p` |
//! | Cut the silence at the ends of a sentence | `aula-script` |
//! | Read a sentence from a text to its speech, with the pauses and the time of each word | `aula-narration` |
//! | Say which voices aula has, and where their files are | `aula-voices` |
//! | The loops on the numbers, and the reader of safetensors | `aula-kernels` |
//!
//! # The parts of a model
//!
//! | Part | What it does | Where |
//! | --- | --- | --- |
//! | The two networks | They start from noise. One gives the lengths of the tokens, and one the pitch, the voicing and the energy of the frames. The noise is a function of the tokens, so the same text always gives the same bytes. The noise of a frame is that of its token and its place in the token, so a small change of one length does not change the melody of the rest | `src/flow.rs` |
//! | The levels of the highs (`high_levels`), and the pulses (`pops`) | A model can sample how strong the highs of its voiced frames are, and can put a sharp pulse in each period of the pitch, as a real voice has | `src/model.rs` |
//! | The language model (`text_states`) | A model can have one. It reads the text of the sentence, and the two networks get what it knows of the word of each token | `src/meaning.rs` |
//! | The equalizer (`eq`) | A model can have one. `speak` applies its filters of the voiced frames, and `equalize` the others as the last step of a sentence | `src/eq.rs` |
//!
//! The names in parentheses are keys of the `student_config` of a model.

mod config;
mod engine;
mod eq;
mod fft;
mod flow;
mod kernels;
mod meaning;
mod model;
mod musl;
mod rate;
mod tables;
#[cfg(test)]
mod tests;
pub mod tokens;
mod warp;
mod weights;

pub use config::G2p;
pub use engine::{Engine, EngineError, Speech, SpeechOptions};
pub use rate::SampleRate;
pub use warp::{WARP_RATE, warp};
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub use weights::synthetic_weight_file;
pub use weights::weight_file;
