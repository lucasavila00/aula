//! The words of a cue whose reading is not clear (issue #495): `aula check` gives a note for each one.

use aula_timing::has_inline_form;
use aula_voice_g2p::neural::{Doubt, Guess, clean};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::lexicon::{self, FrontEnd};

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
}

/// The words of one narration text whose reading is not clear (issue #495), in the order of
/// the text: each use. `given` is the words of a script cue (`ScriptCue::words`), which the narrator
/// speaks joined with one space (`spoken`). A word that `pronounce` or
/// the project lexicon decides has the inline form in it, so it is never in the list. Each
/// other word is as it is written.
///
/// The G2P guesses each of them, or a part of it (`guesses`). A part of the text with no clear words is an error
/// ([`lexicon::unread_words`]), and not in the list.
pub(crate) fn unclear(
    given: &[String],
    guesses: &[Guess],
    front_end: FrontEnd,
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
        let kind = match guess?.doubt {
            Doubt::Unsure => UnclearKind::Unsure,
            Doubt::New => UnclearKind::Unknown,
        };
        Some(UnclearWord { word: lexicon::middle(word, front_end).to_string(), kind })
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
