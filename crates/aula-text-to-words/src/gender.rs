//! The gender of a number in Portuguese and Spanish: "duzentos" or "duzentas".
//!
//! An article before the number decides, or the noun after it. A number that names itself is masculine: "página 21",
//! a list of numbers, a year. With none of these, both forms are possible, and it is an error.

use crate::Language;
use crate::facts::{Facts, has};
use crate::forms::{Found, Number};
use crate::marks::{ends, plain};
use crate::numbers::Gender::{self, Feminine, Itself, Masculine};
use crate::numbers::cardinal;
use crate::unclear::{No, Why, YEAR_QUANTITY};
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

/// The gender of the noun `word` after "1", or `None`. A verb can have the same ending ("el equipo 1 juega"), so a noun
/// in "-a" must be in the list, and one that is also a verb needs a word such as "de" or "com" before the number.
fn of_singular(word: &str, before: &str, next: &str, facts: &Facts) -> Option<Gender> {
    let is = |mark: char| {
        let line = facts.gender.nouns.lines().find(|line| line.starts_with(mark));
        line.is_some_and(|line| has(&line[1..], word))
    };
    let verb = is('V');
    let clear = match before {
        "só" | "sólo" | "solo" | "apenas" => false,
        // An item of a list: "2 latas, 1 pizca de sal".
        "" | "e" | "y" => next == "de",
        _ => has(facts.function_words, before),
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

/// What is after a number.
#[derive(Clone, Copy)]
enum After {
    Noun(Gender),
    /// A word that is no noun that aula knows.
    Unknown,
    /// The number has no noun.
    End,
}

/// The gender of the number `number` of the form `found`.
pub(crate) fn of(number: &Number, found: &Found<'_>) -> Result<Gender, No> {
    let facts = found.facts;
    let words = |gender| cardinal(number.whole, facts.language, gender);
    if number.decimals.is_some() || words(Masculine) == words(Feminine) {
        return Ok(Itself);
    }
    let before = found.word_before().to_lowercase();
    let year = is_year(number, found, &before);
    if has(facts.gender.named, &before) && !year || before_era(found) {
        return Ok(Itself);
    }
    let article = [(facts.gender.feminine, Feminine), (facts.gender.masculine, Masculine)];
    let article =
        article.into_iter().find(|(list, _)| has(list, &before)).map(|(_, gender)| gender);
    let (after, listed) = after(number, found, &before);
    match (article, after) {
        _ if year && !found.trail.is_empty() => Ok(Itself),
        _ if year => match after {
            After::Noun(gender) if words(gender) != words(Itself) => {
                YEAR_QUANTITY.refuse(facts.language)
            }
            _ => Ok(Itself),
        },
        (Some(Feminine), _) => Ok(Feminine),
        (Some(_), After::End) => Ok(Itself),
        // "os 200 caixas": the article decides. "los 21" can be "veintiún" or "veintiuno".
        (Some(_), After::Noun(Feminine) | After::Unknown) if words(Masculine) == words(Itself) => {
            Ok(Masculine)
        }
        (None, After::Noun(gender)) | (Some(_), After::Noun(gender @ (Masculine | Itself))) => {
            Ok(gender)
        }
        (None, After::End) if listed => Ok(Itself),
        _ => {
            let (one, other, unknown) = match article {
                Some(_) => (words(Masculine), words(Itself), "the word after it"),
                None => (words(Itself), words(Feminine), "the gender of its noun"),
            };
            Err(No::Unclear(Why {
                reason: format!(
                    "the number is \"{one}\" or \"{other}\", and aula does not know {unknown}"
                ),
                fix: format!("write \"{one}\" or \"{other}\" in words"),
            }))
        }
    }
}

/// True for four digits with no mark after a word such as "em" or "desde", or in brackets. "Um total de 1500" is no year.
fn is_year(number: &Number, found: &Found<'_>, before: &str) -> bool {
    let four = number.plain && (1000..2100).contains(&number.whole);
    let gender = &found.facts.gender;
    let counted = before == "de" && has(gender.counts, &plain(found.word(-2)).to_lowercase());
    let range = found.name == "range of years";
    let second = matches!(before, "e" | "y" | "a") && {
        let first = plain(found.word(-2));
        first.len() == 4
            && first.starts_with(['1', '2'])
            && first.bytes().all(|b| b.is_ascii_digit())
    };
    four && (range
        || second
        || has(gender.before_year, before) && !counted
        || found.lead.contains('(') && found.trail.contains(')')
        || matches!(before, "entre") && plain(found.word(found.count as isize + 1)).len() == 4)
}

/// The year 476 of "476 d.C.".
fn before_era(found: &Found<'_>) -> bool {
    let next = found.next().replace(' ', "");
    ["a.C", "d.C"].iter().any(|era| next.starts_with(era))
        || matches!(&*next, "a." | "d.") && found.word(found.count as isize + 1).starts_with("C.")
}

/// True for a word that is a number: `3`, `1,5`, `10–20`.
fn is_number(word: &str) -> bool {
    word.starts_with(|c: char| c.is_ascii_digit())
        && word.chars().all(|c| c.is_ascii_digit() || ".,–-".contains(c))
}

/// The parts of a day: "2 da tarde".
const HOURS: &str = "manhã tarde noite madrugada mañana noche";

/// What is after the number, and true when it is in a list or a range of numbers: "1, 2 e 3", "de 1 a 22".
fn after(number: &Number, found: &Found<'_>, before: &str) -> (After, bool) {
    let facts = found.facts;
    let joins = |word: &str| {
        matches!(word, "a" | "ou" | "e" | "o" | "y" | "u" | "até" | "hasta" | "al" | "ao")
    };
    let previous = found.word(-1);
    let mut listed = is_number(plain(previous)) && previous.ends_with(',')
        || joins(before) && is_number(plain(found.word(-2)))
        || found.name == "range";
    let word = |at: usize| found.word((found.count + at) as isize);
    let lower = |at: usize| plain(word(at)).to_lowercase();
    if !found.trail.is_empty() && !(found.trail == "," && is_number(&lower(0))) {
        return (After::End, listed);
    }
    let mut at = 0;
    // "uno de los" and "veintiuno o veintidós años": the number is not beside its noun.
    let mut beside = true;
    // The gender that an adjective shows: "2 novas".
    let mut shown = None;
    loop {
        let (raw, one, two) = (word(at), lower(at), lower(at + 1));
        let end = shown.map_or(After::End, After::Noun);
        if raw.is_empty() || raw.starts_with(['(', '"', '“', '«', '—', '–']) {
            return (end, listed);
        }
        if is_number(&one) {
            (listed, beside) = (true, false);
            if ends(raw) && !(raw.ends_with(',') && is_number(&two)) {
                return (After::End, listed);
            }
            at += 1;
        } else if joins(&one) && is_number(&two) {
            at += 1;
        } else if matches!(&*one, "em" | "en" | "de") && two == "cada" && is_number(&lower(at + 2))
        {
            at += 3;
            if ends(word(at - 1)) {
                return (After::Unknown, false);
            }
        } else if one == "da" && has(HOURS, &two)
            || one == "de" && two == "la" && has(HOURS, &lower(at + 2))
        {
            return (After::Noun(Feminine), listed);
        } else if matches!(&*one, "das" | "dos") || one == "de" && matches!(&*two, "las" | "los") {
            let feminine = one == "das" || two == "las";
            return (After::Noun(if feminine { Feminine } else { Itself }), listed);
        } else if has(facts.gender.adjectives, &one) {
            shown = match () {
                () if one.ends_with("as") || one.ends_with('a') => Some(Feminine),
                () if one.ends_with("os") || one.ends_with('o') => Some(Masculine),
                () => shown,
            };
            at += 1;
            if ends(raw) {
                return (shown.map_or(After::End, After::Noun), listed);
            }
        } else if has(facts.function_words, &one)
            || !one.chars().all(|c| c.is_alphabetic() || "'’-".contains(c))
        {
            return (end, listed);
        } else {
            let noun = one.split('-').next().unwrap_or(&one);
            let unit = units::unit(plain(raw), facts.language).map(|unit| unit.gender);
            let gender = match number.whole {
                _ if unit.is_some() => unit,
                1 => of_singular(noun, before, &two, facts),
                _ if noun.ends_with('s') || noun.ends_with("bit") => of_noun(noun, facts),
                _ => None,
            };
            let gender =
                gender.map(|gender| if gender == Masculine && !beside { Itself } else { gender });
            return (gender.map_or(After::Unknown, After::Noun), listed);
        }
    }
}

/// The feminine of half before the noun of the fraction: "meia xícara", "media taza".
pub(crate) fn half(noun: &str, language: Language) -> Option<Gender> {
    of_singular(&noun.to_lowercase(), "de", "", Facts::of(language))
}
