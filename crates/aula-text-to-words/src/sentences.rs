//! The one split of a text into sentences: a voice speaks one sentence in each call (#934, ADR 59) and learns from
//! texts of one sentence, each voice puts the set pause between two sentences (#1009), and a caption ends there.
//!
//! A sentence ends at a word that ends with `.`, `!`, `?` or `…` (closing marks after it are
//! allowed). An abbreviation ("e.g.", "U.S.", "x.") ends a sentence only when the next word starts
//! with a capital letter or a digit. So "e.g. the" is not a cut, and "It ends. aula starts." is.
//! A number is not an abbreviation: "9.5%. npm" is a cut. "No." before a number is not a cut ("No. 5").
//! Before some words, the point of an abbreviation can also belong to a name ("the U.S. Army"). The split cuts there, and
//! [`text_to_words`](crate::text_to_words) refuses the text, so nobody hears the cut.
//! The split uses only the written text, so it is the same for each voice. The words that a person says have lost it: in
//! "Codes vary. 404 means…", the second sentence starts with the small letter of "four hundred".

use crate::marks::{FINAL, is_short_word, starts_sentence, without_closing};

/// True when written word `word` ends with a final mark.
fn has_final_mark(word: &str) -> bool {
    without_closing(word).ends_with(|c| FINAL.contains(c))
}

/// True when `text` ends a sentence: its last word ends with `.`, `!`, `?` or `…`, with closing
/// marks after it allowed (`It ends."`). A heading or a title that does not gets a period in the
/// narration, and an `embed` goes after a `say` that does.
pub fn ends_sentence(text: &str) -> bool {
    text.split_whitespace().next_back().is_some_and(has_final_mark)
}

/// True when written word `word` can be an abbreviation: before its final mark, it has a dot, or it
/// is one letter. A number, with its sign and its unit ("-3.", "$5.", "9.5%."), is not one. These
/// stay: a time ("9a.m."), a factorial ("5!"), and the number of a list ("1. open"), which is the
/// `first` word of its sentence.
fn is_abbreviation(word: &str, first: bool) -> bool {
    let word = without_closing(word);
    let core = word.trim_end_matches(|c| FINAL.contains(c));
    if !core.contains('.') && core.chars().filter(|c| c.is_alphanumeric()).count() != 1 {
        return false;
    }
    let number = core.chars().find(|c| c.is_alphanumeric()).is_some_and(char::is_numeric)
        && !core.split('.').skip(1).any(|part| part.starts_with(char::is_alphabetic));
    let digits = core.chars().all(|c| c.is_ascii_digit() || c == '.');
    let factorial = digits && !core.contains('.') && word[core.len()..].starts_with('!');
    !number || factorial || (digits && first)
}

/// The first word of each sentence of a text with the written words `words`: 0, then the word
/// after each sentence end. None for a text with no words.
pub fn sentence_starts(words: &[&str]) -> Vec<usize> {
    let mut out = Vec::new();
    if words.is_empty() {
        return out;
    }
    out.push(0);
    for i in 1..words.len() {
        let before = words[i - 1];
        let first = out.last() == Some(&(i - 1));
        if has_final_mark(before)
            && (!is_abbreviation(before, first) || starts_sentence(words[i]))
            && !is_short_word(&words[i.saturating_sub(2)..i].join(" "), words[i])
        {
            out.push(i);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{ends_sentence, sentence_starts};

    fn split(text: &str) -> Vec<usize> {
        sentence_starts(&text.split_whitespace().collect::<Vec<_>>())
    }

    #[test]
    fn a_cue_splits_at_sentence_ends_only() {
        assert_eq!(split("It runs. Then it stops! Why? \"Fine.\" 3 left."), [0, 2, 5, 6, 7]);
        // Not at a comma, a colon or an abbreviation before a small letter.
        assert_eq!(split("First, e.g. the one: it ends."), [0]);
        assert_eq!(split("Wait… Now."), [0, 1]);
        // A sentence that starts with a small letter.
        assert_eq!(split("It ends. aula starts."), [0, 2]);
        // In Spanish, an opening mark is the first character of the first word.
        assert_eq!(split("Espera. ¿Por qué tarda? ¡La lluvia cae! ¿y tú?"), [0, 1, 4, 7]);
        assert_eq!(split("Vive en EE.UU. ¿Por qué?"), [0, 3]);
        assert_eq!(split(""), Vec::<usize>::new());
    }

    #[test]
    fn a_number_ends_a_sentence_and_an_abbreviation_does_not() {
        for end in [
            "9.5%.", "9%.", "(9.5%).", "9.5%!\"", "-3.", "$5.", "$5!", "1.", "9.5.", "9?",
            "1.0.0.", "½.",
        ] {
            assert_eq!(split(&format!("It is {end} npm holds")), [0, 3], "{end}");
        }
        for word in ["e.g.", "U.S.", "Inc.", "a.m.", "J.", "x.", "9:00a.m.", "5!", "n!"] {
            assert_eq!(split(&format!("It is {word} the one")), [0], "{word}");
        }
        // "No." is a part of its number only.
        assert_eq!(split("Mira la figura No. 5. Dijo que no. 5 personas salieron."), [0, 5, 8]);
        assert_eq!(split("Vino (No. 5) a casa. No. Ella no."), [0, 5, 6]);
        // The number of a list.
        assert_eq!(split("1. open the file. 2. Close it."), [0, 4, 5]);
    }

    /// `text_to_words` refuses the cuts that have two meanings, so these are all the cuts that a person can hear.
    #[test]
    fn the_point_of_a_short_word_ends_a_sentence_only_when_the_word_can_be_the_last_one() {
        let one = [
            "Use a language, e.g. Python.",
            "Mr. Smith met Gen. Grant.",
            "He joined the US Army.",
            "It is by J K Rowling.",
            "O Dr. Silva usa uma, p. ex. Python.",
            "La Sra. García usa una, p. ej. Python.",
            "Vino en el s. V a. C. con su padre.",
            "Sale a las 9 a. m. del lunes.",
            "(Apple Inc.) was there.",
            "Leia o cap. I do livro.",
            "Lee el vol. I del libro.",
            "Symphony No. IV is short.",
        ];
        for text in one {
            assert_eq!(split(text), [0], "{text}");
        }
        for (text, second) in [
            ("He lives in the U.S. The prices rose.", 5),
            ("It opens at 9 a.m. Then we go.", 5),
            ("Look at Apple Inc. The company grew.", 4),
            ("We need vitamin C. Then we eat.", 4),
            ("Meet my ex. Then we go.", 3),
            ("It is modern art. I think so.", 4),
            ("He said no. I left.", 3),
            ("No. I am fine.", 1),
            ("Fica nos E.U.A. Depois mudou.", 3),
            ("Foi em 50 a.C. Depois morreu.", 4),
            ("Vive en EE. UU. Luego salió.", 4),
            ("Sale a las 9 a. m. Luego vuelve.", 6),
            ("Cayó en el s. V. Luego volvió.", 5),
            ("Gatos, perros, etc. Luego salen.", 3),
        ] {
            assert_eq!(split(text), [0, second], "{text}");
        }
    }

    #[test]
    fn a_text_ends_a_sentence_at_a_final_mark_with_closing_marks_after_it() {
        assert!(ends_sentence("It ends."));
        assert!(ends_sentence("It ends.\""));
        assert!(ends_sentence("Wait…"));
        assert!(ends_sentence("Why? "));
        assert!(ends_sentence("(Fine!)"));
        assert!(!ends_sentence("It goes on"));
        assert!(!ends_sentence("It goes on,"));
        assert!(!ends_sentence(""));
    }
}
