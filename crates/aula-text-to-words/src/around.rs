//! The one file that sees the words beside a form.
//!
//! A rule gives all the readings of its own characters. Here, the words and the marks around them remove the readings that the
//! grammar makes impossible. Nothing here adds a reading or picks one.

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{Facts, has};
use crate::forms::{Counted, Reading, Sense};
use crate::gender::{of_noun, of_singular};
use crate::marks::{ends, plain};
use crate::numbers::Gender::{self, Feminine, Itself, Masculine};
use crate::numbers::cardinal;
use crate::unclear::{FACTORIAL, INCHES, Refusal};
use crate::units;

/// A form and what is around it.
pub(crate) struct Around<'a> {
    pub(crate) facts: &'static Facts,
    pub(crate) lead: &'a str,
    pub(crate) text: &'a str,
    pub(crate) trail: &'a str,
    /// The written words of the sentence.
    pub(crate) all: &'a [&'a str],
    /// The first written word of the form, and how many it has.
    pub(crate) first: usize,
    pub(crate) count: usize,
}

/// A grammar reason to remove a reading.
pub(crate) struct Removal {
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) reason: &'static str,
    /// A text that is clear for this reason, and its words.
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) example: (Language, &'static str, &'static str),
    pub(crate) impossible: fn(&Around<'_>, &Reading) -> bool,
}

const fn removal(
    reason: &'static str,
    example: (Language, &'static str, &'static str),
    impossible: fn(&Around<'_>, &Reading) -> bool,
) -> Removal {
    Removal { reason, example, impossible }
}

#[rustfmt::skip]
pub(crate) const REMOVALS: &[Removal] = &[
    removal("After \"in\", \"since\" or a month, and in brackets, a number that counts no noun is a year.",
        (English, "It began in 1999.", "It began in nineteen ninety nine."),
        |around, one| one.sense == Sense::Quantity && around.is_english_year()),
    removal("A number before its noun counts, and a code counts nothing.",
        (English, "It has 404 pages.", "It has four hundred and four pages."),
        |around, one| one.sense == Sense::Code && around.counts() && !around.can_be_subject()),
    removal("\"A\" and \"an\" come before a singular.",
        (English, "It is a 16 GB stick.", "It is a sixteen gigabyte stick."),
        |around, one| one.sense == Sense::Many && around.is_after_a()),
    removal("A unit is singular after \"per\", \"each\" or a singular article, and before its number.",
        (Portuguese, "Fica no km 5.", "Fica no quilômetro cinco."),
        |around, one| one.sense == Sense::ManyAlone && (around.is_after_singular() || around.is_before_number())),
    removal("After a plural article or a number in words, a unit is plural.",
        (Portuguese, "Conte os km.", "Conte os quilômetros."),
        |around, one| one.sense == Sense::OneAlone && around.is_after_plural()),
    removal("A singular unit or currency after its number stands before a noun.",
        (English, "The stick has 16 GB.", "The stick has sixteen gigabytes."),
        |around, one| one.sense == Sense::One && !around.is_after_a() && !around.can_have_noun()),
    removal("A number has the gender of its article or of its noun. A number with no noun is masculine.",
        (Portuguese, "São 200 mulheres.", "São duzentas mulheres."),
        |around, one| matches!(one.sense, Sense::Gender(gender, number) if !around.genders(number).contains(&gender))),
    removal("A round number of millions has \"de\" before its noun, and only there.",
        (Portuguese, "Temos 4.000.000 livros.", "Temos quatro milhões de livros."),
        |around, one| match one.sense {
            Sense::Million(true) => !around.counts(),
            Sense::Million(false) => around.counts() && !around.can_have_verb(),
            _ => false,
        }),
    removal("\"Primer\" stands before a masculine noun, and \"primero\" in each other place.",
        (Spanish, "El 1.º capítulo.", "El primer capítulo."),
        |around, one| matches!(one.sense, Sense::Ordinal(gender) if !around.genders_of_ordinal().contains(&gender))),
    removal("A half has the gender of its noun. With no noun, it is masculine.",
        (Portuguese, "Use ½ xícara.", "Use meia xícara."),
        |around, one| matches!(one.sense, Sense::Half(gender) if !around.genders_of_half().contains(&gender))),
    removal("The noun of a number and a half stands between the two.",
        (Portuguese, "São 2½.", "São dois e meio."),
        |around, one| one.sense == Sense::BeforeNoun && around.noun().is_none()),
    removal("A day has one article.",
        (English, "We met on 2 May.", "We met on the second of May."),
        |around, one| matches!(one.sense, Sense::Article(has_article) if has_article == around.is_determined())),
    removal("An hour is feminine, and it has an article.",
        (Portuguese, "Começa às 2:30.", "Começa às duas e trinta."),
        |around, one| one.sense == Sense::NoHour && around.is_after_feminine()),
    removal("A Roman number comes after a name.",
        (Portuguese, "Ela tomou vitamina I.", "Ela tomou vitamina I."),
        |around, one| one.sense == Sense::Roman && !around.is_after_name()),
    removal("A pair of numbers is in brackets.",
        (Portuguese, "São 2,2.", "São dois vírgula dois."),
        |around, one| one.sense == Sense::Pair && !around.is_in_brackets()),
];

/// What is after a number.
#[derive(Clone, Copy)]
enum After {
    Noun(Gender),
    /// A word that is no noun that aula knows.
    Unknown,
    /// The number has no noun.
    End,
}

/// The parts of a day: "2 da tarde".
const HOURS: &str = "manhã tarde noite madrugada mañana noche";

/// The adjectives after a measure: "5 km long".
const MEASURES: &str = "long wide high deep tall thick old";

/// True for a word that is a number: `3`, `1,5`, `10–20`.
fn is_number(word: &str) -> bool {
    word.starts_with(|c: char| c.is_ascii_digit())
        && word.chars().all(|c| c.is_ascii_digit() || ".,–-".contains(c))
}

/// True for `1914`.
fn is_year_number(word: &str) -> bool {
    word.len() == 4
        && word.starts_with(['1', '2'])
        && word.bytes().all(|byte| byte.is_ascii_digit())
}

impl<'a> Around<'a> {
    /// The readings that the grammar leaves.
    pub(crate) fn remove(&self, readings: &mut Vec<Reading>) {
        readings.retain(|one| !REMOVALS.iter().any(|removal| (removal.impossible)(self, one)));
    }

    /// The written word at `at`: 0 is the first one of the form, and -1 the one before it. Empty past the ends.
    fn word(&self, at: isize) -> &'a str {
        self.first.checked_add_signed(at).and_then(|at| self.all.get(at)).copied().unwrap_or("")
    }

    /// The written word at `at` after the form.
    fn after(&self, at: usize) -> &'a str {
        self.word((self.count + at) as isize)
    }

    /// The word before the form in the same clause, with no marks and no capital.
    fn before(&self) -> String {
        let word = self.word(-1);
        if ends(word) { String::new() } else { plain(word).to_lowercase() }
    }

    /// The word after the form in the same clause, when it can be a noun.
    fn noun(&self) -> Option<String> {
        let word = plain(self.after(0)).to_lowercase();
        let is_noun = self.trail.is_empty()
            && self.after(0).starts_with(char::is_alphabetic)
            && !has(self.facts.function_words, &word);
        is_noun.then_some(word)
    }

    fn is_in_brackets(&self) -> bool {
        self.lead.contains('(') && self.trail.contains(')')
    }

    fn is_english_year(&self) -> bool {
        let word = self.before();
        let month = self.facts.months.iter().any(|month| month.to_lowercase() == word);
        let second = matches!(&*word, "and" | "to") && is_year_number(plain(self.word(-2))) && {
            let first = Around { first: self.first - 2, count: 1, trail: "", lead: "", ..*self };
            first.is_english_year()
        };
        let word = has(self.facts.gender.before_year, &word) || month || second;
        (word || self.is_in_brackets()) && !self.counts()
    }

    /// True when the number counts the noun after it. In English, adjectives can be before the noun: "1024 different small files".
    fn counts(&self) -> bool {
        let facts = self.facts;
        if !self.trail.is_empty() {
            return false;
        }
        let english = facts.language == English;
        for at in 0..3 {
            let raw = self.after(at);
            let word = plain(raw);
            let small = word.to_lowercase();
            if at == 0 && facts.scales.iter().any(|(scale, _)| *scale == word) {
                return true;
            }
            if has(facts.function_words, &small) {
                return false;
            }
            let singular = ["ss", "us", "is", "'s", "’s"];
            let plural = word.len() > 3
                && word.ends_with('s')
                && !(english && singular.iter().any(|end| word.ends_with(end)));
            if plural || has(facts.plurals, &small) {
                return true;
            }
            // An adjective: "1024 different small files".
            if ends(raw) || !english && !has(facts.gender.adjectives, &small) {
                return false;
            }
        }
        false
    }

    /// True when the word after the form can be a verb: "somos".
    fn can_have_verb(&self) -> bool {
        let word = plain(self.after(0)).to_lowercase();
        word.ends_with("mos") && of_noun(&word, self.facts).is_none()
    }

    /// True when a word after the form can be a noun that a singular unit belongs to: "a 5 km walk", and not "5 km long".
    fn can_have_noun(&self) -> bool {
        if !self.trail.is_empty() {
            return false;
        }
        let at = usize::from(has(MEASURES, &plain(self.after(0)).to_lowercase()));
        if at == 1 && ends(self.after(0)) {
            return false;
        }
        self.after(at).starts_with(char::is_alphabetic)
            && !has(self.facts.function_words, &plain(self.after(at)).to_lowercase())
    }

    /// "404 shows the page": an English number at the start of a clause can have a verb after it.
    fn can_be_subject(&self) -> bool {
        self.facts.language == English && self.before().is_empty()
    }

    fn is_after_a(&self) -> bool {
        self.facts.language == English && has("a an", &self.before())
    }

    fn is_after_singular(&self) -> bool {
        let one = match self.facts.language {
            English => "a an per each one",
            Portuguese => "por cada um uma o ao do no",
            Spanish => "por cada un una el al del",
        };
        has(one, &self.before())
    }

    fn is_after_plural(&self) -> bool {
        let facts = self.facts;
        let before = self.before();
        let article = before.ends_with('s')
            && (has(facts.gender.masculine, &before) || has(facts.gender.feminine, &before));
        let number = (2..=100).any(|number| cardinal(number, facts.language, Itself) == before);
        // "a forty kWh battery".
        article || number && !(facts.language == English && self.can_have_noun())
    }

    fn is_before_number(&self) -> bool {
        self.trail.is_empty() && self.after(0).starts_with(|c: char| c.is_ascii_digit())
    }

    /// "the 2 May meeting" has its "the".
    fn is_determined(&self) -> bool {
        let before = self.before();
        has("the a an this that each every my your his her its our their", &before)
            || before.ends_with("'s")
            || before.ends_with("’s")
    }

    fn is_after_feminine(&self) -> bool {
        has(self.facts.gender.feminine, &self.before())
    }

    /// "Carlos I".
    fn is_after_name(&self) -> bool {
        let before = self.word(-1);
        let name = plain(before);
        !ends(before)
            && name.starts_with(char::is_uppercase)
            && name.chars().nth(1).is_some_and(char::is_lowercase)
    }

    fn genders_of_half(&self) -> Vec<Gender> {
        let Some(noun) = self.noun() else { return vec![Masculine] };
        match of_singular(&noun, "de", "", self.facts) {
            Some(Feminine) => vec![Feminine],
            Some(_) => vec![Masculine],
            None => vec![Masculine, Feminine],
        }
    }

    /// `Masculine` is "primer", and `Itself` is "primero".
    fn genders_of_ordinal(&self) -> Vec<Gender> {
        let Some(noun) = self.noun() else { return vec![Itself] };
        match of_noun(&noun, self.facts) {
            Some(Feminine) => vec![Itself],
            Some(_) => vec![Masculine],
            None => vec![Masculine, Itself],
        }
    }

    /// The genders that the number `number` can have.
    fn genders(&self, number: Counted) -> Vec<Gender> {
        let facts = self.facts;
        let words = |gender| cardinal(number.whole, facts.language, gender);
        let before = self.before();
        let year = self.is_year(number, &before);
        if has(facts.gender.named, &before) && !year || self.is_before_era() {
            return vec![Itself];
        }
        let article = [(facts.gender.feminine, Feminine), (facts.gender.masculine, Masculine)];
        let article =
            article.into_iter().find(|(list, _)| has(list, &before)).map(|(_, gender)| gender);
        let (after, listed) = self.after_number(number, &before);
        match (article, after) {
            _ if year && !self.trail.is_empty() => vec![Itself],
            _ if year => match after {
                // A year or a quantity.
                After::Noun(gender) if words(gender) != words(Itself) => vec![Itself, gender],
                _ => vec![Itself],
            },
            (Some(Feminine), _) => vec![Feminine],
            (Some(_), After::End) => vec![Itself],
            // "os 200 caixas": the article decides. "los 21" can be "veintiún" or "veintiuno".
            (Some(_), After::Noun(Feminine) | After::Unknown)
                if words(Masculine) == words(Itself) =>
            {
                vec![Masculine]
            }
            (None, After::Noun(gender)) | (Some(_), After::Noun(gender @ (Masculine | Itself))) => {
                vec![gender]
            }
            (None, After::End) if listed => vec![Itself],
            (Some(_), _) => vec![Masculine, Itself],
            (None, _) => vec![Itself, Feminine],
        }
    }

    /// True for four digits with no mark after a word such as "em" or "desde", or in brackets. "Um total de 1500" is no year.
    fn is_year(&self, number: Counted, before: &str) -> bool {
        let four = number.plain && (1000..2100).contains(&number.whole);
        let gender = &self.facts.gender;
        let counted = before == "de" && has(gender.counts, &plain(self.word(-2)).to_lowercase());
        let second = matches!(before, "e" | "y" | "a") && is_year_number(plain(self.word(-2)));
        four && (number.years
            || second
            || has(gender.before_year, before) && !counted
            || self.is_in_brackets()
            || before == "entre" && plain(self.after(1)).len() == 4)
    }

    /// The year 476 of "476 d.C.".
    fn is_before_era(&self) -> bool {
        let next = self.after(0).replace(' ', "");
        ["a.C", "d.C"].iter().any(|era| next.starts_with(era))
            || matches!(&*next, "a." | "d.") && self.after(1).starts_with("C.")
    }

    /// What is after the number, and true when it is in a list or a range of numbers: "1, 2 e 3", "de 1 a 22".
    fn after_number(&self, number: Counted, before: &str) -> (After, bool) {
        let facts = self.facts;
        let joins = |word: &str| {
            matches!(word, "a" | "ou" | "e" | "o" | "y" | "u" | "até" | "hasta" | "al" | "ao")
        };
        let previous = self.word(-1);
        let mut listed = is_number(plain(previous)) && previous.ends_with(',')
            || joins(before) && is_number(plain(self.word(-2)))
            || number.range;
        let lower = |at: usize| plain(self.after(at)).to_lowercase();
        if !self.trail.is_empty() && !(self.trail == "," && is_number(&lower(0))) {
            return (After::End, listed);
        }
        let mut at = 0;
        // "uno de los" and "veintiuno o veintidós años": the number is not beside its noun.
        let mut beside = true;
        // The gender that an adjective shows: "2 novas".
        let mut shown = None;
        loop {
            let (raw, one, two) = (self.after(at), lower(at), lower(at + 1));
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
            } else if matches!(&*one, "em" | "en" | "de")
                && two == "cada"
                && is_number(&lower(at + 2))
            {
                at += 3;
                if ends(self.after(at - 1)) {
                    return (After::Unknown, false);
                }
            } else if one == "da" && has(HOURS, &two)
                || one == "de" && two == "la" && has(HOURS, &lower(at + 2))
            {
                return (After::Noun(Feminine), listed);
            } else if matches!(&*one, "das" | "dos")
                || one == "de" && matches!(&*two, "las" | "los")
            {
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
                let many = |word: &str| {
                    let plural = word.ends_with('s') || word.ends_with("bit");
                    plural.then(|| of_noun(word, facts)).flatten()
                };
                // An adjective that aula does not know can be before the noun: "200 atuais vagas".
                let shows = |word: &str| word.ends_with("as") || word.ends_with("os");
                let second =
                    (!ends(raw) && !shows(noun) && shows(&two) && !has(facts.function_words, &two))
                        .then(|| many(&two));
                let gender = match number.whole {
                    _ if unit.is_some() => unit,
                    _ if shown.is_some() => shown,
                    1 => of_singular(noun, before, &two, facts),
                    _ => many(noun).filter(|one| second.flatten().is_none_or(|two| two == *one)),
                };
                let gender = gender
                    .map(|gender| if gender == Masculine && !beside { Itself } else { gender });
                return (gender.map_or(After::Unknown, After::Noun), listed);
            }
        }
    }

    /// The mark after a number that can be a part of it: `5!` and `12"`.
    pub(crate) fn mark(&self) -> Option<Refusal> {
        let mark = self.trail.chars().next()?;
        let mut letters = self.text.chars();
        let letter = letters.next().filter(|_| letters.next().is_none());
        // "Press Z!" has the name of a key. A factorial has a small letter.
        let letter = letter.is_some_and(|c| c.is_ascii_lowercase() && !"aeoy".contains(c));
        let number = self.text.chars().all(|c| c.is_ascii_digit());
        if mark == '!' && !self.lead.contains('¡') && (letter || number) {
            return Some(FACTORIAL);
        }
        (self.text.ends_with(|c: char| c.is_ascii_digit()) && self.is_open_quote(mark))
            .then_some(INCHES)
    }

    /// True for `12"`: the quotation mark `quote` closes nothing.
    fn is_open_quote(&self, quote: char) -> bool {
        let before = || {
            let words = self.all[..self.first].iter().flat_map(|word| word.chars());
            words.chain(self.lead.chars())
        };
        let count = |marks: &str| before().filter(|c| marks.contains(*c)).count();
        match quote {
            '"' => count("\"").is_multiple_of(2),
            '”' => count("“") <= count("”"),
            '\'' | '’' => count("‘") == 0 && !self.lead.contains('\''),
            _ => false,
        }
    }
}
