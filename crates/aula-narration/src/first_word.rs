//! The first word of a sentence, when its capital letter hides which word it is: "Lee" in "Lee llegó tarde." is a name, and
//! "Lee" in "Lee la página." is the verb ([ADR 60](../../../docs/adr/60-the-author-picks-the-words.md)).
//!
//! Inside a sentence, a capital letter says that a word is a name. The first word of a sentence always has one, so there it
//! says nothing. No list has these words: the G2P reads the sentence again with one word before it ([`before`]), and the
//! sounds of the first word tell.
//!
//! | Sounds of "Lee" in | |
//! | --- | --- |
//! | `Lee llegó tarde.` | `lˈee`: what the voice says |
//! | `Ayer Lee llegó tarde.` | `lˈi`: the name |
//! | `Ayer lee llegó tarde.` | `lˈee`: the word that is not a name |
//!
//! The word has two readings when the name sounds different from the other two. The third text tells the capital letter from
//! the grammar: the word before "Jogo" in Portuguese, or before "Read" in English, can change a noun into a verb, and then it
//! changes the word with a small letter too.
//!
//! These are for the check alone. They never change what a voice says.

use aula_diagnostic::Diagnostic;
use aula_text_to_words::Language;
use aula_timing::has_inline_form;
use aula_voice_g2p::neural::{Given, TextReading};

use crate::lexicon::{self, ForG2p};
use crate::text::Reader;

/// The words of the sentence that the G2P reads again. The ones after them never changed the answer: with five words or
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
pub(crate) struct TwoReadings {
    /// The word as it is written, with no marks around it.
    word: String,
    /// Its sounds as the first word, and as a name.
    sounds: [String; 2],
}

impl TwoReadings {
    /// True when `part`, a word of the text of the G2P, is a part of the word.
    pub(crate) fn has(&self, part: &str) -> bool {
        self.word.replace('’', "'").split('-').any(|one| one == part)
    }

    /// Its error. The author can copy each reading into `ipa`.
    pub(crate) fn error(&self) -> Diagnostic {
        let Self { word, sounds: [first, name] } = self;
        Diagnostic::error(format!(
            "{word:?} has two readings at the start of a sentence: \"{first}\" or \"{name}\""
        ))
        .code("say-two-readings")
        .hint(format!(
            "choose one with pronounce({word:?}, {{ ipa: \"…\" }}) or in the video lexicon, or write the sentence so that it does not start with {word:?}"
        ))
    }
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

/// The sounds of the word of `reading` whose first part is the part `first` of its text. It has `parts` parts: "Read-only" has
/// three, with its hyphen.
fn sounds(reading: &TextReading, first: usize, parts: usize) -> String {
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

/// The first word of `sentence`, the written words of a sentence, when it has two readings. `said` is the sentence as the
/// G2P got it, and `reading` what it read.
///
/// A word with a reading of the author or of aula's lexicon has one reading. A sentence of one word is not checked: no other
/// word says what it is ("No." alone is also the short form of "número").
///
/// # Errors
///
/// Those of [`Reader::read`].
pub(crate) fn two_readings(
    sentence: &[String],
    said: &ForG2p,
    reading: &TextReading,
    reader: &mut Reader<'_>,
) -> Result<Option<TwoReadings>, Diagnostic> {
    let (text, given) = said;
    let mut words = sentence.iter().filter(|word| word.contains(char::is_alphanumeric));
    let (Some(first), Some(_)) = (words.next(), words.next()) else { return Ok(None) };
    let word = lexicon::marks(first).1;
    if has_inline_form(first) || !has_only_first_capital(word) {
        return Ok(None);
    }
    let Some(start) = text.find(char::is_alphanumeric) else { return Ok(None) };
    let end = start + word.len();
    // The words that aula says for it can be others.
    if !text[start..].starts_with(word) || given.first().is_some_and(|one| one.written.start < end)
    {
        return Ok(None);
    }
    let place = reading.text.split(' ').position(|part| part.contains(char::is_alphanumeric));
    let Some(place) = place else { return Ok(None) };
    let parts = 2 * word.split('-').count() - 1;
    let mut spaces = text[end..].match_indices(' ').map(|(at, _)| end + at);
    let cut = spaces.nth(WORDS - 1).unwrap_or(text.len());
    let given = given.iter().take_while(|one| one.written.end <= cut);
    let before = before(reader.front_end.language());
    let mut after = |word: &str| {
        // No mark is between the two: after a mark such as "¿", the G2P reads the start of a sentence again.
        let first = format!("{before} {word}");
        let moved = |at: usize| at - end + first.len();
        let of = |one: &Given| Given {
            written: moved(one.written.start)..moved(one.written.end),
            phonemes: one.phonemes.clone(),
        };
        let given: Vec<Given> = given.clone().map(of).collect();
        let reading = reader.read_words(&format!("{first}{}", &text[end..cut]), &given);
        reading.map(|reading| sounds(&reading, 1, parts))
    };
    let first = sounds(reading, place, parts);
    let name = after(word)?;
    if same(&first, &name) || same(&after(&small(word))?, &name) {
        return Ok(None);
    }
    Ok(Some(TwoReadings { word: word.to_owned(), sounds: [first, name] }))
}

/// `word` with a small first letter.
fn small(word: &str) -> String {
    let mut letters = word.chars();
    letters.next().map(|c| c.to_lowercase().chain(letters).collect()).unwrap_or_default()
}
