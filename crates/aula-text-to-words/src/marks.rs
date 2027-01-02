//! The marks of a sentence, and the capital letter at its start.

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

/// True when `text` ends a sentence: its last word ends with `.`, `!`, `?` or `…`, with closing
/// marks after it allowed (`It ends."`).
pub fn ends_sentence(text: &str) -> bool {
    without_closing(text.trim_end()).ends_with(|c| FINAL.contains(c))
}

/// `word` with a small first letter: the word inside a sentence of a word that starts one.
pub fn lower_first(word: &str) -> String {
    let mut letters = word.chars();
    letters.next().map(|c| c.to_lowercase().chain(letters).collect()).unwrap_or_default()
}

/// `text` in the composed form of Unicode (NFC), and with no character that has no width. The rules of the words and the
/// models of the sounds read a text in this form.
pub fn composed(text: &str) -> String {
    unicode_normalization::UnicodeNormalization::nfc(text)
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
