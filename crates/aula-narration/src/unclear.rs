//! The doubts about the text of a video ([ADR 86](../../../docs/adr/86-unclear-text-is-an-error-an-unsure-sound-is-a-warning.md)).
//!
//! | Who has the doubt | What this module makes of it |
//! | --- | --- |
//! | `aula_text_to_words`: the text has no clear words | The error `say-unclear` |
//! | `aula_voice_g2p`: a word has sounds, and they can be wrong | The warning `sound-unclear` |
//!
//! Each of them has lines with sounds that the author can copy.
//!
//! A page that speaks a text can ask for silence in place of the error ([`OnUnclear`]).

use aula_diagnostic::{Diagnostic, plural};
use aula_text_to_words::{self as words, CLAUSE, FINAL, Unclear, without_closing};
use aula_timing::has_inline_form;
use aula_voice_g2p::capital::TwoReadings;
use aula_voice_g2p::ipa;
use aula_voice_g2p::neural::{self, Doubt, Guess, clean};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::lexicon::{self, FrontEnd, unread_words};
use crate::text::Reader;

/// The code of the error.
pub(crate) const CODE: &str = "say-unclear";

/// The code of the warning.
const SOUND_CODE: &str = "sound-unclear";

/// Where a text comes from: its errors say how to give a reading there.
#[derive(Clone, Copy, Debug)]
pub(crate) enum Source {
    /// A `say`: `pronounce` gives the reading.
    Say,
    /// A heading, or a text that a person gives to `aula speak`. It is one sentence, and `pronounce` gives the reading.
    Heading,
    /// The title, which is in `aula.json`: the video lexicon gives the reading.
    Title,
    /// A request for speech: `ipa` has the sounds of its words.
    Request,
}

/// What the voice of a page does with a part of a text that has no clear words. A video cannot choose: the part is always an
/// error.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum OnUnclear {
    /// The text is an error, and the voice says nothing of it.
    #[default]
    Error,
    /// A pause is in the place of the part, and the voice says all the other words.
    Silence,
}

/// True when `word` is not only marks.
pub(crate) fn has_letter(word: &str) -> bool {
    word.contains(char::is_alphanumeric)
}

/// A mark of a pause inside a sentence.
fn is_pause(c: char) -> bool {
    CLAUSE.contains(c) || c == '—'
}

/// The written words `words` of a sentence, with a comma in the place of each part that has no clear words. The mark of a
/// sentence that ends before the last word is a comma too.
pub(crate) fn silenced(mut words: Vec<String>, front_end: FrontEnd) -> Vec<String> {
    // A part can have the opening quotation mark of `"3/4 was 12"`. Without it, `12"` is not clear too, so the rest is read
    // again. Each turn takes a word or a mark away.
    loop {
        let read: Vec<&str> = words.iter().map(String::as_str).collect();
        let parts = unread_words(&read, front_end);
        if parts.is_empty() {
            return words;
        }
        let why = |at: usize| parts.iter().find(|(words, _)| words.contains(&at));
        words = with_pauses(&read, |at| why(at).map(|(_, part)| &part.why));
    }
}

/// `words` with one pause in the place of the words that are not clear: `unclear` says why one is not. The marks beside them are
/// in that pause, and the start and the end of the sentence have none.
fn with_pauses<'a>(
    words: &[&str],
    unclear: impl Fn(usize) -> Option<&'a words::Why>,
) -> Vec<String> {
    let mut out = vec![];
    // True after a part that is not clear, until the next word.
    let mut is_due = false;
    for (at, word) in words.iter().enumerate() {
        let why = unclear(at);
        let said = match why {
            Some(
                words::Why::Readings(_)
                | words::Why::Unread { .. }
                | words::Why::Short { .. }
                | words::Why::Letter { .. },
            ) => String::new(),
            Some(words::Why::InnerEnd) => without_end(word, |c| FINAL.contains(c)),
            None if is_due && !has_letter(word) => String::new(),
            None => (*word).to_owned(),
        };
        let is_said = !said.is_empty();
        if is_said && is_due {
            end_with(&mut out, ",");
            out.push(said.trim_start_matches(is_pause).to_owned());
        } else if is_said {
            out.push(said);
        }
        is_due = why.is_some() || (is_due && !is_said);
    }
    if let Some(last) = words.last().filter(|_| is_due) {
        let last = without_closing(last);
        end_with(&mut out, &last[last.trim_end_matches(|c| FINAL.contains(c)).len()..]);
    }
    out
}

/// `word` with no mark `is_mark` at its end. The closing marks after it stay: `go."` is `go"`. It is empty when it was only marks.
fn without_end(word: &str, is_mark: impl Fn(char) -> bool) -> String {
    let core = without_closing(word);
    match core.trim_end_matches(is_mark) {
        "" => String::new(),
        said => format!("{said}{}", &word[core.len()..]),
    }
}

/// Puts `mark` after the last of `words`, in place of a pause.
fn end_with(words: &mut Vec<String>, mark: &str) {
    while let Some(last) = words.pop() {
        let last = without_end(&last, is_pause);
        if !last.is_empty() {
            words.push(last + mark);
            return;
        }
    }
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
pub(crate) fn to_copy(source: Source, word: &str, ipa: &str) -> String {
    match source {
        Source::Say | Source::Heading | Source::Request => {
            format!("pronounce({word:?}, {{ ipa: \"{ipa}\" }})")
        }
        Source::Title => format!("{word:?}: {{ ipa: \"{ipa}\" }}"),
    }
}

/// What the author does when the letters `word` of a short form are a word or a name, with the sounds `ipa`. `has_point`: the
/// text has a point after them, which then ends the sentence. `has_rest`: more text comes after it.
fn letters_to_copy(
    source: Source,
    word: &str,
    ipa: &str,
    has_point: bool,
    has_rest: bool,
) -> String {
    let copy = match source {
        Source::Say | Source::Heading => to_copy(source, word, ipa),
        Source::Title => format!("{} in theme.narration.lexicon", to_copy(source, word, ipa)),
        Source::Request => {
            format!("give the sounds of {word:?} in `ipa`, with the number of the word")
        }
    };
    let (point, rest) = match source {
        _ if !has_point => (" ", ""),
        _ if !has_rest => (" and then the point, ", ""),
        Source::Say => {
            (" and then the point, ", ": end the `say` there, and write the rest in the next one")
        }
        Source::Heading | Source::Title => (" and no point, ", ""),
        Source::Request => (" and then the point, ", ": give the rest as a text of its own"),
    };
    format!("{copy}{point}for {word:?}{rest}")
}

/// The error of `unclear`. `reader` gives the sounds of the words of a reading.
pub(crate) fn of_text(
    Unclear { text, why, .. }: Unclear,
    source: Source,
    mut reader: Option<&mut Reader<'_>>,
) -> Diagnostic {
    match why {
        words::Why::Readings(readings) => {
            let has_sounds = can_have_sounds(source, &text);
            let count = plural(readings.len(), "reading", "readings");
            let place = match source {
                Source::Title if has_sounds => ": give one in theme.narration.lexicon",
                _ => "",
            };
            let line = |(at, words): (usize, &String)| {
                let line = match reader
                    .as_mut()
                    .and_then(|one| one.sounds(words))
                    .filter(|_| has_sounds)
                {
                    Some(ipa) => format!("{} for {words:?}", to_copy(source, &text, &ipa)),
                    None => format!("write {words:?}"),
                };
                format!("\n  {}. {line}", at + 1)
            };
            let lines: String = readings.iter().enumerate().map(line).collect();
            Diagnostic::error(format!("{text:?} has {count}{place}{lines}")).code(CODE)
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
        words::Why::Short { full, word, has_rest } => {
            let lines = full.iter().map(|full| format!("write {full:?}"));
            let word_line = word.as_deref().map(|word| {
                let ipa = reader.as_mut().and_then(|one| one.letters(word));
                let ipa = ipa.unwrap_or_else(|| "…".to_owned());
                letters_to_copy(source, word, &ipa, text.ends_with('.'), has_rest)
            });
            let lines: Vec<String> = lines.chain(word_line).collect();
            let what = match &word {
                Some(word) if text.ends_with('.') => {
                    format!("is a short form, or the word {word:?} and the end of the sentence")
                }
                Some(word) => format!("is a short form, or the word {word:?}"),
                None if full.len() > 1 => "is a short form of more than one word".to_owned(),
                None => "is a short form".to_owned(),
            };
            let message = if let [_] = &lines[..] {
                format!("{text:?} {what}. Write {:?}", full[0])
            } else {
                let lines = lines.iter().enumerate();
                let lines: String =
                    lines.map(|(at, line)| format!("\n  {}. {line}", at + 1)).collect();
                format!("{text:?} {what}. Pick one:{lines}")
            };
            Diagnostic::error(message).code(CODE)
        }
        words::Why::Letter { number, letter, after } => {
            // An entry of the lexicon is for each `V` of the video, so a title has the words of the number.
            let has_sounds = !matches!(source, Source::Title | Source::Request);
            let mut lines: Vec<String> = Vec::new();
            for words in &number {
                let ipa = reader.as_mut().and_then(|one| one.sounds(words));
                lines.push(match ipa.filter(|_| has_sounds) {
                    Some(ipa) => format!("{} for {words:?}", to_copy(source, &letter, &ipa)),
                    None => format!("write {words:?}"),
                });
            }
            let ipa = reader.as_mut().and_then(|one| one.letters(&letter));
            let ipa = ipa.unwrap_or_else(|| "…".to_owned());
            let itself = letters_to_copy(source, &letter, &ipa, false, false);
            let what = match after {
                None => {
                    lines.push(format!("{itself}, the letter"));
                    format!("{letter:?} is a Roman number or a letter")
                }
                Some(before) => {
                    lines.push(format!("{itself}, the word; or write \"{before}, {letter}\""));
                    format!("{letter:?} after {before:?} is a Roman number or the word {letter:?}")
                }
            };
            let lines = lines.iter().enumerate();
            let lines: String = lines.map(|(at, line)| format!("\n  {}. {line}", at + 1)).collect();
            Diagnostic::error(format!("{what}. Pick one:{lines}")).code(CODE)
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

/// A word whose sounds can be wrong.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct UnclearWord {
    /// The word.
    pub word: String,
    /// The warning `sound-unclear`, with the sounds that the voice of aula gives the word.
    #[ts(type = "Diagnostic")]
    pub warning: Diagnostic,
}

impl UnclearWord {
    fn new(word: &str, message: String) -> Self {
        let warning = Diagnostic::warning(message).code(SOUND_CODE).hint(
            "aula gives this warning whatever the narrator is, and a word that is hard for aula is usually hard for other voices too: listen to it with aula speak, then give its right sounds with pronounce or in the video lexicon, and each voice is likely to say it right the first time",
        );
        Self { word: word.to_owned(), warning }
    }

    /// A word that can be a name or another word, at a place where its capital letter does not say which one.
    pub(crate) fn name(two: &TwoReadings, source: Source, front_end: FrontEnd) -> Self {
        let line =
            |sounds| to_copy(source, &two.word, &ipa::standard(front_end.language(), sounds));
        let (said, other) = (line(&two.said), line(&two.other));
        let what = if two.is_name { "name" } else { "other word" };
        let message = format!(
            "{:?} can be a name or another word, and its capital letter does not say which one: the voice of aula says {said}; the {what} is {other}",
            two.word
        );
        Self::new(&two.word, message)
    }

    /// A word that the G2P guesses. `ipa` has its sounds.
    fn guess(word: &str, doubt: neural::Doubt, ipa: Option<String>, source: Source) -> Self {
        let why = match doubt {
            neural::Doubt::New => "aula does not know it, and guesses how it sounds",
            neural::Doubt::Unsure => "aula is not sure how it sounds here",
        };
        let line = ipa.map(|ipa| format!(": {}", to_copy(source, word, &ipa)));
        Self::new(word, format!("{word:?}: {why}{}", line.unwrap_or_default()))
    }
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use, with the number of the word. `given` is the words of a script cue (`ScriptCue::words`), which the narrator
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
    source: Source,
    front_end: FrontEnd,
    mut alone: impl FnMut(&str) -> Option<String>,
) -> Vec<(usize, Doubt, UnclearWord)> {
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
    let unclear = guessed.into_iter().zip(words).enumerate().filter_map(|(at, (guess, word))| {
        let guess = guess?;
        let word = lexicon::middle(word, front_end);
        let ipa = if clean(word) == guess.word {
            Some(ipa::standard(front_end.language(), &guess.phonemes))
        } else {
            alone(word)
        };
        Some((at, guess.doubt, UnclearWord::guess(word, guess.doubt, ipa, source)))
    });
    unclear.collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_guess_is_of_the_written_word_that_has_it() {
        let list = |text: &str| text.split(' ').map(str::to_string).collect::<Vec<_>>();
        let guess = |word: &str, doubt| Guess {
            word: word.to_string(),
            phonemes: "ɹˈʌn".to_string(),
            doubt,
        };
        let (unknown, unsure) = (neural::Doubt::New, neural::Doubt::Unsure);
        let words = list("jars [js](/x/) “Node.js” vello’s (vello), run");
        // "js" is not in "jars", and not the word with given phonemes.
        let guesses = [
            guess("js", unknown),
            guess("vello's", unknown),
            guess("vello", unknown),
            guess("run", unsure),
        ];
        let alone = |word: &str| Some(format!("all of {word}"));
        let out = unclear(&words, &guesses, Source::Say, FrontEnd::British, alone);
        let out: Vec<_> = out.iter().map(|(at, _, one)| (*at, &*one.warning.message)).collect();
        let new = "aula does not know it, and guesses how it sounds: pronounce";
        // The guess "js" has the sounds of a part of "Node.js".
        assert_eq!(
            out,
            [
                (2, &*format!("\"Node.js\": {new}(\"Node.js\", {{ ipa: \"all of Node.js\" }})")),
                (3, &*format!("\"vello\": {new}(\"vello\", {{ ipa: \"all of vello\" }})")),
                (4, &*format!("\"vello\": {new}(\"vello\", {{ ipa: \"ˈɹʌn\" }})")),
                (
                    5,
                    "\"run\": aula is not sure how it sounds here: pronounce(\"run\", { ipa: \"ˈɹʌn\" })"
                ),
            ]
        );
    }
}
