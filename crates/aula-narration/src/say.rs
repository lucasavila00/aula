//! The texts of a `say`: the written one, and the one that the narrator speaks.

use serde::{Deserialize, Serialize};

use crate::lexicon::inline;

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
        /// Its sounds, in the International Phonetic Alphabet.
        sounds: String,
    },
}

/// The texts of the parts of a `say` (a `say` item, the title or a heading).
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize, Deserialize)]
pub(crate) struct SayTexts {
    /// The text as written: each part, with the written word of each `pronounce`.
    pub(crate) text: String,
    /// The text that the narrator speaks: `text` with each `pronounce` word in the inline
    /// form `[word](/sounds/)`.
    pub(crate) spoken: String,
    /// The problems of the `pronounce` words: a code, a message and a hint each.
    #[serde(skip)]
    pub(crate) problems: Vec<(&'static str, String, &'static str)>,
}

/// The written text, the spoken text and the problems of `parts`. A `say` item, the title and a
/// heading use it, so a `say` has the same rules in each place. A `pronounce` word must be one
/// word, with no letter or digit joined to it.
pub(crate) fn say_texts(parts: &[SpokenPart]) -> SayTexts {
    let mut out = SayTexts::default();
    for (i, part) in parts.iter().enumerate() {
        match part {
            SpokenPart::Text(t) => {
                out.text.push_str(t);
                out.spoken.push_str(t);
            }
            SpokenPart::Pronounce { written, sounds } => {
                let before = out.text.chars().last();
                let after = match parts.get(i + 1) {
                    Some(SpokenPart::Text(t)) => t.chars().next(),
                    Some(SpokenPart::Pronounce { written, .. }) => written.chars().next(),
                    None => None,
                };
                let problem = pronounce_problem(written, before, after);
                out.text.push_str(written);
                // A word with a problem stays as it is written.
                match problem {
                    None => out.spoken.push_str(&inline(written, sounds)),
                    Some(problem) => {
                        out.spoken.push_str(written);
                        out.problems.push(problem);
                    }
                }
            }
        }
    }
    out
}

/// The problem of one `pronounce` word: `written` must be one word, with no letter or digit
/// joined to it (`before` and `after` are the characters around it).
fn pronounce_problem(
    written: &str,
    before: Option<char>,
    after: Option<char>,
) -> Option<(&'static str, String, &'static str)> {
    let joined = |c: Option<char>| c.is_some_and(|c| c.is_alphanumeric() || c == ']');
    let is_wrong = written.is_empty()
        || written.contains(|c: char| c.is_whitespace() || c == '[' || c == ']')
        || joined(before)
        || joined(after);
    is_wrong.then(|| {
        (
            "pronounce-word",
            format!("pronounce: the written part must be one word: {written:?}"),
            "give one word with no space and no square bracket, and put a space or a mark between it and the words around it",
        )
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pronounce(written: &str, sounds: &str) -> SpokenPart {
        SpokenPart::Pronounce { written: written.into(), sounds: sounds.into() }
    }

    #[test]
    fn say_texts_keep_the_written_word_and_speak_the_reading() {
        let parts = [
            SpokenPart::Text("Its ".into()),
            pronounce("GB", "ˈdʒiː ˈbiː"),
            SpokenPart::Text(", not a pipe.".into()),
        ];
        let t = say_texts(&parts);
        assert_eq!(t.text, "Its GB, not a pipe.");
        assert_eq!(t.spoken, "Its [GB](/ˈdʒiː ˈbiː/), not a pipe.");
        assert!(t.problems.is_empty());
        let bad = [pronounce("lead pipes", "ˈlɛd ˈpaɪps")];
        let problems: Vec<String> = say_texts(&bad).problems.into_iter().map(|p| p.1).collect();
        assert_eq!(problems, ["pronounce: the written part must be one word: \"lead pipes\""]);
    }
}
