//! The phonemes of a text, as the narrator of a language reads it.

use aula_diagnostic::{Diagnostic, plural};
use aula_voice_g2p::ipa;
use aula_voice_g2p::neural::{Given, NeuralG2p, SentenceTooLarge, TextReading};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;

use crate::lexicon::{ForG2p, FrontEnd};

/// The neural G2P of one language.
pub(crate) trait G2p {
    /// The phonemes of `text`, whose words `given` have their phonemes, and the words whose phonemes can be wrong.
    ///
    /// # Errors
    ///
    /// A sentence is too long for the model.
    fn read(&mut self, text: &str, given: &[Given]) -> Result<TextReading, SentenceTooLarge>;
}

impl G2p for NeuralG2p {
    fn read(&mut self, text: &str, given: &[Given]) -> Result<TextReading, SentenceTooLarge> {
        NeuralG2p::read(self, text, given)
    }
}

/// The front end of a language with its neural G2P: it reads a text.
pub(crate) struct Reader<'a> {
    /// The rules of the language.
    pub(crate) front_end: FrontEnd,
    /// The model of the language.
    pub(crate) g2p: &'a mut dyn G2p,
}

impl Reader<'_> {
    /// The reading of `text`: the rules of the language, then the G2P.
    ///
    /// # Errors
    ///
    /// A reading of the text is not right, or a sentence is too long for the model.
    pub(crate) fn read(&mut self, text: &str) -> Result<TextReading, Diagnostic> {
        Ok(self.say_and_read(text)?.1)
    }

    /// The words of `text` as they are said, and their reading.
    ///
    /// # Errors
    ///
    /// As [`Self::read`].
    pub(crate) fn say_and_read(&mut self, text: &str) -> Result<(ForG2p, TextReading), Diagnostic> {
        let said = crate::lexicon::say(text, self.front_end)?;
        let reading = self.g2p.read(&said.0, &said.1);
        let reading = reading.map_err(|SentenceTooLarge| sentence_too_long(text, &most()))?;
        Ok((said, reading))
    }

    /// The reading of `words`, the words of a text as they are said. `given` are those that have their phonemes.
    ///
    /// # Errors
    ///
    /// A sentence is too long for the model.
    pub(crate) fn read_words(
        &mut self,
        words: &str,
        given: &[Given],
    ) -> Result<TextReading, Diagnostic> {
        let reading = self.g2p.read(words, given);
        reading.map_err(|SentenceTooLarge| sentence_too_long(words, &most()))
    }

    /// The phonemes of each of `words`, the written words of a sentence, when the G2P reads it alone.
    pub(crate) fn each_word(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic> {
        let said = crate::lexicon::say_each(words, self.front_end)?;
        let read = |(text, given): (String, Vec<Given>)| {
            self.read_words(&text, &given).map(|one| one.phonemes)
        };
        said.into_iter().map(read).collect()
    }

    /// The phonemes of `text`.
    pub(crate) fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
        Ok(self.read(text)?.phonemes)
    }
}

/// The number of sounds of a sentence that is too long for the model.
fn most() -> String {
    format!("more than {MAX_CALL_PHONEMES}")
}

/// The error of a G2P of `front_end` whose model writes the symbols `writes`: a reading cannot use one of them
/// (`aula_voice_g2p::ipa`).
pub(crate) fn check_symbols(front_end: FrontEnd, writes: &[String]) -> Result<(), Diagnostic> {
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
