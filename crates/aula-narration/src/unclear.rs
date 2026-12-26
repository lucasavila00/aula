//! The words of a cue whose reading is not clear (issue #495): `aula check` gives a note for each one.

use aula_voice_g2p::neural::{Doubt, Guess, clean};
use aula_voice_g2p::spoken::{self, Sure};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::lexicon::{self, FrontEnd};

/// Why the reading of a word is not clear.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
#[serde(rename_all = "lowercase")]
pub enum UnclearKind {
    /// It has two readings, and the context decides. aula gives it one.
    Ambiguous,
    /// The G2P does not know it, and guesses.
    Unknown,
    /// The G2P is not sure of it.
    Unsure,
    /// It has a digit or a sign that no rule of aula reads.
    Unread,
}

/// A word whose reading is not clear.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize, TS)]
pub struct UnclearWord {
    /// The word.
    pub word: String,
    /// Why it is not clear.
    pub kind: UnclearKind,
    /// The reading that aula gives it, in words.
    #[serde(skip_serializing_if = "Option::is_none")]
    #[ts(optional = nullable)]
    pub reading: Option<String>,
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`Cue::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has the inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// - Ambiguous: it has two readings, and the spoken step (`3:00`) or aula's lexicon (`sin`, in English) takes one.
///   Its reading is in words.
/// - Unread: it has a digit or a sign, and no rule of the spoken step reads all of it (`Ca2+`). Its reading is in
///   words, or empty when the voice says nothing (`__`).
/// - Unknown or unsure: the G2P guesses it, or a part of it (`guesses`).
///
/// Every language takes this path.
pub(crate) fn unclear(
    given: &[String],
    guesses: &[Guess],
    front_end: FrontEnd,
) -> Vec<UnclearWord> {
    let words: Vec<&str> = given.iter().map(String::as_str).collect();
    // The words as the G2P reads their letters.
    let said: Vec<String> = words.iter().map(|w| clean(w)).collect();
    let open = |i: usize| !aula_stage::has_inline_form(words[i]);
    // A part of a reading that is an error: it has a finding of its own.
    let broken =
        |w: &str| w.contains("](") || w.contains('ˈ') || w.contains('[') != w.contains(']');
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
            if !broken(words[found.0]) {
                guessed[found.0].get_or_insert(guess);
            }
            at = found;
        }
    }
    let read = lexicon::read(&words, front_end);
    let mut out = Vec::new();
    for i in (0..words.len()).filter(|i| open(*i)) {
        let mut word = lexicon::middle(words[i], front_end).to_string();
        let (_, core, trail) = spoken::marks(words[i]);
        if spoken::is_factorial(core, trail) {
            // The sign of `n!` is an end mark, and it is why the word is not clear.
            word.push('!');
        }
        let said = &read[i];
        let kind = match said.sure {
            Sure::Read => None,
            Sure::Guess => Some(UnclearKind::Ambiguous),
            Sure::Unread => (!broken(words[i])).then_some(UnclearKind::Unread),
        };
        let list = (front_end == FrontEnd::British).then_some(words[i]);
        if let Some(reading) = list.and_then(lexicon::ambiguous) {
            out.push(UnclearWord {
                word,
                kind: UnclearKind::Ambiguous,
                reading: Some(reading.to_string()),
            });
        } else if let Some(kind) = kind {
            let reading = spoken::marks(&said.words).1.to_string();
            out.push(UnclearWord { word, kind, reading: Some(reading) });
        } else if let Some(guess) = guessed[i] {
            out.push(UnclearWord {
                word,
                kind: match guess.doubt {
                    Doubt::Unsure => UnclearKind::Unsure,
                    Doubt::New => UnclearKind::Unknown,
                },
                reading: None,
            });
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_english_ambiguous_list_does_not_read_a_portuguese_cue() {
        // `GB` and `sin` are ambiguous in English; in Portuguese no list gives them a reading.
        let words: Vec<String> = ["GB", "sin", "coração"].iter().map(|s| s.to_string()).collect();
        let out = unclear(&words, &[], FrontEnd::Portuguese);
        assert!(out.is_empty());
    }

    #[test]
    fn a_number_or_a_sign_that_no_rule_reads_is_unclear() {
        let words = "(Ca2+), at 3:00 on 24/7. [x/y](/ks/) ipv4 UTF-8 10 - 3 is (n!).";
        let words: Vec<String> = words.split(' ').map(str::to_string).collect();
        let out = unclear(&words, &[], FrontEnd::British);
        let out: Vec<_> =
            out.iter().map(|u| (u.word.as_str(), u.kind, u.reading.as_deref().unwrap())).collect();
        assert_eq!(
            out,
            [
                ("Ca2+", UnclearKind::Unread, "Ca two"),
                ("3:00", UnclearKind::Ambiguous, "three o'clock"),
                ("24/7", UnclearKind::Unread, "twenty four seven"),
                ("-", UnclearKind::Unread, "-"),
                ("n!", UnclearKind::Unread, "n"),
            ]
        );
    }

    #[test]
    fn a_guess_is_of_the_written_word_that_has_it() {
        let list = |text: &str| text.split(' ').map(str::to_string).collect::<Vec<_>>();
        let guess = |word: &str, kind| Guess {
            word: word.to_string(),
            phonemes: String::new(),
            doubt: if kind == UnclearKind::Unsure { Doubt::Unsure } else { Doubt::New },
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
        let out = unclear(&words, &guesses, FrontEnd::British);
        let out: Vec<_> = out.iter().map(|u| (u.word.as_str(), u.kind)).collect();
        assert_eq!(
            out,
            [("Node.js", unknown), ("vello", unknown), ("vello", unknown), ("run", unsure),]
        );
    }
}
