//! The length of a sentence for a voice that reads text (#934, ADR 03): it speaks one sentence for
//! each call (`aula_script::sentences`). aula never cuts inside a sentence: a sentence of more
//! than [`CHUNK_WORDS`] words is the error `sentence-too-long`, so `aula check` finds it with no
//! voice.

/// The most words of one sentence, in words of `plain` with each number said as words. Phonon's
/// runtime cuts a sentence only above 200 tokens, and its longest words are 9 tokens: 200 / 9,
/// rounded down. The same for each voice.
pub(crate) const CHUNK_WORDS: usize = 22;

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
                .then(|| aula_voice_g2p::numbers::cardinal(&digits.replace(',', "")))
                .flatten()
                .map_or(1, |words| words.split([' ', '-']).filter(|w| !w.is_empty()).count())
        })
        .sum()
}

/// The number of words of `plain` that a narrator with no tagger speaks (#1416, decision 6): a
/// number counts as the words eSpeak NG reads for it (the runs with a sound in its phonemes),
/// each other token as one word. `plain` has the rules of the lexicon of its language said as
/// words already. `g2p` reads the number with the voice of its language (`espeak_g2p` for pt-BR,
/// `espeak_g2p_es` for es-419): the caller passes the front end's function as data, so no branch
/// on the language lives here.
fn word_count_espeak(
    plain: &str,
    espeak: &mut dyn aula_voice_g2p::Espeak,
    g2p: fn(&str, &mut dyn aula_voice_g2p::Espeak) -> String,
) -> usize {
    plain
        .split_whitespace()
        .map(|token| {
            let core = token.trim_matches(|c: char| !(c.is_ascii_digit() || c == '.' || c == ','));
            let number = !core.is_empty()
                && core.starts_with(|c: char| c.is_ascii_digit())
                && core.chars().all(|c| c.is_ascii_digit() || c == '.' || c == ',');
            if !number {
                return 1;
            }
            let phonemes = g2p(core, espeak);
            phonemes
                .split_whitespace()
                .filter(|run| run.chars().any(|c| c.is_alphabetic() || c == 'ː'))
                .count()
                .max(1)
        })
        .sum()
}

/// Each sentence that is longer than [`CHUNK_WORDS`]: its first word and its number of words.
/// `words` are the written words of the cue and `plain` the text of each for a text voice.
pub(crate) fn too_long(words: &[&str], plain: &[String]) -> Vec<(usize, usize)> {
    let starts = aula_script::sentences::sentence_starts(words);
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

/// [`too_long`] for a cue whose narrator has no tagger: each number counts as the words eSpeak
/// NG reads for it ([`word_count_espeak`]). `plain` has the rules of the lexicon of its language
/// said as words already.
fn too_long_espeak(
    words: &[&str],
    plain: &[String],
    espeak: &mut dyn aula_voice_g2p::Espeak,
    g2p: fn(&str, &mut dyn aula_voice_g2p::Espeak) -> String,
) -> Vec<(usize, usize)> {
    let starts = aula_script::sentences::sentence_starts(words);
    let mut out = Vec::new();
    for (k, &start) in starts.iter().enumerate() {
        let end = starts.get(k + 1).copied().unwrap_or(words.len()).min(plain.len());
        let count: usize =
            plain[start.min(end)..end].iter().map(|p| word_count_espeak(p, espeak, g2p)).sum();
        if count > CHUNK_WORDS {
            out.push((start, count));
        }
    }
    out
}

/// [`too_long_espeak`] for a `pt-BR` cue.
pub(crate) fn too_long_pt(
    words: &[&str],
    plain: &[String],
    espeak: &mut dyn aula_voice_g2p::Espeak,
) -> Vec<(usize, usize)> {
    too_long_espeak(words, plain, espeak, aula_voice_g2p::espeak::espeak_g2p)
}

/// [`too_long_espeak`] for an `es-419` cue.
pub(crate) fn too_long_es(
    words: &[&str],
    plain: &[String],
    espeak: &mut dyn aula_voice_g2p::Espeak,
) -> Vec<(usize, usize)> {
    too_long_espeak(words, plain, espeak, aula_voice_g2p::espeak::espeak_g2p_es)
}

#[cfg(test)]
mod tests {
    use super::{CHUNK_WORDS, too_long, word_count};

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
