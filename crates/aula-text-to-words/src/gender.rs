//! The gender of a number in Portuguese and Spanish: "duzentos" or "duzentas".
//!
//! `around.rs` has the article before the number and the noun after it. This file has the gender of one word.

use crate::facts::{Facts, has};
use crate::numbers::Gender::{self, Feminine, Masculine};
use crate::units;

/// The gender of a noun, or `None` when it is not known or has two ("o caixa" and "a caixa").
pub(crate) fn of_noun(word: &str, facts: &Facts) -> Option<Gender> {
    let word = word.to_lowercase();
    let line =
        |mark: char| facts.gender.nouns.lines().find(|line| line.starts_with(mark)).unwrap_or("");
    for (mark, gender) in [('M', Some(Masculine)), ('F', Some(Feminine)), ('?', None)] {
        if has(&line(mark)[1..], &word) {
            return gender;
        }
    }
    let ends = facts
        .gender
        .endings
        .iter()
        .flat_map(|(ends, gender)| ends.split(' ').map(move |end| (end, gender)));
    let fits = ends.filter(|(end, _)| word.len() > end.len() && word.ends_with(end));
    fits.max_by_key(|(end, _)| end.len())
        .and_then(|(_, gender)| *gender)
        .or_else(|| units::gender_of(&word, facts.language))
}

/// True for a word that can be a singular noun: "equipo", and not "compró" or "tienes".
fn can_be_noun(word: &str, facts: &Facts) -> bool {
    let listed = facts.gender.nouns.lines().any(|line| has(&line[1..], word));
    let mut ends = facts.gender.endings.iter().flat_map(|(ends, _)| ends.split(' '));
    listed || !word.ends_with('s') && ends.any(|end| word.ends_with(end))
}

/// The gender of the noun `word` after "1", or `None`. A verb can have the same ending ("el equipo 1 juega"), so a noun
/// in "-a" must be in the list. One that is also a verb needs a word before the number that the number does not name, such
/// as "de" or "tengo".
pub(crate) fn of_singular(word: &str, before: &str, next: &str, facts: &Facts) -> Option<Gender> {
    let is = |mark: char| {
        let line = facts.gender.nouns.lines().find(|line| line.starts_with(mark));
        line.is_some_and(|line| has(&line[1..], word))
    };
    let verb = is('V');
    let clear = match before {
        "só" | "sólo" | "solo" | "apenas" => false,
        // An item of a list: "2 latas, 1 pizca de sal".
        "" | "e" | "y" => next == "de",
        _ => has(facts.function_words, before) || !can_be_noun(before, facts),
    };
    if verb && !clear {
        return None;
    }
    if has(facts.gender.stressed, word) {
        return Some(Masculine);
    }
    if word.ends_with('a') && !verb && !['1', 'M', 'F'].into_iter().any(is) {
        return None;
    }
    of_noun(word, facts)
}
