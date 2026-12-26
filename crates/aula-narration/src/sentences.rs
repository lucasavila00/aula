//! The length of a sentence for every voice (#934, ADR 03): it speaks one sentence for each call
//! (`aula_script::sentences`). aula never cuts inside a sentence: a sentence of more than
//! [`SENTENCE_WORDS`] words is the error `sentence-too-long`, so `aula check` finds it with no
//! voice. So is a sentence with too many phonemes for one call of aula-voice ([`crate::text::too_many_phonemes`]).

/// The most words of one sentence (owned by `aula-site`'s catalog, which the site list carries).
pub const SENTENCE_WORDS: usize = aula_site::catalog::SENTENCE_WORDS;

/// The number of words of `plain` (the text of one word for a text voice): a number is its
/// words ("250,000" is "two hundred and fifty thousand", 5).
fn word_count(plain: &str) -> usize {
    plain
        .split_whitespace()
        .map(|token| {
            let digits = token.trim_matches(|c: char| !c.is_ascii_digit());
            let number =
                !digits.is_empty() && digits.chars().all(|c| c.is_ascii_digit() || c == ',');
            number
                .then(|| aula_voice_g2p::numbers::cardinal(&digits.replace(',', "")))
                .flatten()
                .map_or(1, |words| words.split([' ', '-']).filter(|w| !w.is_empty()).count())
        })
        .sum()
}

/// A sentence that is longer than [`SENTENCE_WORDS`]: its first word, its number of spoken words,
/// and the index and the count of each of its written words that counts as more than one word.
#[derive(Debug, PartialEq)]
pub struct LongSentence {
    /// Its first word.
    pub start: usize,
    /// The number of its spoken words.
    pub count: usize,
    /// The written words that count as more than one word: the index and the count of each.
    pub multi: Vec<(usize, usize)>,
}

/// Each sentence that is longer than [`SENTENCE_WORDS`] ([`LongSentence`]). `words` are the written
/// words of the cue and `plain` the text of each for a text voice.
pub fn too_long(words: &[&str], plain: &[String]) -> Vec<LongSentence> {
    let starts = aula_script::sentences::sentence_starts(words);
    let mut out = Vec::new();
    for (k, &start) in starts.iter().enumerate() {
        let end = starts.get(k + 1).copied().unwrap_or(words.len()).min(plain.len());
        let counts: Vec<(usize, usize)> =
            (start.min(end)..end).map(|i| (i, word_count(&plain[i]))).collect();
        let total: usize = counts.iter().map(|&(_, c)| c).sum();
        if total > SENTENCE_WORDS {
            let multi = counts.into_iter().filter(|&(_, c)| c > 1).collect();
            out.push(LongSentence { start, count: total, multi });
        }
    }
    out
}
