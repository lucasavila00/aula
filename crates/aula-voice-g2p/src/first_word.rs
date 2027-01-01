//! The first word of a sentence, when its capital letter hides which word it is: "Lee" in "Lee llegó tarde." is a name, and
//! "Lee" in "Lee la página." is the verb.
//!
//! Inside a sentence, a capital letter says that a word is a name. The first word of a sentence always has one, so there it
//! says nothing. No list has these words: the model reads the sentence again with one word before it ([`before`]), and the
//! sounds of the first word tell.
//!
//! | Sounds of "Lee" in | |
//! | --- | --- |
//! | `Lee llegó tarde.` | `lˈee`: what a voice says |
//! | `Ayer Lee llegó tarde.` | `lˈi`: the name |
//! | `Ayer lee llegó tarde.` | `lˈee`: the word that is not a name |
//!
//! The word has two readings when the name sounds different from the other two. The third text tells the capital letter from
//! the grammar: the word before "Jogo" in Portuguese, or before "Read" in English, can change a noun into a verb, and then it
//! changes the word with a small letter too.

use aula_text_to_words::Language;

use crate::neural::{Given, NeuralG2p, SentenceTooLarge, TextReading};

/// The words of the sentence that the model reads again. The ones after them never changed the answer: with five words or
/// more, it was the same as with the whole sentence for 3,485 sentences of the three languages. They take most of the time.
const WORDS: usize = 5;

/// The word before the sentence: the only part of the check that a language has for itself.
fn before(language: Language) -> &'static str {
    match language {
        Language::English => "Yesterday",
        Language::Portuguese => "Ontem",
        Language::Spanish => "Ayer",
    }
}

/// A first word with two readings.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TwoReadings {
    /// The word, as the text has it. A word with a hyphen is one word.
    pub word: String,
    /// Its phonemes as the first word of the sentence, which `read` gives.
    pub first: String,
    /// Its phonemes as a name.
    pub name: String,
}

/// True when the capital letter of `word` can be only that of the start of the sentence: the word has no other one, and it
/// has a second letter. A capital letter alone is the name of the letter, so "A" is always another word inside a sentence.
fn has_only_first_capital(word: &str) -> bool {
    let mut letters = word.chars();
    let capital = letters.next().is_some_and(char::is_uppercase);
    capital
        && letters.clone().next().is_some()
        && !letters.any(|c| c.is_uppercase() || c.is_numeric())
}

/// The phonemes of the word of `reading` whose first part is the part `first` of its text. It has `parts` parts: "Read-only"
/// has three, with its hyphen.
fn phonemes(reading: &TextReading, first: usize, parts: usize) -> String {
    let of = |part: usize| -> String {
        let all = reading.phonemes.chars().zip(&reading.words);
        all.filter(|(_, word)| **word as usize == part + 1).map(|(sound, _)| sound).collect()
    };
    // A hyphen is a part with no sound.
    (first..first + parts).step_by(2).map(of).collect::<Vec<_>>().join(" ")
}

/// True when the two have the same sounds. Another stress is not another reading: "las" and "lˈas".
fn same(one: &str, other: &str) -> bool {
    let sounds = |text: &str| text.replace(['ˈ', 'ˌ'], "");
    sounds(one) == sounds(other)
}

/// `word` with a small first letter.
fn small(word: &str) -> String {
    let mut letters = word.chars();
    letters.next().map(|c| c.to_lowercase().chain(letters).collect()).unwrap_or_default()
}

/// The end of the word at the start of `text`: letters, with an apostrophe or a hyphen between two of them.
fn word_end(text: &str) -> usize {
    let outside = |(at, c): (usize, char)| {
        let joins = matches!(c, '\'' | '’' | '-')
            && text[at + c.len_utf8()..].starts_with(char::is_alphanumeric);
        !(c.is_alphanumeric() || joins)
    };
    text.char_indices().find(|one| outside(*one)).map_or(text.len(), |(at, _)| at)
}

impl NeuralG2p {
    /// The first word of the sentence `text` when it has two readings. `given` is as in [`Self::read`]: a word of it has one
    /// reading. It is only for a check: `read` does not change.
    ///
    /// A sentence of one word is not checked: no other word says what it is ("No." alone is also the short form of
    /// "número").
    ///
    /// # Errors
    ///
    /// Those of [`Self::read`].
    pub fn first_word(
        &mut self,
        text: &str,
        given: &[Given],
    ) -> Result<Option<TwoReadings>, SentenceTooLarge> {
        let Some(start) = text.find(char::is_alphanumeric) else { return Ok(None) };
        let end = start + word_end(&text[start..]);
        let word = &text[start..end];
        if !has_only_first_capital(word)
            || !text[end..].contains(char::is_alphanumeric)
            || given.first().is_some_and(|one| one.written.start < end)
        {
            return Ok(None);
        }
        let reading = self.read(text, given)?;
        let place = reading.text.split(' ').position(|part| part.contains(char::is_alphanumeric));
        let Some(place) = place else { return Ok(None) };
        let parts = 2 * word.split('-').count() - 1;
        let first = phonemes(&reading, place, parts);
        let mut spaces = text[end..].match_indices(' ').map(|(at, _)| end + at);
        let cut = spaces.nth(WORDS - 1).unwrap_or(text.len());
        let given = given.iter().take_while(|one| one.written.end <= cut);
        let before = before(self.language());
        let mut after = |word: &str| {
            // No mark is between the two: after a mark such as "¿", the model reads the start of a sentence again.
            let start = format!("{before} {word}");
            let moved = |at: usize| at - end + start.len();
            let of = |one: &Given| Given {
                written: moved(one.written.start)..moved(one.written.end),
                phonemes: one.phonemes.clone(),
            };
            let given: Vec<Given> = given.clone().map(of).collect();
            let reading = self.read(&format!("{start}{}", &text[end..cut]), &given)?;
            Ok(phonemes(&reading, 1, parts))
        };
        let name = after(word)?;
        if same(&first, &name) || same(&after(&small(word))?, &name) {
            return Ok(None);
        }
        Ok(Some(TwoReadings { word: word.to_owned(), first, name }))
    }
}
