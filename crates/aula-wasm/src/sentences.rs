//! aula's split of a cue for a voice that reads text (#934, ADR 03): one sentence for each call.
//!
//! A sentence ends at a word that ends with `.`, `!`, `?` or `…` (closing marks after it are
//! allowed). An abbreviation ("e.g.", "U.S.", "x.") ends a sentence only when the next word starts
//! with a capital letter or a digit. So "e.g. the" is not a cut, and "It ends. aula starts." is. aula never cuts inside a sentence: a sentence of more
//! than [`CHUNK_WORDS`] words is the error `sentence-too-long`. The split uses only the text of
//! the cue, so it is the same for each voice, and `aula check` finds the error with no voice.

/// The most words of one sentence, in words of `plain` with each number said as words. Phonon's
/// runtime cuts a sentence only above 200 tokens, and its longest words are 9 tokens: 200 / 9,
/// rounded down. The same for each voice.
pub(crate) const CHUNK_WORDS: usize = 22;

/// The marks that can close a sentence after its final mark.
const CLOSING: &[char] = &['"', '”', '’', '\'', ')', ']', '»'];

/// True when written word `word` ends with a final mark.
fn has_final_mark(word: &str) -> bool {
    word.trim_end_matches(CLOSING).ends_with(['.', '!', '?', '…'])
}

/// True when written word `word` can start a sentence: its first letter or digit is a capital
/// letter or a digit.
fn starts_sentence(word: &str) -> bool {
    word.chars().find(|c| c.is_alphanumeric()).is_some_and(|c| c.is_uppercase() || c.is_numeric())
}

/// True when written word `word` is an abbreviation: before its final mark, it has a dot, or it
/// is one letter.
fn is_abbreviation(word: &str) -> bool {
    let core = word.trim_end_matches(CLOSING).trim_end_matches(['.', '!', '?', '…']);
    core.contains('.') || core.chars().filter(|c| c.is_alphanumeric()).count() == 1
}

/// The first word of each sentence of a cue with the written words `words`: 0, then the word
/// after each sentence end. None for a cue with no words.
pub(crate) fn sentence_starts(words: &[&str]) -> Vec<usize> {
    let mut out = Vec::new();
    if words.is_empty() {
        return out;
    }
    out.push(0);
    for i in 1..words.len() {
        let before = words[i - 1];
        if has_final_mark(before) && (!is_abbreviation(before) || starts_sentence(words[i])) {
            out.push(i);
        }
    }
    out
}

/// The number of words of `plain` (the text of one word for a text voice): a number is its
/// words ("250,000" is "two hundred and fifty thousand", 5).
pub(crate) fn word_count(plain: &str) -> usize {
    plain
        .split_whitespace()
        .map(|token| {
            let digits = token.trim_matches(|c: char| !c.is_ascii_digit());
            let number =
                !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit() || c == ',');
            number
                .then(|| aula_g2p::numbers::cardinal(&digits.replace(',', "")))
                .flatten()
                .map_or(1, |words| words.split([' ', '-']).filter(|w| !w.is_empty()).count())
        })
        .sum()
}

/// Each sentence that is longer than [`CHUNK_WORDS`]: its first word and its number of words.
/// `words` are the written words of the cue and `plain` the text of each for a text voice.
pub(crate) fn too_long(words: &[&str], plain: &[String]) -> Vec<(usize, usize)> {
    let starts = sentence_starts(words);
    let mut out = Vec::new();
    for (k, &start) in starts.iter().enumerate() {
        let end = starts.get(k + 1).copied().unwrap_or(words.len()).min(plain.len());
        let count: usize = plain[start.min(end)..end].iter().map(|p| word_count(p)).sum();
        if count > CHUNK_WORDS {
            out.push((start, count));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{CHUNK_WORDS, sentence_starts, too_long, word_count};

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
    fn a_number_counts_as_its_words() {
        assert_eq!(word_count("250,000"), 5);
        assert_eq!(word_count("twenty-three,"), 1);
        assert_eq!(word_count("fifty milliseconds"), 2);
        assert_eq!(word_count("3.5"), 1);
    }

    #[test]
    fn only_a_sentence_over_the_limit_is_too_long() {
        let at_limit = vec!["Word"; CHUNK_WORDS].join(" ") + ".";
        let over = vec!["Word"; CHUNK_WORDS + 1].join(" ") + ".";
        let text = format!("{at_limit} Short. {over}");
        let words: Vec<&str> = text.split_whitespace().collect();
        let plain: Vec<String> = words.iter().map(|w| w.to_string()).collect();
        assert_eq!(too_long(&words, &plain), [(CHUNK_WORDS + 1, CHUNK_WORDS + 1)]);
    }
}
