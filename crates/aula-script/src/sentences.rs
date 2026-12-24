//! aula's split of a cue into sentences: a voice that reads text speaks one sentence in each call
//! (#934, ADR 03), and each voice puts the set pause between two sentences (#1009).
//!
//! A sentence ends at a word that ends with `.`, `!`, `?` or `…` (closing marks after it are
//! allowed). An abbreviation ("e.g.", "U.S.", "x.") ends a sentence only when the next word starts
//! with a capital letter or a digit. So "e.g. the" is not a cut, and "It ends. aula starts." is.
//! A number is not an abbreviation: "9.5%. npm" is a cut. "No." before a number is not a cut ("No. 5").
//! The split uses only the text of the cue, so it is the same for each voice.

use aula_voice_g2p::spoken::{CLOSING, FINAL, is_number_sign};

/// `word` with no closing marks at its end.
fn unclosed(word: &str) -> &str {
    word.trim_end_matches(|c| CLOSING.contains(c))
}

/// True when written word `word` ends with a final mark.
fn has_final_mark(word: &str) -> bool {
    unclosed(word).ends_with(|c| FINAL.contains(c))
}

/// True when `text` ends a sentence: its last word ends with `.`, `!`, `?` or `…`, with closing
/// marks after it allowed (`It ends."`). A heading or a title that does not gets a period in the
/// narration, and an `embed` goes after a `say` that does.
pub fn ends_sentence(text: &str) -> bool {
    text.split_whitespace().next_back().is_some_and(has_final_mark)
}

/// True when written word `word` can start a sentence: its first letter or digit is a capital
/// letter or a digit.
fn starts_sentence(word: &str) -> bool {
    word.chars().find(|c| c.is_alphanumeric()).is_some_and(|c| c.is_uppercase() || c.is_numeric())
}

/// True when written word `word` can be an abbreviation: before its final mark, it has a dot, or it
/// is one letter. A number, with its sign and its unit ("-3.", "$5.", "9.5%."), is not one. These
/// stay: a time ("9a.m."), a factorial ("5!"), and the number of a list ("1. open"), which is the
/// `first` word of its sentence.
fn is_abbreviation(word: &str, first: bool) -> bool {
    let word = unclosed(word);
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

/// The first word of each sentence of a cue with the written words `words`: 0, then the word
/// after each sentence end. None for a cue with no words.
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
            && !is_number_sign(before, words[i])
        {
            out.push(i);
        }
    }
    out
}

/// The words `[first, end)` of each sentence of a cue of `count` words whose sentences start at
/// `starts`: `0` first, and in order. An error when the starts do not fit the cue.
pub fn sentence_ranges(starts: &[u32], count: usize) -> Result<Vec<(usize, usize)>, String> {
    let starts: Vec<usize> = starts.iter().map(|&s| s as usize).collect();
    let ordered = starts.windows(2).all(|w| w[0] < w[1]);
    if starts.first() != Some(&0) || !ordered || starts.last().is_some_and(|&l| l >= count.max(1)) {
        return Err(format!("the sentence starts {starts:?} do not fit a cue of {count} words"));
    }
    Ok(starts
        .iter()
        .enumerate()
        .map(|(k, &s)| (s, starts.get(k + 1).copied().unwrap_or(count)))
        .collect())
}

/// The text of each sentence of a cue, for a voice that reads text: its words that are not empty
/// (a sign whose number has its words has no words of its own), with one space.
pub fn sentence_texts(words: &[String], starts: &[u32]) -> Result<Vec<String>, String> {
    let text = |(first, end): (usize, usize)| {
        let said: Vec<&str> =
            words[first..end].iter().map(String::as_str).filter(|w| !w.is_empty()).collect();
        said.join(" ")
    };
    Ok(sentence_ranges(starts, words.len())?.into_iter().map(text).collect())
}

#[cfg(test)]
mod tests {
    use super::{ends_sentence, sentence_starts, sentence_texts};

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
        for word in ["e.g.", "U.S.", "x.", "9:00a.m.", "5!", "n!"] {
            assert_eq!(split(&format!("It is {word} the one")), [0], "{word}");
        }
        // "No." is a part of its number only.
        assert_eq!(split("Mira la figura No. 5. Dijo que no. 5 personas salieron."), [0, 5, 8]);
        assert_eq!(split("Vino (No. 5) a casa. No. Ella no."), [0, 5, 6]);
        // The number of a list.
        assert_eq!(split("1. open the file. 2. Close it."), [0, 4, 5]);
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

    #[test]
    fn the_text_of_a_sentence_has_no_empty_words() {
        let words = ["a", "", "b.", "c"].map(String::from);
        assert_eq!(sentence_texts(&words, &[0, 3]).unwrap(), ["a b.", "c"]);
        assert!(sentence_texts(&words, &[1]).is_err());
        assert!(sentence_texts(&words, &[0, 4]).is_err());
    }
}
