//! The Roman numbers of a text: one step after the table, for the readings of each row.

use std::ops::Range;

use crate::Language::English;
use crate::facts::Facts;
use crate::numbers::Gender::Itself;
use crate::numbers::{cardinal, english_ordinal, english_pairs, ordinal, roman};
use crate::{CLAUSE, FINAL};

/// Each run of letters of `text` that is a correct Roman number in capital letters, with its place.
fn runs(text: &str) -> impl Iterator<Item = (Range<usize>, &str)> {
    let runs = text.split(|c: char| !c.is_alphabetic()).filter(|run| roman(run).is_some());
    runs.map(|run| {
        let start = run.as_ptr() as usize - text.as_ptr() as usize;
        (start..start + run.len(), run)
    })
}

/// For each run of the form at `form`, in the text `line` of the author: true when it asks. It is then a whole word, which is a run
/// of letters and digits (`V8` is one). The English `I` asks directly after a word with a capital letter.
pub(crate) fn that_ask(line: &str, form: Range<usize>, facts: &Facts) -> Vec<bool> {
    let asks = |(at, run): (Range<usize>, &str)| {
        let (before, after) = (&line[..form.start + at.start], &line[form.start + at.end..]);
        let is_word =
            !before.ends_with(char::is_alphanumeric) && !after.starts_with(char::is_alphanumeric);
        is_word && (run != "I" || facts.language != English || is_after_capital(before))
    };
    runs(&line[form.clone()]).map(asks).collect()
}

/// True when the last word of `before` has a capital letter, and no pause comes after it.
fn is_after_capital(before: &str) -> bool {
    let words = before.trim_end_matches(|c: char| !c.is_alphanumeric());
    let is_pause = |c| CLAUSE.contains(c) || FINAL.contains(c) || c == '—';
    let word = words.rsplit(|c: char| !c.is_alphanumeric()).next().unwrap_or_default();
    !before[words.len()..].contains(is_pause) && word.contains(char::is_uppercase)
}

/// What a Roman number can be.
#[derive(Clone, Copy)]
enum Kind {
    Number,
    /// "twenty twenty".
    Year,
    Ordinal,
    /// The feminine ordinal of Portuguese and Spanish.
    Feminine,
    /// The names of its letters.
    Letters,
    /// The word as it is, in small letters.
    Word,
}

/// The reading `words`, one time for each kind: all its Roman numbers are of the same kind. Two kinds can have the same words. `asks`
/// says which of its runs ask.
pub(crate) fn readings(words: &str, asks: &[bool], facts: &Facts) -> Vec<String> {
    use Kind::{Feminine, Letters, Number, Ordinal, Word, Year};
    let of_kind = |kind| {
        let mut said = String::new();
        let mut end = 0;
        for ((at, run), _) in runs(words).zip(asks).filter(|(_, asks)| **asks) {
            said += &words[end..at.start];
            said += &of_run(run, kind, facts);
            end = at.end;
        }
        said + &words[end..]
    };
    [Number, Year, Ordinal, Feminine, Letters, Word].map(of_kind).into()
}

/// The words of `run` as a `kind`.
fn of_run(run: &str, kind: Kind, facts: &Facts) -> String {
    let language = facts.language;
    let value = roman(run).unwrap_or_default();
    let name = |letter| facts.letters.iter().find(|(one, _)| *one == letter).map(|(_, name)| *name);
    match kind {
        Kind::Year if language == English && value >= 1000 => english_pairs(value),
        Kind::Number | Kind::Year => cardinal(value, language, Itself),
        Kind::Ordinal | Kind::Feminine if language == English => {
            format!("the {}", english_ordinal(value))
        }
        Kind::Ordinal => ordinal(value, language, false),
        Kind::Feminine => ordinal(value, language, true),
        // The word "I".
        Kind::Letters | Kind::Word if run == "I" && language == English => run.to_string(),
        Kind::Letters => run.chars().filter_map(name).collect::<Vec<_>>().join(" "),
        Kind::Word => run.to_lowercase(),
    }
}
