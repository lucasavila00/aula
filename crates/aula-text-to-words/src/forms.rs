//! The table of the forms: all that the step reads.
//!
//! A pattern has named parts: `{N}` is a number, `{I}` a whole number, `{W}` a word, `{Y}` a year. [`expand`] has them all.
//! The order of the rows has no meaning: the longest form wins.

use std::sync::OnceLock;

use regex_lite::{Captures, Regex};

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{FRACTIONS, Facts, GREEK, Money, SIGNS, find, has};
use crate::gender;
use crate::marks::{
    CLAUSE, CLOSING, FINAL, OPENING, ends, has_number, is_short_word, plain, starts_sentence,
};
use crate::numbers::Gender::{self, Feminine, Itself, Masculine};
use crate::numbers::{cardinal, english_ordinal, english_year, ordinal, roman};
use crate::unclear::No::{self, OtherForm};
use crate::unclear::{self, REFUSED, Refused, one_of};
use crate::units::{self, unit};

/// One form of a written text.
pub(crate) struct Form {
    pub(crate) name: &'static str,
    pub(crate) pattern: &'static str,
    pub(crate) languages: &'static [Language],
    pub(crate) words: fn(&Found<'_>) -> Result<String, No>,
    /// The language, a written text, and its words.
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) example: (Language, &'static str, &'static str),
}

const ALL: &[Language] = &[English, Portuguese, Spanish];
const EN: &[Language] = &[English];
const PT: &[Language] = &[Portuguese];
const ES: &[Language] = &[Spanish];
const PT_ES: &[Language] = &[Portuguese, Spanish];

type Words = fn(&Found<'_>) -> Result<String, No>;

const fn form(
    name: &'static str,
    pattern: &'static str,
    languages: &'static [Language],
    words: Words,
    example: (Language, &'static str, &'static str),
) -> Form {
    Form { name, pattern, languages, words, example }
}

/// The name of the row for a text with only letters. It is the last one at the same length.
pub(crate) const WORDS: &str = "words";

#[rustfmt::skip]
pub(crate) const FORMS: &[Form] = &[
    // Numbers
    form("whole number", r"{I}", ALL, integer, (English, "4500", "four thousand five hundred")),
    form("digits", r"0[0-9]+", ALL, digits, (English, "007", "zero zero seven")),
    form("decimal", r"{N}", ALL, decimal, (English, "3.14", "three point one four")),
    form("decimal with a point", r"(?P<a>[0-9]{1,3})\.(?P<b>[0-9]{1,2})", PT, decimal_point, (Portuguese, "3.5", "três ponto cinco")),
    form("number and scale", r"(?P<n>{N}) (?P<scale>{LONG_SCALE})", PT_ES, scaled, (Portuguese, "200 mil mulheres", "duzentas mil mulheres")),
    form("number with a sign", r"(?P<sign>[<>≤≥≈~±+−-])(?P<n>{N})", ALL, signed, (English, "~40", "about forty")),
    form("ordinal", r"(?P<n>{I})(?P<end>st|nd|rd|th)(?P<more>(?:-{W})?)", EN, english_ordinals, (English, "22nd", "twenty second")),
    form("ordinal", r"(?P<n>[1-9][0-9]{0,2})(?P<end>\.?[ºª])", PT_ES, ordinals, (Portuguese, "2ª", "segunda")),
    form("ordinal", r"(?P<n>[1-9][0-9]{0,2})(?P<end>\.?er|ero|ro|do|to|mo|vo|no|ra|da|ta|ma|va|na)", ES, ordinals, (Spanish, "3er", "tercer")),
    form("fraction", r"(?P<n>{I})? ?(?P<x>[{FR}])", ALL, fraction, (English, "2½", "two and a half")),
    form("fraction", r"(?P<n>[1-9][0-9]?) (?P<x>{SLASHED})", ALL, fraction, (English, "1 1/2", "one and a half")),
    form("times", r"(?P<n>{N})×", ALL, times, (English, "12×", "twelve times")),
    form("range", r"(?P<a>{N})–(?P<b>{N}|0[0-9])", ALL, range, (English, "10–20", "ten to twenty")),
    // Money and quantities
    form("money", r"(?P<sign>[<>≈~±+−-])?(?P<money>{MONEY}) ?(?P<a>{N})(?:[-–](?:{MONEY})?(?P<b>{N}))?(?: ?(?P<scale>{SCALE}))?(?P<per>/[{A}]+)?", ALL, money, (English, "$3.50", "three dollars and fifty cents")),
    form("money", r"(?P<a>{N})(?:–(?P<b>{N}))? ?(?P<money>{MONEY})(?P<per>/[{A}]+)?", PT_ES, money, (Spanish, "20,50 €", "veinte euros con cincuenta céntimos")),
    form("money", r"(?P<n>{N})¢", ALL, cents, (English, "50¢", "fifty cents")),
    form("quantity", r"(?P<sign>[<>≤≥≈~±+−-])?(?P<a>{N})(?:[-–](?P<b>{N}))?(?P<space> ?)(?P<unit>{UNIT})", ALL, quantity, (English, "9.81 m/s²", "nine point eight one metres per second squared")),
    form("quantity", r"(?P<a>{N}) ?(?P<first>[%°a-zA-Z]{1,2})[-–](?P<b>{N})(?P<space> ?)(?P<unit>{UNIT})", ALL, quantity, (English, "10%–20%", "ten to twenty percent")),
    form("quantity", r"(?P<n>{I}) ?(?P<x>[{FR}]) ?(?P<unit>{UNIT})", EN, mixed_quantity, (English, "2½ km", "two and a half kilometres")),
    form("unit", r"{UNIT}", ALL, unit_alone, (English, "km/h", "kilometres per hour")),
    // Dates and times
    form("date", r"(?P<d>[1-9][0-9]?)(?:–(?P<e>[1-9][0-9]?))? (?P<month>{MONTH})(?:,? (?P<y>{Y}))?", EN, day_first, (English, "2 May 2020", "the second of May twenty twenty")),
    form("date", r"(?P<month>{MONTH}) (?P<d>[1-9][0-9]?)(?:–(?P<e>[1-9][0-9]?))?(?P<end>st|nd|rd|th)?(?:,? (?P<y>{Y}))?", EN, month_first, (English, "May 2, 2020", "May the second, twenty twenty")),
    form("date", r"(?P<d>[0-9]{1,2})(?:\.?º)?(?:–(?P<e>[0-9]{1,2}))? de (?P<month>{MONTH})(?: (?P<de>de|del) (?P<y>[1-9][0-9]{2}|{Y}))?", PT_ES, day_first, (Portuguese, "2 de maio de 2020", "dois de maio de dois mil e vinte")),
    form("date", r"(?P<d>[0-9]{1,2})/(?P<m>[0-9]{1,2})/(?P<y>{Y})", PT_ES, date, (Portuguese, "02/05/2020", "dois de maio de dois mil e vinte")),
    form("date", r"(?P<y>{Y})-(?P<m>[0-9]{2})-(?P<d>[0-9]{2})", ALL, date, (English, "2020-05-02", "the second of May twenty twenty")),
    form("range of years", r"(?P<a>{Y})-(?P<b>{Y})", ALL, range, (English, "1914-1918", "nineteen fourteen to nineteen eighteen")),
    form("year with a prefix", r"(?P<w>{YEAR_PREFIX})-(?P<n>{Y})", ALL, prefixed_year, (English, "mid-1990", "mid nineteen ninety")),
    form("decade", r"(?:(?P<w>mid|early|late)-)?(?P<n>1[0-9]{2}0|20[0-9]0)s", EN, decade, (English, "1990s", "nineteen nineties")),
    form("decade", r"(?P<w>(?:mid|early|late)-|['’‘])(?P<n>[1-9]0)s", EN, decade, (English, "’90s", "nineties")),
    form("time", r"(?P<h>{H}):(?P<m>[0-5][0-9])(?:[-–](?P<h2>{H}):(?P<m2>[0-5][0-9]))?(?P<mark> ?h| ?[ap]\. ?m\.)?", PT_ES, time, (Spanish, "9:30 h", "nueve y treinta")),
    form("time", r"(?P<h>1[0-2]|[1-9])(?:[:.](?P<m>[0-5][0-9]))? ?(?P<half>am|pm|AM|PM|a\.m\.|p\.m\.)", EN, english_time, (English, "9.30 am", "nine thirty AM")),
    form("hours", r"(?P<h>{H})h(?P<m>[0-5][0-9])(?:min)?", PT_ES, hours, (Portuguese, "14h30", "catorze horas e trinta minutos")),
    // Names, labels and abbreviations
    form(WORDS, r"{W}(?:{PAUSE}{W})*-?", ALL, words, (English, "well-known", "well-known")),
    form("name with a number", r"[{A}]+(?:[0-9]{1,2}[A-Z]+)*[0-9]{1,2}[A-Z]*", ALL, name, (English, "B12", "B twelve")),
    form("name with a number", r"[{A}]['’]?{W}-[0-9]{1,2}(?:-{W})?", ALL, name, (English, "COVID-19", "COVID nineteen")),
    form("compound", r"(?P<n>{N})(?:[-–](?P<n2>{N}))?-(?P<w>[{A}]['’]?{W})(?:-(?P<z>[0-9]{1,2}))?", EN, compound, (English, "20-year-old", "twenty year old")),
    form("compound", r"(?P<w>{W})-(?P<n>[0-9]{1,2})(?P<end>st|nd|rd|th)(?P<more>(?:-{W})?)", EN, english_ordinals, (English, "mid-19th-century", "mid nineteenth century")),
    form("version", r"(?P<v>v?)(?P<n>[0-9]{1,2}(?:\.[0-9]{1,3}){0,3})", ALL, version, (English, "v1.4", "version one point four")),
    form("name with a dot", r"(?:[A-Za-z][A-Za-z0-9-]+)?(?:\.[a-z][a-z]+[0-9]?)+(?:['’]s)?", ALL, dotted, (English, "package.json", "package dot json")),
    form("initials", r"(?:[A-Z]\.)+[A-Z]\.", ALL, initials, (English, "U.S. law", "U S law")),
    form("and", r"&|{W}&{W}(?:&{W})*", ALL, and, (English, "R&D", "R and D")),
    form("abbreviation", r"{ABBREVIATION}", ALL, abbreviation, (English, "e.g. a cat", "for example a cat")),
    form("number sign", r"[nN]\.?[º°]", PT_ES, |_| Ok("número".into()), (Portuguese, "nº", "número")),
    form("label", r"(?P<label>{LABEL}) ?(?P<n>{N}|[IVXLCDM]+)(?:[-–](?P<n2>{I}))?(?P<o>\.?º)?", ALL, label, (English, "pp. 5–7", "pages five to seven")),
    form("Roman number", r"(?P<noun>{NUMBERED}) (?P<r>[IVXLCDM]+(?:(?:, | and | e | y |–|-| to | a | ao | al )[IVXLCDM]+)*)", ALL, roman_numbers, (Portuguese, "século XIX", "século dezenove")),
    form("Roman number", r"World War (?P<r>I{1,3})", EN, |found| { Ok(format!("World War {}", cardinal(found.part("r").len() as u64, English, Itself))) }, (English, "World War II", "World War two")),
    form("law", r"(?P<law>(?:{LAW} ){1,3})(?:(?P<label>n\.?º|nº|Nº|N\.º|n°|N°|núm\.) ?)?(?P<n>{I})/(?P<y>{Y}|[0-9]{2})", PT_ES, law, (Portuguese, "Lei 8.078/1990", "Lei oito mil e setenta e oito de mil novecentos e noventa")),
    form("Greek letter", r"(?P<letter>[{GREEK}])(?:-(?P<word>{W}))?", ALL, greek, (English, "β-lactam", "beta lactam")),
];

/// The patterns of one language, compiled once.
pub(crate) struct Table {
    pub(crate) facts: &'static Facts,
    pub(crate) rows: Vec<Row>,
}

pub(crate) struct Row {
    pub(crate) name: &'static str,
    pub(crate) pattern: Regex,
    pub(crate) words: Rule,
}

pub(crate) enum Rule {
    Read(Words),
    Refuse(&'static Refused),
}

fn alternatives<'a>(words: impl Iterator<Item = &'a str>) -> String {
    let mut words: Vec<_> = words.map(regex_lite::escape).collect();
    words.sort_by_key(|word| std::cmp::Reverse(word.len()));
    format!("(?:{})", words.join("|"))
}

/// `pattern` with its named parts as patterns.
fn expand(pattern: &str, facts: &Facts) -> String {
    let first =
        |list: &[(&'static str, &'static str)]| alternatives(list.iter().map(|(word, _)| *word));
    let capital = |word: &str| {
        let mut chars = word.chars();
        chars.next().map_or(String::new(), |c| c.to_uppercase().chain(chars).collect::<String>())
    };
    let with_capitals = |words: Vec<&str>| {
        let all: Vec<String> =
            words.iter().flat_map(|word| [(*word).to_string(), capital(word)]).collect();
        alternatives(all.iter().map(String::as_str))
    };
    let months = if facts.language == English {
        alternatives(facts.months.into_iter())
    } else {
        with_capitals(facts.months.to_vec())
    };
    let long = facts.scales.iter().map(|(word, _)| *word).filter(|word| word.len() > 2);
    let short: Vec<String> = facts
        .short_months
        .split(' ')
        .flat_map(|month| [format!("{month}."), capital(month), capital(month) + "."])
        .collect();
    let greek: String = GREEK.iter().map(|(letters, _)| *letters).collect();
    let parts = [
        // A part of a formula, with no mark of the sentence at its end.
        ("{PART}", format!("[^ ]*[^ {FINAL}{CLAUSE}{CLOSING}—]")),
        // The parts that have other parts come first.
        ("{UNIT}", r"[A-Za-zµμΩ°º%‰][A-Za-zµμΩ°º%‰·]*[²³]?(?:/[{A}Ωµμ]+[²³]?)*".to_string()),
        ("{N}", facts.number.to_string()),
        ("{I}", facts.whole.to_string()),
        // A dash with no spaces, and the marks beside it: `gone—"never`, `fact!—that`.
        ("{PAUSE}", r#"(?:[.!?…,;:]?["”’')»]+|[!?…,;:])?(?:--|—)[("“‘'’«¿¡]*"#.to_string()),
        // A word: letters, with a hyphen, an apostrophe or the two between them ("man-o'-war").
        ("{W}", r"[{A}]+(?:(?:['’]-?|-['’]?)[{A}]+)*".to_string()),
        ("{A}", "A-Za-zÀ-ÖØ-öø-ɏḀ-ỿ".to_string()),
        ("{Y}", r"(?:1[0-9]{3}|20[0-9]{2})".to_string()),
        ("{H}", r"(?:[01]?[0-9]|2[0-3])".to_string()),
        ("{GREEK}", greek),
        ("{SIGN}", SIGNS.iter().collect()),
        ("{FR}", FRACTIONS.iter().map(|(sign, _, _)| *sign).collect()),
        ("{SLASHED}", alternatives(FRACTIONS.iter().map(|(_, slashed, _)| *slashed))),
        ("{MONEY}", alternatives(facts.money.iter().map(|money| money.sign))),
        ("{SCALE}", first(facts.scales)),
        ("{LONG_SCALE}", alternatives(long)),
        ("{MONTH}", months),
        ("{SHORT_MONTH}", alternatives(short.iter().map(String::as_str))),
        ("{YEAR_PREFIX}", alternatives(facts.prefixes_of_year.split(' '))),
        (
            "{ABBREVIATION}",
            first(&[facts.abbreviations, facts.last_abbreviations, facts.titles].concat()),
        ),
        ("{LABEL}", first(facts.labels)),
        ("{LAW}", with_capitals(LAWS.split_whitespace().collect())),
        (
            "{NUMBERED}",
            with_capitals(facts.numbered.split(' ').chain(facts.lettered.split(' ')).collect()),
        ),
    ];
    parts.iter().fold(pattern.to_string(), |pattern, (name, part)| pattern.replace(name, part))
}

impl Table {
    pub(crate) fn of(language: Language) -> &'static Table {
        static TABLES: [OnceLock<Table>; 3] = [const { OnceLock::new() }; 3];
        TABLES[language as usize].get_or_init(|| Table::new(Facts::of(language)))
    }

    fn new(facts: &'static Facts) -> Table {
        // The opening marks, the form, and the marks after it to the next space.
        let row = |name, pattern: &str, words| {
            let pattern = expand(pattern, facts);
            let pattern = format!(
                "^(?P<lead>[(\"“‘'’«¿¡—…]*)(?P<form>{pattern})(?P<trail>[.!?…,;:\"”’')»—]*)(?: |$)"
            );
            Row {
                name,
                pattern: Regex::new(&pattern).unwrap_or_else(|error| panic!("{name}: {error}")),
                words,
            }
        };
        let read = FORMS.iter().filter(|form| form.languages.contains(&facts.language));
        let read = read.map(|form| row(form.name, form.pattern, Rule::Read(form.words)));
        let refused = REFUSED.iter().filter(|form| form.languages.contains(&facts.language));
        let refused = refused.map(|form| row("refused", form.pattern, Rule::Refuse(form)));
        Table { facts, rows: read.chain(refused).collect() }
    }
}

/// A form in a text, with the written words around it.
pub(crate) struct Found<'a> {
    pub(crate) facts: &'static Facts,
    /// The name of its row.
    pub(crate) name: &'static str,
    pub(crate) parts: Captures<'a>,
    pub(crate) lead: &'a str,
    pub(crate) text: &'a str,
    pub(crate) trail: &'a str,
    pub(crate) all: &'a [&'a str],
    /// Its first written word, and how many it has.
    pub(crate) first: usize,
    pub(crate) count: usize,
}

impl<'a> Found<'a> {
    /// The part `name` of the pattern. Empty when the text does not have it.
    pub(crate) fn part(&self, name: &str) -> &'a str {
        self.parts.name(name).map_or("", |part| part.as_str())
    }

    /// The written word at `at`: 0 is the first one of the form, and -1 the one before it. Empty past the ends.
    pub(crate) fn word(&self, at: isize) -> &'a str {
        self.first.checked_add_signed(at).and_then(|at| self.all.get(at)).copied().unwrap_or("")
    }

    /// The written word after the form.
    pub(crate) fn next(&self) -> &'a str {
        self.word(self.count as isize)
    }

    /// The word before the form in the same clause, with no marks.
    pub(crate) fn word_before(&self) -> &'a str {
        let word = self.word(-1);
        if ends(word) { "" } else { plain(word) }
    }

    /// The point of the abbreviation is also the end of its sentence: "Vive en EE. UU."
    pub(crate) fn ends_sentence(&self) -> bool {
        let next = self.next();
        self.text.ends_with('.')
            && self.trail.is_empty()
            && (next.is_empty() || starts_sentence(next) && !is_short_word(self.text, next))
    }

    fn number(&self, name: &str) -> Result<Number, No> {
        Number::of(self.part(name), self.facts)
    }
}

/// A number as it is written.
pub(crate) struct Number {
    pub(crate) whole: u64,
    pub(crate) decimals: Option<String>,
    /// "point", "coma".
    mark: &'static str,
    /// It has no groups and no decimals.
    pub(crate) plain: bool,
}

impl Number {
    fn of(text: &str, facts: &Facts) -> Result<Number, No> {
        let text = text.replace(' ', "");
        let (points, commas) = (text.matches('.').count(), text.matches(',').count());
        let mark = match facts.language {
            English => (points > 0).then_some('.'),
            Portuguese => (commas > 0).then_some(','),
            Spanish if points > 0 && commas > 0 => text.chars().rev().find(|c| ".,".contains(*c)),
            Spanish if points + commas == 1 => Some(if points > 0 { '.' } else { ',' }),
            Spanish => None,
        };
        let (whole, decimals) = mark
            .and_then(|mark| text.rsplit_once(mark))
            .map_or((&*text, None), |(a, b)| (a, Some(b)));
        if facts.language == Spanish
            && points + commas == 1
            && whole != "0"
            && decimals.is_some_and(|part| part.len() == 3)
        {
            return unclear::GROUPS.refuse(facts.language);
        }
        let digits: String = whole.chars().filter(char::is_ascii_digit).collect();
        if digits.len() > 15 {
            return unclear::TOO_LARGE.refuse(facts.language);
        }
        Ok(Number {
            whole: digits.parse().map_err(|_| OtherForm)?,
            decimals: decimals.map(str::to_string),
            mark: match (facts.language, mark) {
                (English, _) => "point",
                (Portuguese, _) => "vírgula",
                (Spanish, Some('.')) => "punto",
                (Spanish, _) => "coma",
            },
            plain: text.len() == digits.len(),
        })
    }

    pub(crate) fn words(&self, facts: &Facts, gender: Gender) -> String {
        let Some(decimals) = &self.decimals else {
            return cardinal(self.whole, facts.language, gender);
        };
        let digits = |text: &str| spell(text, facts.language);
        // "catorce" after a Spanish or Portuguese comma, with its zeros before it. Four digits or more are read one by one.
        let zeros = decimals.len() - decimals.trim_start_matches('0').len();
        let after = if facts.language == English || decimals.len() > 3 || zeros == decimals.len() {
            digits(decimals)
        } else {
            let rest = cardinal(decimals.parse().unwrap_or_default(), facts.language, Itself);
            format!("{} {rest}", digits(&decimals[..zeros])).trim_start().to_string()
        };
        format!("{} {} {after}", cardinal(self.whole, facts.language, Itself), self.mark)
    }

    /// The noun after it is singular: "1 hour", "1,5 quilômetro".
    pub(crate) fn is_one(&self, language: Language) -> bool {
        match language {
            Portuguese => self.whole < 2,
            _ => self.whole == 1 && self.decimals.is_none(),
        }
    }

    /// It ends in the noun of a scale, which takes "de": "um milhão de reais".
    fn ends_in_noun(&self, language: Language) -> bool {
        language != English
            && self.decimals.is_none()
            && self.whole > 0
            && self.whole.is_multiple_of(1_000_000)
    }

    /// The words of a year in English, and of a number in the other languages.
    fn year(&self, facts: &Facts, gender: Gender) -> String {
        if facts.language == English && self.plain && (1000..2100).contains(&self.whole) {
            english_year(self.whole)
        } else {
            self.words(facts, gender)
        }
    }

    fn larger(&self, first: &Number) -> bool {
        let decimals = |number: &Number| {
            number
                .decimals
                .as_deref()
                .map_or(0.0, |digits| format!("0.{digits}").parse().unwrap_or(0.0))
        };
        (self.whole, decimals(self)) > (first.whole, decimals(first))
    }
}

/// Each digit as a word.
fn spell(digits: &str, language: Language) -> String {
    let words = digits
        .chars()
        .filter_map(|c| c.to_digit(10))
        .map(|digit| cardinal(digit.into(), language, Itself));
    words.collect::<Vec<_>>().join(" ")
}

/// A Roman number that is no word: `XIX`, and not `CD` or `MD`.
fn looks_roman(text: &str) -> bool {
    let least = if text.contains(['C', 'D', 'M']) {
        4
    } else if text.contains('L') {
        3
    } else {
        2
    };
    text.len() >= least && roman(text).is_some()
}

fn words(found: &Found<'_>) -> Result<String, No> {
    let (facts, text) = (found.facts, found.text);
    let one = text.chars().count() == 1;
    let text = text.replace("--", "—");
    // Each part between two dashes, with its point and no other mark.
    let parts = || {
        let other = |c| CLAUSE.contains(c) || CLOSING.contains(c) || "!?…".contains(c);
        text.split('—').map(move |part| {
            part.trim_start_matches(|c| OPENING.contains(c) || c == '’').trim_end_matches(other)
        })
    };
    let is_short = |part: &str| {
        facts.abbreviation(part).is_some()
            || part == "St"
            || part == "Dr" && facts.language == English
    };
    if parts().any(is_short) {
        return Err(OtherForm);
    }
    if one && found.trail.starts_with('!') && !"aeoyAEOYI".contains(&*text) && text.is_ascii() {
        return unclear::FACTORIAL.refuse(facts.language);
    }
    // "Carlos I": Portuguese and Spanish have no word "I".
    let before = found.word_before();
    let name = before.starts_with(char::is_uppercase)
        && before.chars().nth(1).is_some_and(char::is_lowercase);
    if parts().flat_map(|part| part.split('-')).any(looks_roman)
        || text == "I" && facts.language != English && name
    {
        return unclear::ROMAN.refuse(facts.language);
    }
    Ok(text.trim_end_matches('-').replace('—', " — "))
}

fn integer(found: &Found<'_>) -> Result<String, No> {
    let number = Number::of(found.text, found.facts)?;
    if number.decimals.is_some() {
        return Err(OtherForm);
    }
    if found.trail.starts_with('!') && !found.lead.contains('¡') {
        return unclear::FACTORIAL.refuse(found.facts.language);
    }
    if found.facts.language == English {
        return year_or_quantity(&number, found);
    }
    gender::said(&number, found, |gender| number.words(found.facts, gender))
}

/// The words of a plain number in English. "1945" is a year and "1,024" is a quantity. "1024 bytes" can be the two, so
/// another row refuses it. "1500 people" has the same words as a year and as a quantity.
fn year_or_quantity(number: &Number, found: &Found<'_>) -> Result<String, No> {
    let (year, quantity) = (number.year(found.facts, Itself), number.words(found.facts, Itself));
    let same = year == quantity || number.whole.is_multiple_of(100);
    if same || !counts_a_noun(found) { Ok(year) } else { Err(OtherForm) }
}

/// The words of `1024` as a year and as a quantity. A word that is joined to it (`1024-byte`) has other forms.
pub(crate) fn year_and_quantity(found: &Found<'_>) -> Vec<String> {
    let number = Number::of(found.text, found.facts).ok().filter(|number| number.plain);
    let words =
        |number: Number| vec![number.year(found.facts, Itself), number.words(found.facts, Itself)];
    number.map(words).unwrap_or_default()
}

/// The words of `3 x 4` as a product and as a size. Spanish has one word for the two.
pub(crate) fn times_or_by(found: &Found<'_>) -> Vec<String> {
    let facts = found.facts;
    let signs: &[&str] = match facts.language {
        English => &["times", "by"],
        Portuguese => &["vezes", "por"],
        Spanish => &[],
    };
    let numbers = found.text.split(['x', 'X', '×']).map(|one| Number::of(one.trim(), facts));
    let Ok(numbers) = numbers.collect::<Result<Vec<_>, _>>() else { return vec![] };
    let words: Vec<_> = numbers.iter().map(|number| number.words(facts, Itself)).collect();
    signs.iter().map(|sign| words.join(&format!(" {sign} "))).collect()
}

/// `St` is a part of a name in Portuguese and Spanish, where it has no words of its own.
pub(crate) fn saint_or_street(found: &Found<'_>) -> Vec<String> {
    match found.facts.language {
        English => vec!["Saint".to_owned(), "Street".to_owned()],
        Portuguese | Spanish => vec![],
    }
}

/// The words of `2/5/2020` with the day first and with the month first, when the two dates exist.
pub(crate) fn day_or_month_first(found: &Found<'_>) -> Vec<String> {
    let parts: Vec<u64> = found.text.split('/').filter_map(|part| part.parse().ok()).collect();
    let [one, two, year] = parts[..] else { return vec![] };
    let date = |day: u64, month: u64| {
        let name = found.facts.months.get((month as usize).checked_sub(1)?)?;
        let exists = (1..=days_of(month as usize)).contains(&day);
        let day = english_ordinal(day);
        exists.then(|| format!("the {day} of {name} {}", english_year(year)))
    };
    [date(one, two), date(two, one)].into_iter().flatten().collect()
}

/// True when the number counts a plural noun, and no word before it shows a year: "holds 1024 bytes", and not "the 1945
/// elections".
fn counts_a_noun(found: &Found<'_>) -> bool {
    let (facts, before) = (found.facts, found.word_before());
    if !found.part("w").is_empty() {
        return true;
    }
    if !found.trail.is_empty()
        || has(facts.gender.before_year, before)
        || facts.months.contains(&before)
    {
        return false;
    }
    // Adjectives can be before the noun: "1024 different small files".
    for at in 0..3 {
        let raw = found.word((found.count + at) as isize);
        let word = plain(raw);
        if has(facts.function_words, &word.to_lowercase()) {
            return false;
        }
        let plural = word.len() > 3
            && word.ends_with('s')
            && !["ss", "us", "is", "'s", "’s"].iter().any(|end| word.ends_with(end));
        if plural || has(facts.plurals, word) {
            return true;
        }
        if ends(raw) {
            return false;
        }
    }
    false
}

fn decimal(found: &Found<'_>) -> Result<String, No> {
    let number = Number::of(found.text, found.facts)?;
    // `(2,2)` is a pair or a decimal.
    let pair = found.text.contains(',')
        && found.text.len() == 3
        && found.lead.ends_with('(')
        && found.trail.starts_with(')');
    if number.decimals.is_none() || pair {
        Err(OtherForm)
    } else {
        Ok(number.words(found.facts, Itself))
    }
}

fn decimal_point(found: &Found<'_>) -> Result<String, No> {
    let words = |name| {
        let digits = found.part(name);
        if digits.len() > 1 && digits.starts_with('0') {
            spell(digits, Portuguese)
        } else {
            cardinal(digits.parse().unwrap_or_default(), Portuguese, Itself)
        }
    };
    Ok(format!("{} ponto {}", words("a"), words("b")))
}

fn digits(found: &Found<'_>) -> Result<String, No> {
    Ok(spell(found.text, found.facts.language))
}

fn scaled(found: &Found<'_>) -> Result<String, No> {
    let (facts, number, scale) = (found.facts, found.number("n")?, found.part("scale"));
    if scale != "mil" {
        return Ok(format!("{} {scale}", number.words(facts, Masculine)));
    }
    if number.whole == 1 && number.decimals.is_none() {
        return unclear::ONE_THOUSAND.refuse(facts.language);
    }
    // "veintiún mil", also before a feminine noun.
    let words = |gender| {
        let gender = if gender == Itself { Masculine } else { gender };
        format!("{} mil", number.words(facts, gender))
    };
    if number.whole < 100 && facts.language == Spanish {
        return Ok(words(Masculine));
    }
    gender::said(&number, found, words)
}

fn signed(found: &Found<'_>) -> Result<String, No> {
    let (sign, number) = (found.part("sign"), found.number("n")?);
    // A number with a plus or a minus counts no noun.
    let words = |gender| found.facts.sign_before(sign) + &number.words(found.facts, gender);
    if "±+−-".contains(sign) { Ok(words(Itself)) } else { gender::said(&number, found, words) }
}

fn english_ordinals(found: &Found<'_>) -> Result<String, No> {
    let (number, before) = (found.number("n")?, found.part("w"));
    if english_end(number.whole) != found.part("end") {
        return unclear::ENDING.refuse(English);
    }
    let words = format!(
        "{} {}{}",
        before.replace('-', " "),
        english_ordinal(number.whole),
        found.part("more").replace('-', " ")
    );
    Ok(words.trim_start().to_string())
}

fn english_end(number: u64) -> &'static str {
    match (number % 100, number % 10) {
        (11..=13, _) => "th",
        (_, 1) => "st",
        (_, 2) => "nd",
        (_, 3) => "rd",
        _ => "th",
    }
}

fn ordinals(found: &Found<'_>) -> Result<String, No> {
    let (language, number) = (found.facts.language, found.number("n")?.whole);
    let end = found.part("end").trim_start_matches('.');
    let masculine = ordinal(number, language, false);
    let feminine = end == "ª" || end.ends_with('a');
    let short = matches!(number % 10, 1 | 3) && language == Spanish;
    let last = masculine.rsplit(' ').next().unwrap_or("");
    let right =
        matches!(end, "º" | "ª") || end == "er" && short || last.ends_with(&end.replace('a', "o"));
    if !right {
        return unclear::ENDING.refuse(language);
    }
    let before_noun = masculine.trim_end_matches('o').to_string();
    if end == "er" {
        return Ok(before_noun);
    }
    // "primer libro", and "el primero".
    let noun = plain(found.next()).to_lowercase();
    if end == "º"
        && short
        && found.trail.is_empty()
        && noun.starts_with(char::is_alphabetic)
        && !has(found.facts.function_words, &noun)
    {
        return match gender::of_noun(&noun, found.facts) {
            Some(Feminine) => Ok(masculine),
            Some(_) => Ok(before_noun),
            None => one_of(vec![before_noun, masculine]),
        };
    }
    Ok(if feminine { ordinal(number, language, true) } else { masculine })
}

fn fraction(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (sign, next) =
        (found.part("x"), if found.trail.is_empty() { plain(found.next()) } else { "" });
    let words = facts.fraction(sign).ok_or(OtherForm)?;
    let noun = facts.language != English
        && next.starts_with(char::is_alphabetic)
        && !has(facts.function_words, &next.to_lowercase());
    if quantity_unit(next, false, facts).is_some() && !matches!(next, "in" | "a") {
        return unclear::HALF_UNIT.refuse(facts.language);
    }
    if found.part("n").is_empty() {
        if noun && matches!(words, "meio" | "medio") {
            let feminine = format!("{}a", words.trim_end_matches('o'));
            return match gender::half(next, facts.language) {
                Some(Feminine) => Ok(feminine),
                Some(_) => Ok(words.to_string()),
                None => one_of(vec![words.to_string(), feminine]),
            };
        }
        return Ok(words.to_string());
    }
    if noun {
        return unclear::HALF_NOUN.refuse(facts.language);
    }
    mixed(found)
}

/// "two and a half".
fn mixed(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let words = facts.fraction(found.part("x")).ok_or(OtherForm)?;
    let half = if words == "half" { "a half" } else { words };
    Ok(format!("{} {} {half}", found.number("n")?.words(facts, Itself), facts.and))
}

fn mixed_quantity(found: &Found<'_>) -> Result<String, No> {
    let symbol = found.part("unit");
    let (unit, _) = quantity_unit(symbol, false, found.facts).ok_or(OtherForm)?;
    if units::is_letter_or_word(symbol, English) {
        return unclear::UNIT_LETTER.refuse(English);
    }
    Ok(format!("{} {unit}", mixed(found)?))
}

fn times(found: &Found<'_>) -> Result<String, No> {
    let (facts, number) = (found.facts, found.number("n")?);
    let [one, many] = facts.times;
    let noun = if number.is_one(facts.language) { one } else { many };
    Ok(format!("{} {noun}", number.words(facts, Feminine)))
}

/// The two numbers `a` and `b` of a range. In `1914–18`, the second one is 1918.
fn two(found: &Found<'_>) -> Result<(Number, Option<Number>), No> {
    let first = found.number("a")?;
    let text = found.part("b");
    if text.is_empty() {
        return Ok((first, None));
    }
    let second = match text.strip_prefix('0') {
        Some(digit) if text.len() == 2 => Number {
            whole: digit.parse().map_err(|_| OtherForm)?,
            decimals: None,
            mark: "",
            plain: true,
        },
        _ => found.number("b")?,
    };
    let full = Number {
        whole: first.whole / 100 * 100 + second.whole,
        decimals: None,
        mark: "",
        plain: true,
    };
    let short_year = first.plain && first.whole >= 1000 && text.len() == 2 && full.larger(&first);
    if second.larger(&first) || short_year {
        Ok((first, Some(second)))
    } else {
        unclear::DOWN.refuse(found.facts.language)
    }
}

fn range(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (first, second) = two(found)?;
    let second = second.ok_or(OtherForm)?;
    let zero = if found.part("b").len() == 2 && second.whole < 10 {
        if facts.language == English { "oh " } else { "" }
    } else {
        ""
    };
    let zero = if zero.is_empty() && found.part("b").starts_with('0') {
        cardinal(0, facts.language, Itself) + " "
    } else {
        zero.to_string()
    };
    if facts.language == English {
        let second = year_or_quantity(&second, found)?;
        return Ok(format!("{} {} {zero}{second}", first.year(facts, Itself), facts.to));
    }
    let words = |gender| {
        format!("{} {} {zero}{}", first.year(facts, gender), facts.to, second.words(facts, gender))
    };
    if first.plain && first.whole >= 1000 && found.part("b").len() == 2 {
        return Ok(words(Itself));
    }
    gender::said(&second, found, words)
}

/// The words and the gender of a unit or a rate: `m/s²`, `mg/dose`.
pub(crate) fn quantity_unit(symbol: &str, one: bool, facts: &Facts) -> Option<(String, Gender)> {
    let language = facts.language;
    // The name of the unit is a word of the author, and no sign: "a 16 bit format".
    if let Some(unit) = unit(symbol, language)
        && [&unit.one, &unit.many].iter().any(|name| *name == symbol)
    {
        return Some((symbol.to_string(), unit.gender));
    }
    let mut out: Vec<String> = vec![];
    let mut gender = Masculine;
    for (at, part) in symbol.split('/').enumerate() {
        let one = one || at > 0;
        let base = part.trim_end_matches(['²', '³']);
        let raised = part.len() > base.len();
        let cube = part.ends_with('³');
        let name = |unit: units::Unit| if one { unit.one } else { unit.many };
        let mut words = if let Some(unit) = unit(base, language) {
            if at == 0 {
                gender = unit.gender;
            }
            name(unit)
        } else if base.contains('·') {
            // `N·m`: only the last unit has the plural.
            let units: Option<Vec<_>> = base.split('·').map(|part| unit(part, language)).collect();
            let mut units = units?;
            let last = name(units.pop()?);
            let first: String = units.into_iter().map(|unit| unit.one + " ").collect();
            first + &last
        } else if at > 0
            && !raised
            && base.chars().count() > 2
            && base.chars().all(char::is_alphabetic)
        {
            base.to_string()
        } else {
            return None;
        };
        if raised {
            let area = facts.areas[usize::from(cube)];
            words = match language {
                English if units::is_length(base) => format!("{area} {words}"),
                _ if base == "s" && language != Portuguese => {
                    format!("{words} {}", facts.powers[usize::from(cube)])
                }
                Portuguese | Spanish if units::is_length(base) || base == "s" => {
                    format!("{words} {area}{}", if one { "" } else { "s" })
                }
                _ => return None,
            };
        }
        out.push(words);
    }
    Some((out.join(&format!(" {} ", facts.per)), gender))
}

fn quantity(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (symbol, spaced) = (found.part("unit"), !found.part("space").is_empty());
    quantity_unit(symbol, true, facts).ok_or(OtherForm)?;
    let first = found.part("first");
    if !first.is_empty() && first != symbol {
        return Err(OtherForm);
    }
    if units::is_letter_or_word(symbol, facts.language) {
        return unclear::UNIT_LETTER.refuse(facts.language);
    }
    if symbol.chars().count() == 1 && !spaced && !"hg%‰°Lº".contains(symbol) {
        return unclear::TOUCHING.refuse(facts.language);
    }
    let decimals = found.part("a").split_once('.').map(|(_, decimals)| decimals);
    if facts.language == Spanish
        && symbol == "h"
        && decimals.is_some_and(|part| part.len() == 2 && part < "60")
    {
        return unclear::TIME_DECIMAL.refuse(Spanish);
    }
    let (first, second) = two(found)?;
    let number = second.as_ref().unwrap_or(&first);
    let article =
        facts.language == English && matches!(&*found.word_before().to_lowercase(), "a" | "an");
    let one = number.is_one(facts.language) || article;
    let of =
        if number.ends_in_noun(facts.language) && !"%‰".contains(symbol) { " de" } else { "" };
    let (unit, gender) = quantity_unit(symbol, one, facts).ok_or(OtherForm)?;
    let mut out = facts.sign_before(found.part("sign")) + &first.words(facts, gender);
    if let Some(second) = &second {
        out = format!("{out} {} {}", facts.to, second.words(facts, gender));
    }
    Ok(format!("{out}{of} {unit}"))
}

fn unit_alone(found: &Found<'_>) -> Result<String, No> {
    let (facts, symbol) = (found.facts, found.text);
    let clear = symbol.contains('/')
        || symbol.ends_with(['²', '³'])
        || units::ALONE.contains(&symbol)
        || symbol.ends_with("°C")
        || symbol.ends_with("°F");
    let parts = || symbol.split('/').map(|part| part.trim_end_matches(['²', '³']));
    // `B/C`, `m/f` and `d/t` are also names or letters.
    let short = symbol.contains('/')
        && parts().all(|part| part.len() == 1 && part.starts_with(char::is_uppercase))
        || matches!(symbol, "d/t" | "m/f" | "h/d");
    let known = parts().all(|part| unit(part, facts.language).is_some());
    if !clear || short || !known {
        return Err(OtherForm);
    }
    let one = match facts.language {
        English => "per a an one each",
        Portuguese => "por cada um uma o ao do",
        Spanish => "por cada un una el al del",
    };
    let before = found.word_before().to_lowercase();
    let number_after =
        found.trail.is_empty() && found.next().starts_with(|c: char| c.is_ascii_digit());
    let (words, _) =
        quantity_unit(symbol, number_after || has(one, &before), facts).ok_or(OtherForm)?;
    Ok(words)
}

fn money(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let Money { one, many, cent, cents, gender, .. } =
        *facts.money.iter().find(|money| money.sign == found.part("money")).ok_or(OtherForm)?;
    let (first, second) = two(found)?;
    let next = plain(found.next()).to_lowercase();
    if [one, many].iter().any(|name| name.split(' ').any(|word| word == next)) {
        return unclear::TWICE.refuse(facts.language);
    }
    let article =
        facts.language == English && matches!(&*found.word_before().to_lowercase(), "a" | "an");
    let number = second.as_ref().unwrap_or(&first);
    let single = number.is_one(facts.language);
    let to = |gender| match &second {
        Some(second) => {
            format!("{} {} {}", first.words(facts, gender), facts.to, second.words(facts, gender))
        }
        None => first.words(facts, gender),
    };
    let scale = find(facts.scales, found.part("scale"));
    let words = match (scale, &number.decimals) {
        (Some(scale), _) => {
            // "1,5 milhão de reais".
            let scale = match scale.strip_suffix("ões").or_else(|| scale.strip_suffix("ones")) {
                Some(stem) if single && facts.language == Portuguese => format!("{stem}ão"),
                Some(stem) if single => format!("{stem}ón"),
                _ => scale.to_string(),
            };
            let of = if facts.language == English || scale == "mil" { "" } else { " de" };
            format!("{} {scale}{of} {}", to(Masculine), if article { one } else { many })
        }
        (None, Some(decimals)) if decimals.len() == 2 && second.is_none() => {
            let part: u64 = decimals.parse().map_err(|_| OtherForm)?;
            let whole = cardinal(first.whole, facts.language, gender);
            let whole = format!("{whole} {}", if first.whole == 1 || article { one } else { many });
            let part_words = format!(
                "{} {}",
                cardinal(part, facts.language, Masculine),
                if part == 1 || article { cent } else { cents }
            );
            let and = if facts.language == Spanish { "con" } else { facts.and };
            match (first.whole, part) {
                (_, 0) => whole,
                (0, _) => part_words,
                _ => format!("{whole} {and} {part_words}"),
            }
        }
        _ => {
            let of = if number.ends_in_noun(facts.language) { " de" } else { "" };
            format!("{}{of} {}", to(gender), if single || article { one } else { many })
        }
    };
    let per = match found.part("per").strip_prefix('/') {
        None => String::new(),
        Some(symbol) => match unit(symbol, facts.language) {
            Some(unit) => format!(" {} {}", facts.per, unit.one),
            None if symbol.chars().count() > 2 => format!(" {} {symbol}", facts.per),
            None => return Err(OtherForm),
        },
    };
    Ok(facts.sign_before(found.part("sign")) + &words + &per)
}

fn cents(found: &Found<'_>) -> Result<String, No> {
    let (facts, number) = (found.facts, found.number("n")?);
    let name = if facts.language == English { "cent" } else { "centavo" };
    let end = if number.is_one(facts.language) { "" } else { "s" };
    Ok(format!("{} {name}{end}", number.words(facts, Masculine)))
}

/// A year as people say it, from the part `name`.
fn year(found: &Found<'_>, name: &str) -> String {
    let year = found.part(name).parse().unwrap_or_default();
    if found.facts.language == English {
        english_year(year)
    } else {
        cardinal(year, found.facts.language, Itself)
    }
}

/// The day of a date: "the second", "primeiro", "dois".
fn day(day: u64, language: Language) -> String {
    match (language, day) {
        (English, _) => english_ordinal(day),
        (Portuguese, 1) => "primeiro".to_string(),
        (Spanish, 1) => "primero".to_string(),
        _ => cardinal(day, language, Itself),
    }
}

/// The days of the month `month`, in a leap year.
fn days_of(month: usize) -> u64 {
    match month {
        4 | 6 | 9 | 11 => 30,
        2 => 29,
        _ => 31,
    }
}

/// The days `d` and `e` of a month, when the month has them.
fn days(found: &Found<'_>, month: usize) -> Result<String, No> {
    let language = found.facts.language;
    let last = days_of(month);
    let (first, second) =
        (found.part("d").parse().unwrap_or(0), found.part("e").parse::<u64>().ok());
    if !(1..=12).contains(&month)
        || !(1..=last).contains(&first)
        || second.is_some_and(|second| second > last)
    {
        return unclear::IMPOSSIBLE.refuse(language);
    }
    let the = if language == English { "the " } else { "" };
    match second {
        Some(second) if second <= first => unclear::DOWN.refuse(language),
        Some(second) => Ok(format!(
            "{} {} {the}{}",
            day(first, language),
            found.facts.to,
            day(second, language)
        )),
        None => Ok(day(first, language)),
    }
}

/// The number of the month `name`, from 1.
fn month(found: &Found<'_>) -> usize {
    let name = found.part("month").to_lowercase();
    found.facts.months.iter().position(|month| month.to_lowercase() == name).map_or(0, |at| at + 1)
}

fn day_first(found: &Found<'_>) -> Result<String, No> {
    let (facts, name, of) = (found.facts, found.part("month"), found.facts.of);
    let days = days(found, month(found))?;
    let has_year = !found.part("y").is_empty();
    if facts.language != English {
        let year = if has_year {
            format!(" {} {}", found.part("de"), year(found, "y"))
        } else {
            String::new()
        };
        return Ok(format!("{days} {of} {name}{year}"));
    }
    // "the 2 May meeting" has its "the".
    let before = found.word_before().to_lowercase();
    let determined = has("the a an this that each every my your his her its our their", &before)
        || before.ends_with("'s")
        || before.ends_with("’s");
    let year = if has_year { format!(" {}", year(found, "y")) } else { String::new() };
    Ok(format!("{}{days} {of} {name}{year}", if determined { "" } else { "the " }))
}

fn month_first(found: &Found<'_>) -> Result<String, No> {
    let end = found.part("end");
    let last = if found.part("e").is_empty() { "d" } else { "e" };
    if !end.is_empty() && english_end(found.part(last).parse().unwrap_or(0)) != end {
        return unclear::ENDING.refuse(English);
    }
    let days = days(found, month(found))?;
    let year =
        if found.part("y").is_empty() { String::new() } else { format!(", {}", year(found, "y")) };
    Ok(format!("{} the {days}{year}", found.part("month")))
}

fn date(found: &Found<'_>) -> Result<String, No> {
    let (facts, month) = (found.facts, found.part("m").parse().unwrap_or(0));
    let (days, year) = (days(found, month)?, year(found, "y"));
    let name = facts.months[month - 1];
    Ok(if facts.language == English {
        format!("the {days} of {name} {year}")
    } else {
        format!("{days} de {name} de {year}")
    })
}

fn prefixed_year(found: &Found<'_>) -> Result<String, No> {
    Ok(format!("{} {}", found.part("w"), year(found, "n")))
}

fn decade(found: &Found<'_>) -> Result<String, No> {
    let number: u64 = found.part("n").parse().map_err(|_| OtherForm)?;
    let words = if number < 100 { cardinal(number, English, Itself) } else { english_year(number) };
    let words =
        words.strip_suffix('y').map_or_else(|| format!("{words}s"), |stem| format!("{stem}ies"));
    Ok(format!("{} {words}", found.part("w").trim_end_matches(['-', '\'', '’', '‘']))
        .trim_start()
        .to_string())
}

fn english_time(found: &Found<'_>) -> Result<String, No> {
    let half = found.part("half").replace('.', "").to_uppercase();
    let number = |name| found.part(name).parse::<u64>().unwrap_or(0);
    let words = |number| cardinal(number, English, Itself);
    let hours = words(number("h"));
    Ok(match number("m") {
        0 => format!("{hours} {half}"),
        minutes @ 1..10 => format!("{hours} oh {} {half}", words(minutes)),
        minutes => format!("{hours} {} {half}", words(minutes)),
    })
}

/// `9:30 h`, and `9:30 a.m.` in Spanish. `9:30` alone is also a ratio, a score or a verse.
fn time(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let half = match found.part("mark").trim_start() {
        "" => return Err(OtherForm),
        "h" => String::new(),
        half => format!(" {}", facts.abbreviation(half).ok_or(OtherForm)?),
    };
    let one = |hour: &str, minutes: &str| {
        let (hour, minutes): (u64, u64) = (hour.parse().unwrap_or(0), minutes.parse().unwrap_or(0));
        let hours = cardinal(hour, facts.language, Feminine);
        if minutes == 0 {
            format!("{hours} {}", hour_noun(hour, facts.language))
        } else {
            format!("{hours} {} {}", facts.and, cardinal(minutes, facts.language, Itself))
        }
    };
    let first = one(found.part("h"), found.part("m"));
    let second = found.part("h2");
    Ok(if second.is_empty() {
        first + &half
    } else {
        format!("{first} {} {}{half}", facts.to, one(second, found.part("m2")))
    })
}

fn hour_noun(hour: u64, language: Language) -> &'static str {
    if hour == 1 || hour == 0 && language == Portuguese { "hora" } else { "horas" }
}

fn hours(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (hour, minutes): (u64, u64) =
        (found.part("h").parse().unwrap_or(0), found.part("m").parse().unwrap_or(0));
    let hours =
        format!("{} {}", cardinal(hour, facts.language, Feminine), hour_noun(hour, facts.language));
    let noun = if minutes == 1 { "minuto" } else { "minutos" };
    Ok(if minutes == 0 {
        hours
    } else {
        format!("{hours} {} {} {noun}", facts.and, cardinal(minutes, facts.language, Masculine))
    })
}

/// `text` with each run of its digits as words.
fn with_numbers(text: &str, language: Language) -> String {
    let mut out: Vec<String> = vec![];
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let digit = c.is_ascii_digit();
        let end = rest.find(|c: char| c.is_ascii_digit() != digit).unwrap_or(rest.len());
        let run = &rest[..end];
        out.push(match run.parse() {
            Ok(number) if !run.starts_with('0') || run == "0" => cardinal(number, language, Itself),
            _ if digit => spell(run, language),
            _ => run.replace('-', " ").trim().to_string(),
        });
        rest = &rest[end..];
    }
    out.retain(|part| !part.is_empty());
    out.join(" ")
}

fn name(found: &Found<'_>) -> Result<String, No> {
    Ok(with_numbers(found.text, found.facts.language))
}

fn compound(found: &Found<'_>) -> Result<String, No> {
    let (facts, noun, number) = (found.facts, found.part("w"), found.number("n")?);
    let mut out = year_or_quantity(&number, found)?;
    if !found.part("n2").is_empty() {
        let second = found.number("n2")?;
        if !second.larger(&number) {
            return unclear::DOWN.refuse(English);
        }
        out = format!("{out} to {}", second.words(facts, Itself));
    }
    let noun = unit(noun, English).map_or_else(|| noun.replace('-', " "), |unit| unit.one);
    let last = with_numbers(found.part("z"), English);
    Ok(format!("{out} {noun} {last}").trim_end().to_string())
}

fn version(found: &Found<'_>) -> Result<String, No> {
    let (facts, text) = (found.facts, found.part("n"));
    let parts: Vec<u64> = text.split('.').filter_map(|part| part.parse().ok()).collect();
    let marked = !found.part("v").is_empty();
    if !marked && parts.len() < 3 {
        return Err(OtherForm);
    }
    if !marked
        && parts.len() == 3
        && text.len() - text.rfind('.').unwrap_or(0) == 3
        && (1..32).contains(&parts[0])
        && (1..13).contains(&parts[1])
    {
        return unclear::VERSION_DATE.refuse(facts.language);
    }
    if parts.iter().any(|part| *part > 99) {
        return unclear::CODE.refuse(facts.language);
    }
    let words: Vec<_> = parts.iter().map(|part| cardinal(*part, facts.language, Itself)).collect();
    let words = words.join(&format!(" {} ", facts.point));
    Ok(if marked { format!("{} {words}", facts.version) } else { words })
}

fn dotted(found: &Found<'_>) -> Result<String, No> {
    let long = found.text.split(|c: char| !c.is_ascii_digit()).any(|digits| digits.len() > 2);
    if long || found.facts.abbreviation(found.text).is_some() {
        return Err(OtherForm);
    }
    let parts: Vec<_> =
        found.text.split('.').map(|part| with_numbers(part, found.facts.language)).collect();
    Ok(parts.join(&format!(" {} ", found.facts.dot)).trim_start().to_string())
}

fn initials(found: &Found<'_>) -> Result<String, No> {
    Ok(found.text.trim_end_matches('.').replace('.', " "))
}

fn and(found: &Found<'_>) -> Result<String, No> {
    Ok(found.text.replace('&', &format!(" {} ", found.facts.and)).trim().to_string())
}

/// `π`, `β-lactam`.
fn greek(found: &Found<'_>) -> Result<String, No> {
    let letter = found.part("letter").chars().next().and_then(|c| found.facts.greek(c));
    Ok(format!("{} {}", letter.ok_or(OtherForm)?, found.part("word")).trim_end().to_string())
}

fn abbreviation(found: &Found<'_>) -> Result<String, No> {
    let title = || {
        let name = plain(found.next()).starts_with(char::is_uppercase);
        find(found.facts.titles, found.text).filter(|_| name)
    };
    Ok(found.facts.abbreviation(found.text).or_else(title).ok_or(OtherForm)?.to_string())
}

fn label(found: &Found<'_>) -> Result<String, No> {
    let (facts, label, text) = (found.facts, found.part("label"), found.part("n"));
    let noun = find(facts.labels, label).ok_or(OtherForm)?;
    let about = matches!(label, "c." | "ca.");
    let second = found.part("n2");
    if let Some(value) = roman(text) {
        if !second.is_empty() || about {
            return Err(OtherForm);
        }
        if facts.language == English && text == "I" && label.ends_with('.') {
            return Err(if has_number(label, text) {
                No::Unclear(unclear::label_before_i(noun))
            } else {
                OtherForm
            });
        }
        // `p. C` is the page C or 100.
        let numbered = matches!(label, "s." | "séc." | "cap." | "Cap." | "vol." | "Vol." | "inc.");
        if text.len() == 1 && !numbered {
            return unclear::ROMAN_LETTER.refuse(facts.language);
        }
        return Ok(format!("{noun} {}", cardinal(value, facts.language, Itself)));
    }
    if label == "s."
        || !text.starts_with(|c: char| c.is_ascii_digit())
        || about && !matches!(text.len(), 3 | 4)
    {
        return Err(OtherForm);
    }
    let first = found.number("n")?;
    if about {
        return if second.is_empty() {
            Ok(format!("{noun} {}", first.year(facts, Itself)))
        } else {
            Err(OtherForm)
        };
    }
    if !found.part("o").is_empty() {
        let small = first.decimals.is_none()
            && (1..1000).contains(&first.whole)
            && facts.language != English;
        return if small {
            Ok(format!("{noun} {}", ordinal(first.whole, facts.language, false)))
        } else {
            Err(OtherForm)
        };
    }
    let first_words = first.words(facts, Itself);
    if second.is_empty() {
        return Ok(format!("{noun} {first_words}"));
    }
    let second = found.number("n2")?;
    if second.larger(&first) {
        Ok(format!("{noun} {first_words} {} {}", facts.to, second.words(facts, Itself)))
    } else {
        unclear::DOWN.refuse(facts.language)
    }
}

fn roman_numbers(found: &Found<'_>) -> Result<String, No> {
    let (facts, noun, text) = (found.facts, found.part("noun"), found.part("r"));
    let surely = has(facts.numbered, &noun.to_lowercase());
    let mut out = noun.to_string() + " ";
    let mut last = 0;
    let mut rest = text;
    let mut dash = false;
    while !rest.is_empty() {
        let end = rest.find(|c| !"IVXLCDM".contains(c)).unwrap_or(rest.len());
        let number = &rest[..end];
        let value = roman(number).ok_or(OtherForm)?;
        if number.len() == 1
            && (!surely || !"VXI".contains(number) || facts.language == English && number == "I")
        {
            return unclear::ROMAN_LETTER.refuse(facts.language);
        }
        if dash && value <= last {
            return unclear::DOWN.refuse(facts.language);
        }
        out.push_str(&cardinal(value, facts.language, Itself));
        let next = rest[end..].find(|c| "IVXLCDM".contains(c)).map_or(rest.len(), |at| end + at);
        let between = &rest[end..next];
        dash = matches!(between, "-" | "–");
        out.push_str(&if dash { format!(" {} ", facts.to) } else { between.to_string() });
        (last, rest) = (value, &rest[next..]);
    }
    Ok(out)
}

/// The names of a law, and the words between its name and its number.
const LAWS: &str = "lei decreto decreto-lei Decreto-Lei portaria resolução emenda medida instrução súmula complementar provisória normativa \
        federal estadual municipal constitucional ley real orden resolución directiva orgánica reglamento legislativo decreto-ley Decreto-Ley";

fn law(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    if found.part("y").len() == 2 && found.part("y") < "30" {
        return unclear::SHORT_YEAR.refuse(facts.language);
    }
    let label = if found.part("label").is_empty() { "" } else { "número " };
    let number = found.number("n")?.words(facts, Itself);
    Ok(format!("{}{label}{number} de {}", found.part("law"), year(found, "y")))
}
