//! The phonemes of a text, as the narrator of a language reads it.

use aula_diagnostic::{Diagnostic, count, plural};
use aula_voice_g2p::capital::{TextKind, TwoReadings};
use aula_voice_g2p::ipa;
use aula_voice_g2p::neural::{Given, NeuralG2p, SentenceTooLarge, TextReading};
use aula_voice_tts::tokens::MAX_CALL_PHONEMES;

use crate::lexicon::FrontEnd;

/// The neural G2P of one language.
pub(crate) trait G2p {
    /// The phonemes of `text`, whose words `given` have their phonemes, and the words whose phonemes can be wrong.
    ///
    /// # Errors
    ///
    /// A sentence is too long for the model.
    fn read(&mut self, text: &str, given: &[Given]) -> Result<TextReading, SentenceTooLarge>;

    /// The words of `text`, a sentence or a title as `kind` says, whose capital letter hides which word each one is. `given` is as in [`Self::read`].
    ///
    /// # Errors
    ///
    /// As [`Self::read`].
    fn hidden_words(
        &mut self,
        text: &str,
        given: &[Given],
        kind: TextKind,
    ) -> Result<Vec<TwoReadings>, SentenceTooLarge>;
}

impl G2p for NeuralG2p {
    fn read(&mut self, text: &str, given: &[Given]) -> Result<TextReading, SentenceTooLarge> {
        NeuralG2p::read(self, text, given)
    }

    fn hidden_words(
        &mut self,
        text: &str,
        given: &[Given],
        kind: TextKind,
    ) -> Result<Vec<TwoReadings>, SentenceTooLarge> {
        NeuralG2p::hidden_words(self, text, given, kind)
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
        let written = text;
        let (text, given) = crate::lexicon::say(text, self.front_end)?;
        self.g2p.read(&text, &given).map_err(|SentenceTooLarge| sentence_too_long(written, &most()))
    }

    /// The reading of `text`, a sentence or a title as `kind` says, and its words whose capital letter hides which word each one is.
    ///
    /// # Errors
    ///
    /// As [`Self::read`].
    pub(crate) fn check(
        &mut self,
        text: &str,
        kind: TextKind,
    ) -> Result<(TextReading, Vec<TwoReadings>), Diagnostic> {
        let (words, given) = crate::lexicon::say(text, self.front_end)?;
        let reading = self.g2p.read(&words, &given);
        let checked =
            reading.and_then(|one| Ok((one, self.g2p.hidden_words(&words, &given, kind)?)));
        checked.map_err(|SentenceTooLarge| sentence_too_long(text, &most()))
    }

    /// The phonemes of each of `words`, the written words of a sentence, when the G2P reads it alone.
    pub(crate) fn each_word(&mut self, words: &[String]) -> Result<Vec<String>, Diagnostic> {
        let read = |(text, given): (String, Vec<Given>)| {
            let reading = self.g2p.read(&text, &given);
            reading
                .map(|one| one.phonemes)
                .map_err(|SentenceTooLarge| sentence_too_long(&text, &most()))
        };
        crate::lexicon::say_each(words, self.front_end)?.into_iter().map(read).collect()
    }

    /// The standard IPA of the words `text`, which the G2P reads alone. `None`: they are not clear alone.
    pub(crate) fn sounds(&mut self, text: &str) -> Option<String> {
        let phonemes = self.phonemes(text).ok()?;
        Some(ipa::standard(self.front_end.language(), &phonemes))
    }

    /// The standard IPA of `word`, which is also a short form: the letters as a word. `None`: it is too long for the model.
    pub(crate) fn letters(&mut self, word: &str) -> Option<String> {
        crate::lexicon::known(word, self.front_end).or_else(|| {
            let reading = self.g2p.read(word, &[]).ok()?;
            Some(ipa::standard(self.front_end.language(), &reading.phonemes))
        })
    }

    /// The phonemes of `text`.
    pub(crate) fn phonemes(&mut self, text: &str) -> Result<String, Diagnostic> {
        Ok(self.read(text)?.phonemes)
    }
}

/// The number of sounds of a sentence that is too long for the model.
fn most() -> String {
    format!("more than {}", count(MAX_CALL_PHONEMES))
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

/// The error of the sentence `text`, with its readings, that has `sounds` phonemes: more than one call of the model takes
/// ([`MAX_CALL_PHONEMES`]). An author counts words, so it has their number too.
pub(crate) fn sentence_too_long(text: &str, sounds: &str) -> Diagnostic {
    let text = crate::lexicon::written_words(text);
    let words = aula_timing::words(&text);
    let quote = words[..words.len().min(8)].join(" ");
    let more = if words.len() > 8 { "…" } else { "" };
    let said = words.iter().filter(|word| word.contains(char::is_alphanumeric)).count();
    let said = plural(said, "word", "words");
    Diagnostic::error(format!(
        "this sentence is too long to narrate: \"{quote}{more}\" has {sounds} sounds and marks in {said}; a sentence has at most {} sounds and marks",
        count(MAX_CALL_PHONEMES)
    ))
    .code("sentence-too-long")
    .hint("write it as two sentences: a voice speaks each sentence in one piece")
}
