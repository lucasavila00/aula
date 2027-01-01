//! The marks of a sentence, and the short words whose point does not end one.

use std::ops::Range;

use crate::Language;
use crate::facts::{Facts, has};
use crate::numbers::roman;
use crate::unclear::{self, Why};
use crate::units::{Unit, unit};

/// The marks that can come before a word.
pub const OPENING: &str = "(\"“‘'«¿¡";

/// The marks that end a sentence.
pub const FINAL: &str = ".!?…";

/// The marks that end a clause.
pub const CLAUSE: &str = ",;:";

/// The closing marks that can come after the mark of a sentence or a clause.
pub(crate) const CLOSING: &str = "\"”’')»";

/// `word` with no closing marks at its end: its last character is then the mark of a sentence or a clause, or a letter.
pub fn without_closing(word: &str) -> &str {
    word.trim_end_matches(|c| CLOSING.contains(c))
}

/// True for a mark that can end a written word.
pub fn is_end_mark(c: char) -> bool {
    [FINAL, CLAUSE, CLOSING].iter().any(|marks| marks.contains(c))
}

/// `word` with no marks around it.
pub(crate) fn plain(word: &str) -> &str {
    word.trim_start_matches(|c| OPENING.contains(c) || "—…’".contains(c))
        .trim_end_matches(|c| is_end_mark(c) || c == '—')
}

/// True when a sentence, a clause or a bracket ends after `word`.
pub(crate) fn ends(word: &str) -> bool {
    word.ends_with(|c| FINAL.contains(c) || CLAUSE.contains(c) || ")—»”".contains(c))
}

/// True when written word `word` can start a sentence: its first letter or digit is a capital letter or a digit.
pub(crate) fn starts_sentence(word: &str) -> bool {
    word.chars().find(|c| c.is_alphanumeric()).is_some_and(|c| c.is_uppercase() || c.is_numeric())
}

/// The table refuses it, but an author can give its sounds: its point before a name does not end a sentence.
const SAINT: &str = "St.";

/// The abbreviations that close a list: before a capital letter or a digit, their point always ends the sentence.
const LISTS: [&str; 2] = ["etc.", "et al."];

/// True when the last word or words of `text` are `form`.
fn is_last(text: &str, form: &str) -> bool {
    text.strip_suffix(form).is_some_and(|before| {
        before.is_empty() || before.ends_with(|c: char| c.is_whitespace() || OPENING.contains(c))
    })
}

/// True when `next` is the number of `label`: `No. 5`, `cap. I`, `s. V`. The reading of a label and the split use it, so
/// they agree. The English words "no" and "art" end a sentence before the word "I": "No. I left."
pub(crate) fn has_number(label: &str, next: &str) -> bool {
    let is_word = matches!(label, "No." | "art.") && next == "I";
    next.starts_with(char::is_numeric)
        || roman(next).is_some() && !is_word && !matches!(label, "c." | "ca.")
}

/// True when the last word of `text` is the start of the name of a unit and its point: `min.` of "minute". A sign such as `GB`
/// has no point of its own, so the one after it ends the sentence. A full name ("bar") is a word.
fn is_last_unit(text: &str, language: Language) -> bool {
    let word = text.rsplit(char::is_whitespace).next().and_then(|word| word.strip_suffix('.'));
    word.is_some_and(|word| {
        let is_start = |unit: Unit| unit.one.starts_with(word) && unit.one != word;
        word.chars().count() > 1 && unit(word, language).is_some_and(is_start)
    })
}

/// True when the full stop at the end of `before` does not end a sentence: it is the point of a short word (`e.g.`,
/// `EE. UU.`), of a title before a name, or of a label before its number (`No. 5`). Before a small letter, it is also the point
/// of each title, label and unit ("43 min. a pé"). A short word that can be the last one of a sentence (`Inc.`) ends it before
/// a capital letter or a digit. `before` has two words or more when the text has them.
pub(crate) fn is_short_word(before: &str, after: &str) -> bool {
    let before = without_closing(before);
    let next = after.split_whitespace().next().unwrap_or("");
    let first = plain(next).chars().next().unwrap_or(' ');
    [Language::English, Language::Portuguese, Language::Spanish].map(Facts::of).iter().any(
        |facts| {
            let is = |(short, _): &(&str, &str)| short.ends_with('.') && is_last(before, short);
            // The point of the first word: "EE." of `EE. UU.`
            let first_half = |(short, _): &(&str, &str)| {
                let halves = short.split_once(' ');
                halves.is_some_and(|(one, two)| {
                    one.ends_with('.') && is_last(before, one) && next.starts_with(two)
                })
            };
            let last = facts.last_abbreviations;
            facts.abbreviations.iter().any(is)
                || first.is_lowercase() && last.iter().any(is)
                || facts.abbreviations.iter().chain(last).any(first_half)
                || first.is_alphabetic() && facts.titles.iter().any(is)
                || first.is_alphabetic()
                    && facts.asked.iter().any(|(short, _)| is_last(before, short))
                || first.is_lowercase() && is_last_unit(before, facts.language)
                || facts.labels.iter().any(|label| {
                    // "No." is also a full sentence.
                    let small = first.is_lowercase() && label.0 != "No.";
                    is(label) && (small || has_number(label.0, plain(next)))
                })
        },
    ) || first.is_alphabetic() && is_last(before, SAINT)
}

/// True when the sentence before `next` can end or go on: `next` starts with a capital letter or a digit, and it is no word
/// that starts a sentence.
fn is_other(next: &str, facts: &Facts) -> bool {
    let word = plain(next).split(['\'', '’']).next().unwrap_or("");
    // "A" of "J. A. Smith" is a letter.
    let starter = has(facts.starters, word) && !without_closing(next).ends_with('.');
    starts_sentence(next) && !next.starts_with(['¿', '¡']) && !starter
}

/// The capital letter of `J.`
fn letter(word: &str) -> Option<&str> {
    let one = opened(word).strip_suffix('.')?;
    let mut chars = one.chars();
    (chars.next()?.is_uppercase() && chars.next().is_none()).then_some(one)
}

/// The letters of `U.S.`
fn initials(word: &str) -> Option<Vec<&str>> {
    let letters: Vec<_> = opened(word).strip_suffix('.')?.split('.').collect();
    let capital = |one: &&str| one.chars().count() == 1 && one.chars().all(char::is_uppercase);
    (letters.len() > 1 && letters.iter().all(capital)).then_some(letters)
}

/// `word` with no opening and no closing marks.
fn opened(word: &str) -> &str {
    without_closing(word.trim_start_matches(|c| OPENING.contains(c)))
}

/// The parts of `words` whose point can end the sentence or belong to the part, each with its places in `words`.
pub(crate) fn two_meanings(words: &[&str], facts: &'static Facts) -> Vec<(Range<usize>, Why)> {
    let mut out = vec![];
    let mut at = 0;
    while at < words.len() {
        let mut end = at + 1;
        if letter(words[at]).is_some() {
            while words.get(end).is_some_and(|word| letter(word).is_some()) {
                end += 1;
            }
        }
        let other = words.get(end).copied().filter(|next| is_other(next, facts));
        let two = || Some(format!("{} {}", words[at.checked_sub(1)?], opened(words[at])));
        let short = |(short, _): &&(&str, &str)| {
            is_last(opened(words[at]), short) || two().is_some_and(|two| is_last(&two, short))
        };
        let abbreviation = facts.last_abbreviations.iter().find(short);
        if let Some((short, said)) = abbreviation {
            if other.is_some() && short.ends_with('.') && !LISTS.contains(short) {
                let first = at + 1 - short.split(' ').count();
                out.push((first..at + 1, unclear::point_of_word(said, facts)));
            }
            // "C." of `a. C.` is no letter of a name.
            end = at + 1;
        } else if let Some(letters) = initials(words[at]) {
            if other.is_some() {
                out.push((at..end, unclear::point_of_initials(&letters)));
            }
        } else if letter(words[at]).is_some() && (other.is_some() || end - at > 1) {
            let letters: Vec<_> = words[at..end].iter().filter_map(|word| letter(word)).collect();
            let name = other.map(plain).filter(|next| next.starts_with(char::is_uppercase));
            out.push((at..end, unclear::point_of_letters(&letters, name, facts)));
        }
        at = end;
    }
    out
}

/// `word` with one character for each letter and its accent, and with no character that has no width.
pub(crate) fn composed(word: &str) -> String {
    unicode_normalization::UnicodeNormalization::nfc(word)
        .filter(|c| !matches!(c, '\u{ad}' | '\u{200b}' | '\u{feff}'))
        .collect()
}
