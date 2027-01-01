//! The marks of a sentence.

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

/// True when `text` ends a sentence: its last word ends with `.`, `!`, `?` or `…`, with closing
/// marks after it allowed (`It ends."`).
pub fn ends_sentence(text: &str) -> bool {
    without_closing(text.trim_end()).ends_with(|c| FINAL.contains(c))
}

/// `word` with one character for each letter and its accent, and with no character that has no width.
pub(crate) fn composed(word: &str) -> String {
    unicode_normalization::UnicodeNormalization::nfc(word)
        .filter(|c| !matches!(c, '\u{ad}' | '\u{200b}' | '\u{feff}'))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::ends_sentence;

    #[test]
    fn a_text_ends_a_sentence_at_a_final_mark_with_closing_marks_after_it() {
        for text in ["It ends.", "It ends.\"", "Wait…", "Why? ", "(Fine!)", "Dr.", "9.5."] {
            assert!(ends_sentence(text), "{text}");
        }
        for text in ["It goes on", "It goes on,", "", "3.14", "He said (Fine!),"] {
            assert!(!ends_sentence(text), "{text}");
        }
    }
}
