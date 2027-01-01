//! # What it is
//!
//! A grapheme-to-phoneme model (G2P): it turns a text into the phonemes that a voice speaks, in British English, Brazilian
//! Portuguese and Spanish. It runs the models of [aula-voice](https://github.com/lucasavila00/aula-voice), as `espeak-ng` runs
//! its rules. It knows the words of a text and the symbols of the International Phonetic Alphabet (IPA).
//!
//! It is one crate because the training of aula-voice prepares its texts with it, and must not build a voice for this. The page
//! of a video gets the phonemes from the build, so it must not get this model.
//!
//! # What it refuses
//!
//! - **The reading of a word that a product or an author gives.** A word list looks right here, but it needs no model. The
//!   caller gives the place of such a word in the text with its phonemes: `neural::Given`.
//! - **A normal dependency that only aula needs.** Another repository builds this crate.
//!
//! Its API has no voice, no sample, no time and no file: the caller gives the bytes of a model.
//!
//! # What it exports
//!
//! | Concept | Why it is here | The same in |
//! | --- | --- | --- |
//! | `neural::NeuralG2p` | The model of one language: `read` gives the phonemes of a text | `phonemize` of `phonemizer` |
//! | `neural::TextReading`, with `neural::Guess` and `neural::Doubt` | The phonemes, the word that gave each one, and the words that can be wrong | |
//! | `neural::Given` | The phonemes that the caller has for a part of the text | |
//! | `capital::TwoReadings` | A word whose capital letter hides if it is a name. `NeuralG2p::hidden_words` finds them, and the caller warns the author | |
//! | `capital::TextKind` | A sentence or a title: in a title, each word can have a capital letter | |
//! | `neural::SentenceTooLarge` | A sentence that is too long for the work space of the model | |
//! | `neural::input` | A sentence as the model gets it. The training of aula-voice reads its sentences here, so it learns from what aula gives. A text with a form that has more than one meaning is an error | |
//! | `neural::clean` | One way to write each mark. A `neural::Guess` has its word in this form | |
//! | `ipa::symbols` | A standard IPA text as the symbols of the model: the stress mark goes before the vowel | |
//! | `ipa::standard` | The other direction: the symbols of the model as standard IPA, for an author to read and to copy | |
//! | `ipa::has_symbol` | Whether a symbol is one of the language. A model with another one is not for this table | |
//!
//! With the feature `test-support`, `parity` has the texts of the parity tests with the phonemes of the Python model, and
//! `NeuralG2p::inference` runs the model alone.
//!
//! # What it does not do
//!
//! | Work | Who does it |
//! | --- | --- |
//! | Write a number, a date or a sign as words | `aula-text-to-words`: the models learned from its words |
//! | Say the words of aula and of a project in another way, and tell the author which word is not clear | `aula-narration` |
//! | Make sound from the phonemes | `aula-voice-tts` |
//! | The loops of the transformer, and the reader of the model file | `aula-kernels` |

pub mod capital;
pub mod ipa;
pub mod neural;

/// The rows of the parity tests: a text, a tab, and the phonemes that the Python model of aula-voice gives it.
#[cfg(feature = "test-support")]
pub mod parity {
    /// The rows of English.
    pub const ENGLISH: &str = include_str!("../tests/data/neural_en.tsv");
    /// The rows of Brazilian Portuguese.
    pub const PORTUGUESE: &str = include_str!("../tests/data/neural_pt.tsv");
    /// The rows of Spanish.
    pub const SPANISH: &str = include_str!("../tests/data/neural_es.tsv");
}
