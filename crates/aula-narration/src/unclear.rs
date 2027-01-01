//! The doubts about the text of a video: what the author must choose, or look at.
//!
//! `aula_text_to_words` and `aula_voice_g2p` find a doubt and give it as data. This module makes each text of it: the error
//! `say-unclear`, and the line with a reading that the author can copy ([`to_copy`]), which a note has too.

use aula_diagnostic::{Diagnostic, plural};
use aula_text_to_words::{self as words, Unclear};
use aula_timing::has_inline_form;
use aula_voice_g2p::first_word::TwoReadings;
use aula_voice_g2p::ipa;
use aula_voice_g2p::neural::{self, Guess, clean};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::lexicon::{self, FrontEnd};

/// The code of the error.
pub(crate) const CODE: &str = "say-unclear";

/// Where a text comes from: its errors say how to give a reading there.
#[derive(Clone, Copy, Debug)]
pub enum Source {
    /// A `say`: `pronounce` gives the reading.
    Say,
    /// A heading, or a text that a person gives to `aula speak`. It is one sentence, and `pronounce` gives the reading.
    Heading,
    /// The title, which is in `aula.json`: the video lexicon gives the reading.
    Title,
    /// A request for speech: `ipa` has the sounds of its words.
    Request,
}

/// One reading of a text.
struct Reading {
    /// Its words, when they are not the written ones.
    words: Option<String>,
    /// Its sounds in the standard IPA. `None`: no G2P read it.
    ipa: Option<String>,
}

/// True when the author can give the sounds of `text`: it is one word. The place of a word in `ipa` and a key of the lexicon
/// have no point.
fn can_have_sounds(source: Source, text: &str) -> bool {
    let is_word = !text.contains(|c: char| c.is_whitespace() || c == '[' || c == ']');
    match source {
        Source::Say | Source::Heading => is_word,
        Source::Request => is_word && !text.ends_with('.'),
        Source::Title => lexicon::is_project_key(text),
    }
}

/// What gives the sounds `ipa` to `word` in a `say`, or in the video lexicon for the title: the author can copy it as it is.
#[must_use]
pub fn to_copy(source: Source, word: &str, ipa: &str) -> String {
    match source {
        Source::Say | Source::Heading | Source::Request => {
            format!("pronounce({word:?}, {{ ipa: \"{ipa}\" }})")
        }
        Source::Title => format!("{word:?}: {{ ipa: \"{ipa}\" }}"),
    }
}

/// The error of `unclear`. `sounds` gives the standard IPA of the words of a reading.
pub(crate) fn of_text(
    Unclear { text, why, .. }: Unclear,
    source: Source,
    mut sounds: impl FnMut(&str) -> Option<String>,
) -> Diagnostic {
    match why {
        words::Why::Readings(readings) => {
            let reading = |words: String| Reading { ipa: sounds(&words), words: Some(words) };
            choose(source, &text, readings.into_iter().map(reading))
        }
        words::Why::Unread { reason, fix } => {
            let sounds = match source {
                _ if !can_have_sounds(source, &text) => String::new(),
                Source::Say | Source::Heading => {
                    format!("; or keep it in the captions with {}", to_copy(source, &text, "…"))
                }
                Source::Title => format!(
                    "; or keep it with {} in theme.narration.lexicon",
                    to_copy(source, &text, "…")
                ),
                Source::Request => {
                    "; or give its sounds in `ipa`, with the number of the word".to_owned()
                }
            };
            Diagnostic::error(format!("{text:?} is not clear: {reason}"))
                .code(CODE)
                .hint(format!("{fix}{sounds}"))
        }
        words::Why::InnerEnd => {
            let end = match source {
                Source::Say => "end the `say` there, and write the rest in the next one",
                Source::Heading | Source::Title => "write one sentence",
                Source::Request => "give each sentence as a text of its own",
            };
            let message = format!(
                "{text:?} is not clear: a sentence ends there, or its mark belongs to a short word"
            );
            Diagnostic::error(message).code(CODE).hint(format!("{end}; or write the full word"))
        }
    }
}

/// The error of a first word with two readings.
pub(crate) fn of_word(two: &TwoReadings, source: Source, front_end: FrontEnd) -> Diagnostic {
    let ipa = |symbols| Some(ipa::standard(front_end.language(), symbols));
    let readings = [&two.first, &two.name].map(|one| Reading { words: None, ipa: ipa(one) });
    choose(source, &two.word, readings.into_iter())
}

/// The error of `text`, which has each of `readings`: a line for each one.
fn choose(
    source: Source,
    text: &str,
    readings: impl ExactSizeIterator<Item = Reading>,
) -> Diagnostic {
    let has_sounds = can_have_sounds(source, text);
    let count = plural(readings.len(), "reading", "readings");
    let place = match source {
        Source::Title if has_sounds => ": give one in theme.narration.lexicon",
        _ => "",
    };
    let line = |(at, Reading { words, ipa }): (usize, Reading)| {
        let copied = ipa.filter(|_| has_sounds).map(|ipa| to_copy(source, text, &ipa));
        let line = match (copied, words) {
            (Some(line), None) => line,
            (Some(line), Some(words)) => format!("{line} for {words:?}"),
            (None, words) => format!("write {:?}", words.as_deref().unwrap_or(text)),
        };
        format!("\n  {}. {line}", at + 1)
    };
    let lines: String = readings.enumerate().map(line).collect();
    Diagnostic::error(format!("{text:?} has {count}{place}{lines}")).code(CODE)
}

/// Why the reading of a word is not clear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum UnclearKind {
    /// The G2P does not know it, and guesses.
    Unknown,
    /// The G2P is not sure of it.
    Unsure,
}

/// A word whose reading is not clear.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct UnclearWord {
    /// The word.
    pub word: String,
    /// Why it is not clear.
    pub kind: UnclearKind,
    /// The sounds that the voice gives it, in the standard IPA.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub ipa: Option<String>,
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`ScriptCue::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has the inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// The G2P guesses each of them, or a part of it (`guesses`). A part of the text with no clear words is an error
/// ([`lexicon::unread_words`]), and not in the list. `alone` gives the standard IPA of a word of which the G2P guesses only a
/// part.
pub(crate) fn unclear(
    given: &[String],
    guesses: &[Guess],
    front_end: FrontEnd,
    mut alone: impl FnMut(&str) -> Option<String>,
) -> Vec<UnclearWord> {
    let words: Vec<&str> = given.iter().map(String::as_str).collect();
    // The words as the G2P reads their letters.
    let said: Vec<String> = words.iter().map(|w| clean(w)).collect();
    let open = |i: usize| !has_inline_form(words[i]);
    // Each guess is a word or a whole part of one, and the guesses are in the order of the text:
    // `at` is the word and the byte in it after the last guess.
    let mut guessed: Vec<Option<&Guess>> = vec![None; words.len()];
    let mut at = (0, 0);
    for guess in guesses {
        let found = (at.0..words.len()).filter(|i| open(*i)).find_map(|i| {
            let from = if i == at.0 { at.1 } else { 0 };
            said[i][from..].match_indices(guess.word.as_str()).find_map(|(p, part)| {
                let (before, after) = (&said[i][..from + p], &said[i][from + p + part.len()..]);
                let whole = !before.ends_with(char::is_alphabetic)
                    && !after.starts_with(char::is_alphabetic);
                whole.then_some((i, from + p + part.len()))
            })
        });
        if let Some(found) = found {
            guessed[found.0].get_or_insert(guess);
            at = found;
        }
    }
    let unclear = guessed.into_iter().zip(words).filter_map(|(guess, word)| {
        let guess = guess?;
        let kind = match guess.doubt {
            neural::Doubt::Unsure => UnclearKind::Unsure,
            neural::Doubt::New => UnclearKind::Unknown,
        };
        let word = lexicon::middle(word, front_end);
        let ipa = if clean(word) == guess.word {
            Some(ipa::standard(front_end.language(), &guess.phonemes))
        } else {
            alone(word)
        };
        Some(UnclearWord { word: word.to_string(), kind, ipa })
    });
    unclear.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guess_is_of_the_written_word_that_has_it() {
        let list = |text: &str| text.split(' ').map(str::to_string).collect::<Vec<_>>();
        let guess = |word: &str, kind| Guess {
            word: word.to_string(),
            phonemes: "ɹˈʌn".to_string(),
            doubt: if kind == UnclearKind::Unsure {
                neural::Doubt::Unsure
            } else {
                neural::Doubt::New
            },
        };
        let (unknown, unsure) = (UnclearKind::Unknown, UnclearKind::Unsure);
        let words = list("jars [js](/x/) “Node.js” vello’s (vello), run");
        // "js" is not in "jars", and not the word with given phonemes.
        let guesses = [
            guess("js", unknown),
            guess("vello's", unknown),
            guess("vello", unknown),
            guess("run", unsure),
        ];
        let out =
            unclear(&words, &guesses, FrontEnd::British, |word| Some(format!("all of {word}")));
        let out: Vec<_> =
            out.iter().map(|u| (u.word.as_str(), u.kind, u.ipa.as_deref().unwrap())).collect();
        // The guess "js" has the sounds of a part of "Node.js".
        assert_eq!(
            out,
            [
                ("Node.js", unknown, "all of Node.js"),
                ("vello", unknown, "all of vello"),
                ("vello", unknown, "ˈɹʌn"),
                ("run", unsure, "ˈɹʌn"),
            ]
        );
    }
}
