//! The phonemes of a text, as the narrator of a language reads it.

use aula_diagnostic::{Diagnostic, plural};
use aula_spoken::ipa;
use aula_voice_g2p::neural::{NeuralG2p, Reading, TooLarge, clean, has_words};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;

use crate::lexicon::FrontEnd;

/// The neural G2P of one language.
pub trait G2p {
    /// The phonemes of `text`, and the words whose phonemes can be wrong.
    ///
    /// # Errors
    ///
    /// A sentence is too long for the model.
    fn read(&mut self, text: &str) -> Result<Reading, TooLarge>;
}

impl G2p for NeuralG2p {
    fn read(&mut self, text: &str) -> Result<Reading, TooLarge> {
        NeuralG2p::read(self, text)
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
        let written = text;
        let text = crate::lexicon::say(text, self.front_end)?;
        if has_words(&text) {
            let more = format!("more than {MAX_CALL_PHONEMES}");
            return self.g2p.read(&text).map_err(|TooLarge| sentence_too_long(written, &more));
        }
        let language = self.front_end.language();
        let mut marks = clean(&text);
        // A hyphen is only between two words.
        marks.retain(|c| c != '-' && ipa::is_mark(language, c));
        let words = marks.chars().map(|_| 0).collect();
        Ok(Reading { phonemes: marks, words, ..Reading::default() })
    }

    /// The phonemes of `text`.
    pub fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
        Ok(self.read(text)?.phonemes)
    }
}

/// The error of a G2P of `front_end` whose model writes the symbols `writes`: a reading cannot use one of them
/// (`aula_spoken::ipa`).
pub fn check_symbols(front_end: FrontEnd, writes: &[String]) -> Result<(), Diagnostic> {
    let language = front_end.language();
    let other: Vec<&String> = writes.iter().filter(|s| !ipa::has_symbol(language, s)).collect();
    if other.is_empty() {
        return Ok(());
    }
    let message = format!("the G2P model writes other symbols than the engine: {other:?}");
    Err(Diagnostic::error(message).code("g2p-load-error"))
}

/// The error of the sentence `text`, with its readings, that has `count` phonemes: more than one call of the model takes
/// ([`MAX_CALL_PHONEMES`]). An author counts words, so it has their number too.
pub(crate) fn sentence_too_long(text: &str, count: &str) -> Diagnostic {
    let text = crate::lexicon::written_words(text);
    let words = aula_timing::words(&text);
    let quote = words[..words.len().min(8)].join(" ");
    let more = if words.len() > 8 { "…" } else { "" };
    let said = words.iter().filter(|word| word.contains(char::is_alphanumeric)).count();
    let said = plural(said, "word", "words");
    Diagnostic::error(format!(
        "this sentence is too long to narrate: \"{quote}{more}\" has {count} sounds and marks in {said}; a sentence has at most {MAX_CALL_PHONEMES} sounds and marks"
    ))
    .code("sentence-too-long")
    .hint("write it as two sentences: a voice speaks each sentence in one piece")
}
