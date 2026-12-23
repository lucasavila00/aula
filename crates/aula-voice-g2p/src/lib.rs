//! The front ends of the narrator: text to phonemes.
//!
//! - `neural`: the neural G2P of aula-voice for English, Brazilian Portuguese and Spanish. One pass of a small
//!   transformer gives the phonemes, with no dictionary and no tagger. The model of
//!   each language is a file of the asset host.
//! - `spoken`: numbers, amounts, dates and symbols as words, for each language.
//!
//! It is a separate crate because the front end of the narrator is a different job from the
//! model: it has its own reference (the Python model of aula-voice) and its own parity tests.

pub mod neural;
pub mod numbers;
pub mod spoken;
