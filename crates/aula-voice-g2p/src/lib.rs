//! The front ends of the narrator: text to phonemes.
//!
//! - `neural`: the neural G2P of aula-voice for English and Brazilian Portuguese. One pass of a small
//!   transformer gives the phonemes, with no dictionary, no tagger and no eSpeak NG. The model of
//!   each language is a file of the asset host.
//! - `espeak`: misaki's `EspeakG2P` for Spanish, over eSpeak NG.
//! - `spoken`: numbers, amounts, dates and symbols as words, for each language.
//!
//! It is a separate crate because the front end of the narrator is a different job from the
//! model: it has its own references (aula-voice and misaki) and its own parity tests. eSpeak
//! NG is not in this crate. The caller gives it, so this crate stays plain Rust, and eSpeak NG stays
//! a separate component.

pub mod espeak;
pub mod neural;
pub mod numbers;
pub mod spoken;

pub use espeak::Espeak;
