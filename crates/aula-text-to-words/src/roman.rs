//! The Roman numbers of a text: one step after the table, for the readings of each row.

use std::iter::once;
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

/// The reading `words`, one time for each reading of its Roman numbers. `asks` says which of its runs ask.
pub(crate) fn readings(words: &str, asks: &[bool], facts: &Facts) -> Vec<String> {
    let mut all = vec![String::new()];
    let mut end = 0;
    for ((at, run), _) in runs(words).zip(asks).filter(|(_, asks)| **asks) {
        let before = &words[end..at.start];
        let of_run = of_run(run, facts);
        let longer = |one: &String| {
            of_run.iter().map(|run| format!("{one}{before}{run}")).collect::<Vec<_>>()
        };
        all = all.iter().flat_map(longer).collect();
        end = at.end;
    }
    all.into_iter().map(|one| one + &words[end..]).collect()
}

/// The number, the ordinal, the letters, and the word.
fn of_run(run: &str, facts: &Facts) -> Vec<String> {
    let language = facts.language;
    if run == "I" && language == English {
        return ["one", "the first", "I"].map(str::to_string).into();
    }
    let value = roman(run).unwrap_or_default();
    let numbers = if language == English {
        // "twenty twenty" is a year.
        let year = (value >= 1000).then(|| english_pairs(value));
        let ordinal = format!("the {}", english_ordinal(value));
        once(cardinal(value, language, Itself)).chain(year).chain([ordinal]).collect()
    } else {
        vec![
            cardinal(value, language, Itself),
            ordinal(value, language, false),
            ordinal(value, language, true),
        ]
    };
    let name = |letter| facts.letters.iter().find(|(one, _)| *one == letter).map(|(_, name)| *name);
    let letters = run.chars().filter_map(name).collect::<Vec<_>>().join(" ");
    numbers.into_iter().chain([letters, run.to_lowercase()]).collect()
}
