//! The marks of a sentence, and the short words whose point does not end one.

use crate::Language;
use crate::facts::Facts;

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

/// The titles whose point does not end a sentence, and that are no abbreviation of the table.
const TITLES: [&str; 3] = ["Ms.", "St.", "Dr."];

/// True when the full stop at the end of `before` does not end a sentence: it is the point of a short word (`e.g.`,
/// `EE. UU.`), of a title before a name, or of a label before its number (`No. 5`).
pub fn is_short_word(before: &str, after: &str) -> bool {
    let word = before.rsplit(char::is_whitespace).next().unwrap_or(before);
    let word = word.trim_start_matches(|c| OPENING.contains(c));
    let next = after.split_whitespace().next().unwrap_or("");
    let first = plain(next).chars().next().unwrap_or(' ');
    let all = [Language::English, Language::Portuguese, Language::Spanish].map(Facts::of);
    let short = |(short, _): &(&str, &str)| match short.split_once(' ') {
        // The point of the second word (`EE. UU.`) and of "etc." can end a sentence.
        Some((one, two)) => {
            one == word && next.starts_with(two) || two == word && first.is_lowercase()
        }
        // The last point of capitals (`EE.UU.`) and of "etc." can end a sentence.
        None => {
            let ends = word == "etc." || !word.contains(char::is_lowercase);
            *short == word && word.ends_with('.') && (!ends || first.is_lowercase())
        }
    };
    all.iter().any(|facts| {
        facts.abbreviations.iter().any(short)
            || first.is_numeric() && facts.labels.iter().any(|(label, _)| *label == word)
    }) || first.is_uppercase() && TITLES.contains(&word)
}

/// `word` with one character for each letter and its accent, and with no character that has no width.
pub(crate) fn composed(word: &str) -> String {
    unicode_normalization::UnicodeNormalization::nfc(word)
        .filter(|c| !matches!(c, '\u{ad}' | '\u{200b}' | '\u{feff}'))
        .collect()
}
