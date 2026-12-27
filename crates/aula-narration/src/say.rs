//! The texts of a `say`: the written one, and the one that the narrator speaks.

use serde::Deserialize;
use ts_rs::TS;

/// A part of a `say`: plain text, or one written word with a reading (`pronounce`).
#[derive(Clone, Debug, Deserialize, TS)]
#[ts(rename = "ScriptSayPart")]
pub struct SayPart {
    /// The text as the author wrote it.
    pub text: String,
    /// The words of its reading.
    #[ts(optional = nullable)]
    pub say: Option<String>,
}

/// One part of the spoken text of a `say`: plain text, or one written word with its reading (`pronounce`, or a
/// word of the project lexicon).
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum SpokenPart {
    /// Text that is spoken as it is written.
    Text(String),
    /// One written word and its reading.
    Pronounce {
        /// The word on the screen and in the word times.
        written: String,
        /// The phonemes of `said`, for a voice that reads phonemes.
        phonemes: String,
        /// The words that a voice that reads text speaks (#934).
        said: String,
    },
}

/// The texts of the parts of a `say` (a `say` item, the title or a heading).
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct SayTexts {
    /// The text as written: each part, with the written word of each `pronounce`.
    pub(crate) text: String,
    /// The text that the narrator speaks: `text` with each `pronounce` word in the inline
    /// form `[word](/phonemes/)`.
    pub(crate) spoken: String,
    /// The text that a voice that reads text (not phonemes) speaks for each word of `spoken`
    /// (#934): the words of its reading, else the written word. aula's lexicon rules come later
    /// (`FrontEnd::plain`).
    pub(crate) plain: Vec<String>,
    /// The problems of the `pronounce` words: a code, a message and a hint each.
    pub(crate) problems: Vec<(&'static str, String, &'static str)>,
}

/// The written text, the spoken text and the problems of `parts`. A `say` item, the title and a
/// heading use it, so a `say` has the same rules in each place. A `pronounce` word must be one
/// word, with no letter or digit joined to it, and its reading must have words.
pub(crate) fn say_texts(parts: &[SpokenPart]) -> SayTexts {
    let mut out = SayTexts::default();
    // Each `pronounce` part in the spoken text: its byte range, and its text for a voice that reads
    // text.
    let mut readings: Vec<(std::ops::Range<usize>, &str)> = Vec::new();
    for (i, part) in parts.iter().enumerate() {
        match part {
            SpokenPart::Text(t) => {
                out.text.push_str(t);
                out.spoken.push_str(t);
            }
            SpokenPart::Pronounce { written, phonemes, said } => {
                let before = out.text.chars().last();
                let after = match parts.get(i + 1) {
                    Some(SpokenPart::Text(t)) => t.chars().next(),
                    Some(SpokenPart::Pronounce { written, .. }) => written.chars().next(),
                    None => None,
                };
                out.problems.extend(pronounce_problems(written, phonemes, before, after));
                out.text.push_str(written);
                let start = out.spoken.len();
                out.spoken.push_str(&format!("[{written}](/{phonemes}/)"));
                readings.push((start..out.spoken.len(), said));
            }
        }
    }
    out.plain = plain_words(&out.spoken, &readings);
    out
}

/// For each word of `spoken`, the text that a voice that reads text speaks: the word, with each
/// `pronounce` part in it (`readings`: its byte range in `spoken` and its text) replaced by its
/// text. The marks around the word stay.
fn plain_words(spoken: &str, readings: &[(std::ops::Range<usize>, &str)]) -> Vec<String> {
    aula_stage::words(spoken)
        .into_iter()
        .map(|word| {
            // `words` gives slices of `spoken`: the start of each is its byte offset.
            let start = word.as_ptr() as usize - spoken.as_ptr() as usize;
            let end = start + word.len();
            let mut out = String::new();
            let mut at = start;
            for (range, plain) in readings.iter().filter(|(r, _)| r.start >= start && r.end <= end)
            {
                out.push_str(&spoken[at..range.start]);
                out.push_str(plain);
                at = range.end;
            }
            out.push_str(&spoken[at..end]);
            out
        })
        .collect()
}

/// The problems of one `pronounce` word: `written` must be one word, with no letter or digit
/// joined to it (`before` and `after` are the characters around it), and `phonemes` must not be empty.
fn pronounce_problems(
    written: &str,
    phonemes: &str,
    before: Option<char>,
    after: Option<char>,
) -> Vec<(&'static str, String, &'static str)> {
    let mut out = Vec::new();
    let joined = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == ']');
    if written.is_empty()
        || written.contains(|c: char| c.is_whitespace() || c == '[' || c == ']')
        || joined(before)
        || joined(after)
    {
        out.push((
            "pronounce-word",
            format!("pronounce: the written part must be one word: {written:?}"),
            "give one word with no space and no square bracket, and put a space or a mark between it and the words around it",
        ));
    }
    if phonemes.is_empty() {
        out.push((
            "pronounce-empty",
            format!("pronounce: the reading of {written:?} has no spoken words"),
            "give the words that the narrator must say: { say: \"…\" }",
        ));
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pronounce(written: &str, phonemes: &str, said: &str) -> SpokenPart {
        SpokenPart::Pronounce {
            written: written.into(),
            phonemes: phonemes.into(),
            said: said.into(),
        }
    }

    #[test]
    fn say_texts_keep_the_written_word_and_speak_the_reading() {
        let parts = [
            SpokenPart::Text("Its ".into()),
            pronounce("GB", "ʤˈiː bˈiː", "Gee Bee"),
            SpokenPart::Text(", not a pipe.".into()),
        ];
        let t = say_texts(&parts);
        assert_eq!(t.text, "Its GB, not a pipe.");
        assert_eq!(t.spoken, "Its [GB](/ʤˈiː bˈiː/), not a pipe.");
        assert_eq!(t.plain, ["Its", "Gee Bee,", "not", "a", "pipe."]);
        assert!(t.problems.is_empty());
        // Two words, and a reading with no words.
        let bad = [pronounce("lead pipes", "", "")];
        let problems: Vec<String> = say_texts(&bad).problems.into_iter().map(|p| p.1).collect();
        assert_eq!(
            problems,
            [
                "pronounce: the written part must be one word: \"lead pipes\"",
                "pronounce: the reading of \"lead pipes\" has no spoken words",
            ]
        );
    }
}
