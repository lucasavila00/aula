//! The phonemes of a text, as the narrator of a language reads it.

use aula_diagnostic::Diagnostic;
use aula_script::narration;
use aula_voice_g2p::neural::{Doubt, NeuralG2p, Reading, clean, has_words};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;
use serde::Serialize;
use ts_rs::TS;

use crate::lexicon::FrontEnd;

/// The neural G2P of one language.
pub trait G2p {
    /// The phonemes of `text`, and the words whose phonemes can be wrong.
    ///
    /// # Errors
    ///
    /// There is no model, or a sentence is too long for it.
    fn read(&mut self, text: &str) -> Result<Reading, Diagnostic>;
}

impl G2p for NeuralG2p {
    fn read(&mut self, text: &str) -> Result<Reading, Diagnostic> {
        NeuralG2p::read(self, text)
            .map_err(|message| Diagnostic::error(message).code("g2p-read-error"))
    }
}

/// The front end of a language with its neural G2P: it reads a text.
pub struct Reader<'a> {
    /// The rules of the language.
    pub front_end: FrontEnd,
    /// The model of the language.
    pub g2p: &'a mut dyn G2p,
}

impl Reader<'_> {
    /// The reading of `text`: the rules of the language, then the G2P. A text with no letter and no digit has only its
    /// marks: the model can give a sound for it.
    pub fn read(&mut self, text: &str) -> Result<Reading, Diagnostic> {
        let text = crate::lexicon::say(text, self.front_end);
        if has_words(&text) {
            return self.g2p.read(&text);
        }
        let mut marks = clean(&text);
        marks.retain(|c| self.front_end.symbols().has(c));
        Ok(Reading { phonemes: marks, guesses: Vec::new() })
    }

    /// The phonemes of `text`.
    pub fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
        Ok(self.read(text)?.phonemes)
    }

    /// The words of `text` that the G2P guesses, each use.
    pub fn guesses(&mut self, text: &str) -> Result<Vec<UnclearWord>, Diagnostic> {
        Ok(guesses(self.read(text)?).collect())
    }
}

/// The words that the G2P guesses in `reading`.
pub(crate) fn guesses(reading: Reading) -> impl Iterator<Item = UnclearWord> {
    reading.guesses.into_iter().map(|guess| UnclearWord {
        word: guess.word,
        kind: match guess.doubt {
            Doubt::New => UnclearKind::Unknown,
            Doubt::Unsure => UnclearKind::Unsure,
        },
        reading: None,
    })
}

/// Why the reading of a word is not clear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum UnclearKind {
    /// It has two readings, and the context decides. aula gives it one.
    Ambiguous,
    /// The G2P does not know it, and guesses.
    Unknown,
    /// The G2P is not sure of it.
    Unsure,
    /// It has a digit or a sign that no rule of aula reads.
    Unread,
}

/// A word whose reading is not clear.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, TS)]
pub struct UnclearWord {
    /// The word.
    pub word: String,
    /// Why it is not clear.
    pub kind: UnclearKind,
    /// The reading that aula gives it, in words.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub reading: Option<String>,
}

/// The error of a G2P of `front_end` whose model writes the symbols `writes`: a reading cannot use one of them
/// ([`FrontEnd::symbols`]).
pub fn check_symbols(front_end: FrontEnd, writes: &[String]) -> Result<(), Diagnostic> {
    let symbols = front_end.symbols();
    let other: String = writes.iter().map(|s| symbols.other(s)).collect();
    if other.is_empty() {
        return Ok(());
    }
    let message = format!("the G2P model writes other symbols than the engine: {other:?}");
    Err(Diagnostic::error(message).code("g2p-load-error"))
}

impl FrontEnd {
    /// The text that a voice that reads text speaks for each word: the words of the spoken step
    /// of this front end's language (#1541).
    #[must_use]
    pub fn plain(self, words: &[String]) -> Vec<String> {
        crate::lexicon::plain(words, self)
    }

    /// Each sentence of `words` longer than the limit, counted in each word's `plain` text with
    /// the spoken step of this front end already said as words in it (the conversion is this
    /// front end's, as [`FrontEnd::plain`] gives it for a cue).
    #[must_use]
    pub fn too_long(self, words: &[&str], plain: &[String]) -> Vec<crate::sentences::LongSentence> {
        crate::sentences::too_long(words, &self.plain(plain))
    }

    /// The characters a second of this front end's aula-voice estimate, when it has a measure of
    /// its own: Portuguese (`narration::PT_CHARS_PER_SECOND`) and Spanish
    /// (`narration::ES_CHARS_PER_SECOND`), each measured on the paragraphs of its fixture. None
    /// keeps the estimate's own rate (`narration::estimate`): British.
    #[must_use]
    pub fn chars_per_second(self) -> Option<f64> {
        match self {
            FrontEnd::Portuguese => Some(narration::PT_CHARS_PER_SECOND),
            FrontEnd::Spanish => Some(narration::ES_CHARS_PER_SECOND),
            FrontEnd::British => None,
        }
    }
}

/// The error of a sentence that is too long for a voice: `words` starts with the words of the
/// sentence as written, `length` is what it has and `limit` the most it can have.
#[must_use]
pub fn sentence_too_long(words: &[&str], length: &str, limit: &str) -> Diagnostic {
    let quote = words[..words.len().min(8)].join(" ");
    let more = if words.len() > 8 { "…" } else { "" };
    Diagnostic::error(format!(
        "this sentence is too long to narrate: \"{quote}{more}\" has {length}; a sentence has at most {limit}"
    ))
    .code("sentence-too-long")
    .hint("write it as two sentences: a voice speaks each sentence in one piece")
}

/// The error of the sentence `words` (as written) with `count` phonemes: more than one call of the
/// model takes ([`MAX_CALL_PHONEMES`]).
#[must_use]
pub fn too_many_phonemes(words: &[&str], count: usize) -> Diagnostic {
    let limit = format!("{MAX_CALL_PHONEMES} sounds and marks");
    sentence_too_long(words, &format!("{count} sounds and marks"), &limit)
}
