//! A word whose capital letter hides which word it is: "Lee" in "Lee llegó tarde." is a name, and "Lee" in "Lee la página." is
//! the verb.
//!
//! Inside a sentence, a capital letter says that a word is a name. It says nothing at two places:
//!
//! - At the start of a sentence, or of a part that can be one: after a colon, a dash or an opening quotation mark.
//! - In a heading or a title where each word has a capital letter. The caller says what the text is (`TextKind`).
//!
//! No list has these words: the model reads the text again with a small letter at the word. Other sounds are two readings.
//!
//! At a start, the model can read both letters as the same word. So it also reads the part with one word before it (`before`):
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

use std::ops::Range;

use aula_text_to_words::{Language, without_closing};

use crate::neural::{Given, NeuralG2p, SentenceTooLarge, TextReading, clean};

/// The marks that open a quotation.
const QUOTES: [char; 6] = ['"', '“', '«', '„', '‘', '\''];

/// A title can keep a small letter at a word with fewer letters: "The Price of Money".
const TITLE_LETTERS: usize = 4;

/// The words after a start that the model reads again. The ones after them never changed the answer: with five words or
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

/// What a text is: in a title, a capital letter can say nothing at each word.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TextKind {
    /// A sentence: a capital letter inside it says that a word is a name.
    Sentence,
    /// A heading or a title. Each of its words can have a capital letter.
    Title,
}

/// A word whose capital letter hides which of two words it is.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TwoReadings {
    /// The word, as the text has it. A word with a hyphen is one word.
    pub word: String,
    /// Its phonemes in the text, which `read` gives.
    pub said: String,
    /// The phonemes of the other word.
    pub other: String,
    /// True when the other word is the name.
    pub is_name: bool,
}

/// A word at a place where a capital letter says nothing.
struct Hidden {
    /// Its place in the text, in bytes.
    place: Range<usize>,
    /// True at the start of a sentence or of a part of it. It is a word of a title when false.
    is_start: bool,
}

/// The words of `text` whose capital letter says nothing, in the order of the text.
fn hidden(text: &str, kind: TextKind) -> Vec<Hidden> {
    let has_capitals = kind == TextKind::Title && has_capitals(text);
    let mut found = vec![];
    let mut is_next = true;
    let mut at = 0;
    for part in text.split_inclusive([' ', '—']) {
        let from = at;
        at += part.len();
        let part = part.trim_end();
        let first = part.find(char::is_alphanumeric);
        let lead = &part[..first.unwrap_or(part.len())];
        let is_start = is_next || lead.contains(QUOTES);
        is_next = without_closing(part).ends_with([':', '—']) || first.is_none() && is_start;
        let Some(first) = first else { continue };
        let place = from + first..from + first + word_end(&part[first..]);
        if (is_start || has_capitals) && has_only_first_capital(&text[place.clone()]) {
            found.push(Hidden { place, is_start });
        }
    }
    found
}

/// True when each long word after the first one has a capital letter, and there is one or more.
fn has_capitals(text: &str) -> bool {
    let words = text.split(' ').filter_map(|part| {
        let word = &part[part.find(char::is_alphanumeric)?..];
        Some(&word[..word_end(word)])
    });
    let mut long = words.skip(1).filter(|word| word.chars().count() >= TITLE_LETTERS).peekable();
    long.peek().is_some() && long.all(|word| word.starts_with(char::is_uppercase))
}

/// True when the capital letter of `word` can be only that of its place: the word has no other one, and it
/// has a second letter. A capital letter alone is the name of the letter, so "A" is always another word inside a sentence.
fn has_only_first_capital(word: &str) -> bool {
    let mut letters = word.chars();
    let capital = letters.next().is_some_and(char::is_uppercase);
    capital
        && letters.clone().next().is_some()
        && !letters.any(|c| c.is_uppercase() || c.is_numeric())
}

/// The phonemes in `reading`, which is of `text`, of the word at `place`. "Read-only" is three parts of its text, with the
/// hyphen. `None`: the model reads other letters there.
fn phonemes(reading: &TextReading, text: &str, place: &Range<usize>) -> Option<String> {
    let word = clean(&text[place.clone()]);
    let count = 2 * word.split('-').count() - 1;
    let piece = word.split('-').next()?;
    // The word is the same one of its uses in the two texts.
    let is_edge = |c: char| !(c.is_alphanumeric() || c == '\'');
    let before = clean(&text[..place.start]).split(is_edge).filter(|one| *one == piece).count();
    let parts = reading.text.split(' ').enumerate().filter(|(_, part)| *part == piece);
    let (first, _) = parts.into_iter().nth(before)?;
    let of = |part: usize| -> String {
        let all = reading.phonemes.chars().zip(&reading.words);
        all.filter(|(_, word)| **word as usize == part + 1).map(|(sound, _)| sound).collect()
    };
    // A hyphen is a part with no sound.
    Some((first..first + count).step_by(2).map(of).collect::<Vec<_>>().join(" "))
}

/// `text` with `part` in the place of `place`, and the words `given` at their new places. None of them is in `place`.
fn replaced(text: &str, given: &[Given], place: &Range<usize>, part: &str) -> (String, Vec<Given>) {
    let moved = |at: usize| if at < place.end { at } else { at - place.len() + part.len() };
    let of = |one: &Given| Given {
        written: moved(one.written.start)..moved(one.written.end),
        phonemes: one.phonemes.clone(),
    };
    let text = format!("{}{part}{}", &text[..place.start], &text[place.end..]);
    (text, given.iter().map(of).collect())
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
    /// The words of `text`, a sentence or a title as `kind` says, whose capital letter hides which of two words each one is. `given` is as in
    /// [`Self::read`]: a word of it has one reading. It is only for a check: `read` does not change.
    ///
    /// A word at a start with no word after it is not checked: no other word says what it is ("No." alone is also the short form
    /// of "número").
    ///
    /// # Errors
    ///
    /// Those of [`Self::read`].
    pub fn hidden_words(
        &mut self,
        text: &str,
        given: &[Given],
        kind: TextKind,
    ) -> Result<Vec<TwoReadings>, SentenceTooLarge> {
        let mut found = vec![];
        let hidden = hidden(text, kind);
        if hidden.is_empty() {
            return Ok(found);
        }
        let reading = self.read(text, given)?;
        for Hidden { place, is_start } in hidden {
            let is_given =
                |one: &Given| one.written.start < place.end && place.start < one.written.end;
            if given.iter().any(is_given) {
                continue;
            }
            let Some(said) = phonemes(&reading, text, &place) else { continue };
            let other = self.with_small(text, given, &place)?.filter(|other| !same(&said, other));
            let other = match other {
                Some(other) => Some((other, false)),
                None if is_start => {
                    self.name_at_start(text, given, &place, &said)?.map(|name| (name, true))
                }
                None => None,
            };
            if let Some((other, is_name)) = other {
                let word = text[place].to_owned();
                found.push(TwoReadings { word, said, other, is_name });
            }
        }
        Ok(found)
    }

    /// The phonemes of the word at `place` when it has a small letter.
    fn with_small(
        &mut self,
        text: &str,
        given: &[Given],
        place: &Range<usize>,
    ) -> Result<Option<String>, SentenceTooLarge> {
        let (text, given) = replaced(text, given, place, &small(&text[place.clone()]));
        let end = place.start + word_end(&text[place.start..]);
        Ok(phonemes(&self.read(&text, &given)?, &text, &(place.start..end)))
    }

    /// The phonemes of the name at `place`, the start of a part of `text`, when the word with a small letter has other ones.
    fn name_at_start(
        &mut self,
        text: &str,
        given: &[Given],
        place: &Range<usize>,
        said: &str,
    ) -> Result<Option<String>, SentenceTooLarge> {
        if !text[place.end..].contains(char::is_alphanumeric) {
            return Ok(None);
        }
        let mut spaces = text[place.end..].match_indices(' ').map(|(at, _)| place.end + at);
        let cut = spaces.nth(WORDS - 1).unwrap_or(text.len());
        let given: Vec<Given> = given
            .iter()
            .filter(|one| one.written.start >= place.end && one.written.end <= cut)
            .cloned()
            .collect();
        let before = before(self.language());
        let mut after = |word: &str| {
            // No mark is between the two: after a mark such as "¿", the model reads the start of a sentence again.
            let start = format!("{before} {word}");
            let (text, given) = replaced(&text[..cut], &given, &(0..place.end), &start);
            let reading = self.read(&text, &given)?;
            Ok(phonemes(&reading, &text, &(before.len() + 1..start.len())))
        };
        let word = &text[place.clone()];
        let Some(name) = after(word)?.filter(|name| !same(said, name)) else { return Ok(None) };
        let other = after(&small(word))?;
        Ok(other.is_some_and(|other| !same(&other, &name)).then_some(name))
    }
}
