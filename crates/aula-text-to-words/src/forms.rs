//! The table of the forms: all that the step reads.
//!
//! A pattern has named parts: `{N}` is a number, `{I}` a whole number, `{W}` a word, `{Y}` a year. [`expand`] has them all.
//! A row gives the readings of its text. The order of the rows has no meaning: `decide` of `lib.rs` has the readings of each row
//! that matches the longest text, and `roman.rs` then reads their Roman numbers. A rule cannot see the words beside its text.

use std::sync::OnceLock;

use regex_lite::{Captures, Regex};

use crate::Language::{self, English, Portuguese, Spanish};
use crate::facts::{FRACTIONS, Facts, GREEK, Money, SIGNS, SIGNS_BEFORE, find};
use crate::marks::{CLAUSE, CLOSING, FINAL, OPENING};
use crate::numbers::Gender::{self, Feminine, Itself, Masculine};
use crate::numbers::{cardinal, english, english_ordinal, english_pairs, ordinal};
use crate::short::Short;
use crate::unclear::No::{self, OtherForm};
use crate::unclear::{self, REFUSED, Refusal, Refused};
use crate::units::{self, unit};

/// One form of a written text.
pub(crate) struct Form {
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) name: &'static str,
    pattern: &'static str,
    pub(crate) languages: &'static [Language],
    pub(crate) words: Words,
    /// The language, a written text, and its words. ` | ` is between two readings.
    #[cfg_attr(not(test), expect(dead_code, reason = "The tests and the README have it."))]
    pub(crate) example: (Language, &'static str, &'static str),
}

const ALL: &[Language] = &[English, Portuguese, Spanish];
const EN: &[Language] = &[English];
const ES: &[Language] = &[Spanish];
const PT_ES: &[Language] = &[Portuguese, Spanish];

/// One reading of a form: its words, or the message when aula knows that this reading exists and cannot write it.
pub(crate) type Reading = Result<String, Refusal>;

/// All the readings that the text of a form can have. With more than one, the author picks (`decide` of `lib.rs`).
type Readings = Result<Vec<Reading>, No>;
type Words = fn(&Found<'_>) -> Readings;

/// The answer of a rule whose text has one reading.
fn reading(words: impl Into<String>) -> Readings {
    Ok(vec![Ok(words.into())])
}

/// The answer of a rule with the readings `all`.
fn either<const N: usize>(all: [&str; N]) -> Readings {
    Ok(all.map(|words| Ok(words.into())).into())
}

const fn form(
    name: &'static str,
    pattern: &'static str,
    languages: &'static [Language],
    words: Words,
    example: (Language, &'static str, &'static str),
) -> Form {
    Form { name, pattern, languages, words, example }
}

#[rustfmt::skip]
pub(crate) const FORMS: &[Form] = &[
    // Numbers
    form("whole number", r"{I}", ALL, integer, (English, "4,500", "four thousand five hundred")),
    form("digits", r"0[0-9]+", ALL, digits, (English, "007", "zero zero seven | oh oh seven")),
    form("decimal", r"{N}", ALL, decimal, (English, "3.14", "three point one four | three point fourteen | three fourteen")),
    form("number and scale", r"(?P<n>{N}) (?P<scale>{LONG_SCALE})", PT_ES, scaled, (Portuguese, "200 mil", "duzentos mil | duzentas mil")),
    form("number with a sign", r"(?P<sign>[{BEFORE}])(?P<n>{N})", ALL, signed, (English, "~40", "about forty")),
    form("ordinal", r"(?P<n>{I})(?P<end>st|nd|rd|th)(?P<more>(?:-{W})?)", EN, english_ordinals, (English, "22nd", "twenty second")),
    form("ordinal", r"(?P<n>[1-9][0-9]{0,2})(?P<end>\.?[ºª])", PT_ES, ordinals, (Portuguese, "2ª", "segunda")),
    form("ordinal", r"(?P<n>[1-9][0-9]{0,2})(?P<end>\.?er|ero|ro|do|to|mo|vo|no|ra|da|ta|ma|va|na)", ES, ordinals, (Spanish, "3er", "tercer")),
    form("fraction", r"(?P<n>{I})? ?(?P<x>[{FR}])", ALL, fraction, (English, "2½", "two and a half")),
    form("fraction", r"(?P<n>[1-9][0-9]?) (?P<x>{SLASHED})", ALL, fraction, (English, "1 1/2", "one and a half")),
    form("times", r"(?P<n>{N})×", ALL, times, (English, "12×", "twelve times")),
    form("product or size", r"{N} ?[xX×] ?{N}(?: ?[xX×] ?{N})*", ALL, times_or_by, (English, "3 x 4", "three times four | three by four")),
    form("range", r"(?P<a>{N})–(?P<b>{N}|0[0-9])", ALL, range, (English, "10–20", "ten to twenty | ten twenty")),
    // Money and quantities
    form("money", r"(?P<sign>[{BEFORE}])?(?P<money>{MONEY}) ?(?P<a>{N})(?:[-–](?:{MONEY})?(?P<b>{N}))?(?: ?(?P<scale>{SCALE}))?(?P<per>/[{A}]+)?", ALL, money, (English, "$3.50", "three dollar fifty | three dollars and fifty cents")),
    form("money", r"(?P<sign>[{BEFORE}])?(?P<a>{N})(?:–(?P<b>{N}))? ?(?P<money>{MONEY})(?P<per>/[{A}]+)?", PT_ES, money, (Spanish, "20,50 €", "veinte euros con cincuenta céntimos")),
    form("money", r"(?P<sign>[{BEFORE}])?(?P<n>{N})¢", ALL, cents, (English, "50¢", "fifty cent | fifty cents")),
    form("quantity", r"(?P<sign>[{BEFORE}])?(?P<a>{N})(?:[-–](?P<b>{N}))?(?P<space> ?)(?P<unit>{UNIT})", ALL, quantity, (English, "9.81 m/s²", "nine point eight one metre per second squared | nine point eight one metres per second squared")),
    form("quantity", r"(?P<sign>[{BEFORE}])?(?P<a>{N}) ?(?P<first>[%°a-zA-Z]{1,2})[-–](?P<b>{N})(?P<space> ?)(?P<unit>{UNIT})", ALL, quantity, (English, "10%–20%", "ten to twenty percent")),
    form("quantity", r"(?P<sign>[{BEFORE}])?(?P<n>[1-9][0-9]?) (?P<x>{SLASHED}) ?(?P<unit>{UNIT})", ALL, mixed_quantity, (English, "1 1/2 km", "one and a half kilometre | one and a half kilometres")),
    form("quantity", r"(?P<sign>[{BEFORE}])?(?P<n>{I})? ?(?P<x>[{FR}]) ?(?P<unit>{UNIT})", ALL, mixed_quantity, (English, "2½ km", "two and a half kilometre | two and a half kilometres")),
    form("unit", r"{UNIT}", ALL, unit_alone, (English, "km/h", "kilometre per hour | kilometres per hour")),
    // Dates and times
    form("date", r"(?P<month>{MONTH}) (?P<d>[1-9][0-9]?)(?:–(?P<e>[1-9][0-9]?))?,? (?P<y>{Y})", EN, month_first, (English, "May 2, 2020", "May the second, twenty twenty")),
    form("date", r"(?P<month>{MONTH}) (?P<d>[1-9][0-9]?)(?:–(?P<e>[1-9][0-9]?))?(?P<end>st|nd|rd|th)(?:,? (?P<y>{Y}))?", EN, month_first, (English, "May 2nd", "May the second")),
    form("month and number", r"(?P<month>{MONTH}) (?P<d>[1-9][0-9]?)(?:–(?P<e>[1-9][0-9]?))?", EN, month_and_number, (English, "May 2", "May the second | May two")),
    form("date", r"(?P<d>[0-9]{1,2})(?:\.?º)?(?:–(?P<e>[0-9]{1,2}))? de (?P<month>{MONTH})(?: (?P<de>de|del) (?P<y>[1-9][0-9]{2}|{Y}))?", PT_ES, day_first, (Portuguese, "2 de maio de 2020", "dois de maio de dois mil e vinte")),
    form("date", r"(?P<d>[0-9]{1,2})/(?P<m>[0-9]{1,2})/(?P<y>{Y})", PT_ES, date, (Portuguese, "02/05/2020", "dois de maio de dois mil e vinte")),
    form("date", r"(?P<y>{Y})-(?P<m>[0-9]{2})-(?P<d>[0-9]{2})", ALL, date, (English, "2020-05-02", "May the second, twenty twenty")),
    form("date", r"(?P<one>[0-9]{1,2})/(?P<two>[0-9]{1,2})/(?P<y>{Y})", EN, day_or_month_first, (English, "2/5/2020", "May the second, twenty twenty | February the fifth, twenty twenty")),
    form("month and year", r"(?P<month>{MONTH}) (?P<y>{Y})", EN, month_and_year, (English, "May 1968", "May nineteen sixty eight")),
    form("month and year", r"(?P<month>{MONTH}) (?P<de>de|del) (?P<y>{Y})", PT_ES, month_and_year, (Portuguese, "maio de 1968", "maio de mil novecentos e sessenta e oito")),
    form("year with a prefix", r"(?P<w>{YEAR_PREFIX})-(?P<n>{Y})", ALL, prefixed_year, (English, "mid-1990", "mid nineteen ninety")),
    form("decade", r"(?:(?P<w>mid|early|late)-)?(?P<n>1[0-9]{2}0|20[0-9]0)s", EN, decade, (English, "1990s", "nineteen nineties")),
    form("decade", r"(?P<w>(?:mid|early|late)-|['’‘])(?P<n>[1-9]0)s", EN, decade, (English, "’90s", "nineties")),
    form("time", r"(?P<h>{H}):(?P<m>[0-5][0-9])(?:[-–](?P<h2>{H}):(?P<m2>[0-5][0-9]))?(?P<mark> ?h| ?(?:am|pm|AM|PM))", PT_ES, time, (Spanish, "9:30 h", "nueve y treinta")),
    form("time", r"(?P<h>1[0-2]|[1-9])(?:[:.](?P<m>[0-5][0-9]))? ?(?P<half>am|pm|AM|PM)", EN, english_time, (English, "9.30 am", "nine thirty AM")),
    form("hours", r"(?P<h>{H})h(?P<m>[0-5][0-9])(?:min)?", PT_ES, hours, (Portuguese, "14h30", "catorze horas e trinta minutos")),
    // Names, labels and abbreviations
    form("words", r"{W}(?:{PAUSE}{W})*-?", ALL, words, (English, "well-known", "well-known")),
    form("name with a number", r"[{A}]+(?:[0-9]{1,2}[A-Z]+)*[0-9]{1,2}[A-Z]*", ALL, name, (English, "B12", "B twelve")),
    form("name with a number", r"[{A}]['’]?{W}-[0-9]{1,2}(?:-{W})?", ALL, name, (English, "COVID-19", "COVID nineteen")),
    form("compound", r"(?P<n>{N})(?:[-–](?P<n2>{N}))?-(?P<w>[{A}]['’]?{W})(?:-(?P<z>[0-9]{1,2}))?", EN, compound, (English, "20-year-old", "twenty year old")),
    form("compound", r"(?P<w>{W})-(?P<n>[0-9]{1,2})(?P<end>st|nd|rd|th)(?P<more>(?:-{W})?)", EN, english_ordinals, (English, "mid-19th-century", "mid nineteenth century")),
    form("version", r"(?P<v>v?)(?P<n>[0-9]{1,2}(?:\.[0-9]{1,3}){0,3})", ALL, version, (English, "v1.4", "version one point four")),
    form("name with a dot", r"(?:[A-Za-z][A-Za-z0-9-]+)?(?:\.[a-z][a-z]+[0-9]?)+(?:['’]s)?", ALL, dotted, (English, "package.json", "package dot json")),
    form("and", r"&|{W}&{W}(?:&{W})*", ALL, and, (English, "Q&A", "Q and A")),
    form("Latin words", r"[Ee]t al", ALL, |found| reading(found.text), (English, "et al", "et al")),
    form("and, or", r"{AND_OR}", ALL, |found| reading(found.facts.joined.1), (English, "and/or", "and or")),
    form("number sign", r"[nN]\.?[º°]", PT_ES, |_| reading("número"), (Portuguese, "nº", "número")),
    form("label", r"(?P<label>{LABEL}) ?(?P<n>{N})(?:[-–](?P<n2>{I}))?(?P<o>\.?º)?", ALL, label, (English, "§ 5–7", "section five to seven")),
    form("law", r"(?P<law>(?:{LAW} ){1,3})(?:(?P<label>n\.?º|nº|Nº|N\.º|n°|N°) ?)?(?P<n>{I})/(?P<y>{Y}|[0-9]{2})", PT_ES, law, (Portuguese, "Lei 8.078/1990", "Lei oito mil e setenta e oito de mil novecentos e noventa")),
    form("Greek letter", r"(?P<letter>[{GREEK}])(?:-(?P<word>{W}))?", ALL, greek, (English, "β-lactam", "beta lactam")),
];

/// The patterns of one language, compiled once.
pub(crate) struct Table {
    pub(crate) facts: &'static Facts,
    pub(crate) rows: Vec<Row>,
}

pub(crate) struct Row {
    pub(crate) facts: &'static Facts,
    pub(crate) pattern: Regex,
    pub(crate) rule: Rule,
}

pub(crate) enum Rule {
    Read(&'static Form),
    Refuse(&'static Refused),
    /// The short forms of the language.
    Short,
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
    // The words, and not the signs: "milhões", and not `mi`.
    let long = facts.scales.iter().filter(|(word, said)| word == said).map(|(word, _)| *word);
    let short: Vec<String> = facts
        .short_months
        .split(' ')
        .flat_map(|month| [format!("{month}."), capital(month), capital(month) + "."])
        .collect();
    let ways_of = |list: &[Short]| {
        let mut ways: Vec<_> = list.iter().flat_map(|(ways, _)| ways.split(',')).collect();
        ways.sort_by_key(|way| std::cmp::Reverse(way.len()));
        let either_case = |way: &&str| {
            let (first, rest) = way.split_at(way.chars().next().map_or(0, char::len_utf8));
            format!(
                "[{}{}]{}",
                first.to_lowercase(),
                first.to_uppercase(),
                regex_lite::escape(rest)
            )
        };
        format!("(?:{})", ways.iter().map(either_case).collect::<Vec<_>>().join("|"))
    };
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
        ("{BEFORE}", SIGNS_BEFORE.iter().collect()),
        ("{FR}", FRACTIONS.iter().map(|(sign, _, _)| *sign).collect()),
        ("{SLASHED}", alternatives(FRACTIONS.iter().map(|(_, slashed, _)| *slashed))),
        ("{MONEY}", alternatives(facts.money.iter().map(|money| money.sign))),
        (
            "{MONEY_NAME}",
            alternatives(
                facts
                    .money
                    .iter()
                    .flat_map(|money| [money.one, money.many])
                    .flat_map(|name| name.split(' ')),
            ),
        ),
        ("{SCALE}", first(facts.scales)),
        ("{LONG_SCALE}", alternatives(long)),
        ("{MONTH}", months),
        ("{SHORT_MONTH}", alternatives(short.iter().map(String::as_str))),
        ("{YEAR_PREFIX}", alternatives(facts.prefixes_of_year.split(' '))),
        ("{AND_OR}", facts.joined.0.to_string()),
        ("{SHORT}", ways_of(facts.short)),
        ("{POINTED}", ways_of(facts.pointed)),
        ("{LABEL}", first(facts.labels)),
        ("{LAW}", with_capitals(LAWS.split_whitespace().collect())),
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
        let row = |pattern: &str, rule| {
            let pattern = expand(pattern, facts);
            let pattern = format!(
                "^(?P<lead>[(\"“‘'’«¿¡—…]*)(?P<form>{pattern})(?P<trail>[.!?…,;:\"”’')»—]*)(?: |$)"
            );
            let pattern = Regex::new(&pattern).unwrap_or_else(|error| panic!("{pattern}: {error}"));
            Row { facts, pattern, rule }
        };
        let read = FORMS.iter().filter(|form| form.languages.contains(&facts.language));
        let read = read.map(|form| row(form.pattern, Rule::Read(form)));
        let refused = REFUSED.iter().filter(|form| form.languages.contains(&facts.language));
        let refused = refused.map(|form| row(form.pattern, Rule::Refuse(form)));
        let short = row(r"{SHORT}\.?|{POINTED}\.", Rule::Short);
        Table { facts, rows: read.chain(refused).chain([short]).collect() }
    }
}

/// The text of a form, which is all that its rule sees.
pub(crate) struct Found<'a> {
    pub(crate) facts: &'static Facts,
    pub(crate) parts: Captures<'a>,
    pub(crate) text: &'a str,
}

impl<'a> Found<'a> {
    /// The part `name` of the pattern. Empty when the text does not have it.
    fn part(&self, name: &str) -> &'a str {
        self.parts.name(name).map_or("", |part| part.as_str())
    }

    fn number(&self, name: &str) -> Result<Number, No> {
        Number::of(self.part(name), self.facts)
    }
}

/// A number as it is written.
struct Number {
    whole: u64,
    decimals: Option<String>,
    /// "point", "coma".
    mark: &'static str,
    /// It has no groups and no decimals.
    plain: bool,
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
            return unclear::GROUPS.refuse();
        }
        // `3.5`.
        let mut groups = whole.split('.');
        let first = groups.next().unwrap_or_default();
        if facts.language == Portuguese
            && points > 0
            && (first.len() > 3 || first.starts_with('0') || groups.any(|one| one.len() != 3))
        {
            return unclear::POINT.refuse();
        }
        let digits: String = whole.chars().filter(char::is_ascii_digit).collect();
        if digits.len() > 15 {
            return unclear::TOO_LARGE.refuse();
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

    fn words(&self, facts: &Facts, gender: Gender) -> String {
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
    fn is_one(&self, language: Language) -> bool {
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

fn words(found: &Found<'_>) -> Readings {
    let (facts, text) = (found.facts, found.text);
    let text = text.replace("--", "—");
    // Each part between two dashes, with its point and no other mark.
    let parts = || {
        let other = |c| CLAUSE.contains(c) || CLOSING.contains(c) || "!?…".contains(c);
        text.split('—').map(move |part| {
            part.trim_start_matches(|c| OPENING.contains(c) || c == '’').trim_end_matches(other)
        })
    };
    // `etc.` and `km` have other words.
    let is_sign = |part: &str| {
        facts.full(part).is_some()
            || units::ALONE.contains(&part) && unit(part, facts.language).is_some()
    };
    if parts().any(is_sign) {
        return Err(OtherForm);
    }
    reading(text.trim_end_matches('-').replace('—', " — "))
}

fn integer(found: &Found<'_>) -> Readings {
    let (facts, number) = (found.facts, Number::of(found.text, found.facts)?);
    if number.decimals.is_some() {
        return Err(OtherForm);
    }
    if facts.language == English {
        return Ok(pairs_or_quantity(|say| say(&number)));
    }
    let mut all = genders(&number, |gender| number.words(facts, gender));
    // `404` is also "quatro zero quatro". Another code has no usual form.
    if number.plain
        && found.text.len() == 3
        && found.text[1..].starts_with('0')
        && !found.text.ends_with('0')
    {
        all.push(Ok(spell(found.text, facts.language)));
    }
    Ok(all)
}

/// The readings of an English form with plain numbers: `1945` is "nineteen forty five" or "one thousand nine hundred
/// and forty five", and `110` is "one ten" or "one hundred and ten". `words` gives those of the form, from the words of a number.
/// "1,945" is a quantity.
fn pairs_or_quantity(words: impl Fn(&dyn Fn(&Number) -> String) -> String) -> Vec<Reading> {
    let quantity = |number: &Number| number.words(Facts::of(English), Itself);
    let pairs = |number: &Number| {
        let whole = number.whole;
        if number.plain && (1000..10_000).contains(&whole) && (1..10).contains(&(whole % 1000)) {
            format!("{} oh {}", english(whole / 100), english(whole % 100))
        } else if number.plain && (100..10_000).contains(&whole) {
            english_pairs(whole)
        } else {
            quantity(number)
        }
    };
    vec![Ok(words(&pairs)), Ok(words(&quantity))]
}

/// The readings of a Portuguese or Spanish form with the number `number`: "duzentos" and "duzentas", and in Spanish
/// "veintiuno", "veintiún" and "veintiuna". `say` gives the words of the form for a gender.
fn genders(number: &Number, say: impl Fn(Gender) -> String) -> Vec<Reading> {
    if number.ends_in_noun(Portuguese) {
        let words = say(Itself);
        return vec![Ok(format!("{words} de")), Ok(words)];
    }
    if say(Masculine) == say(Feminine) {
        return vec![Ok(say(Itself))];
    }
    [Masculine, Itself, Feminine].map(|gender| Ok(say(gender))).into()
}

/// `3 x 4` as a product and as a size. Spanish has one word for the two, and `x` is also a letter.
fn times_or_by(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let signs: &[&str] = match facts.language {
        English => &["times", "by"],
        Portuguese => &["vezes", "por"],
        Spanish => return unclear::CROSS.refuse(),
    };
    let numbers = found.text.split(['x', 'X', '×']).map(|one| Number::of(one.trim(), facts));
    let numbers = numbers.collect::<Result<Vec<_>, _>>()?;
    let words: Vec<_> = numbers.iter().map(|number| number.words(facts, Itself)).collect();
    Ok(signs.iter().map(|sign| Ok(words.join(&format!(" {sign} ")))).collect())
}

/// `2/5/2020` with the day first and with the month first, when the two dates exist.
fn day_or_month_first(found: &Found<'_>) -> Readings {
    let part = |name| found.part(name).parse().unwrap_or(0);
    let (one, two) = (part("one"), part("two"));
    let date = |day: usize, month: usize| {
        let name = found.facts.months.get(month.checked_sub(1)?)?;
        let day = u64::try_from(day).ok().filter(|day| (1..=days_of(month)).contains(day))?;
        let words = format!("{name} the {}, {}", english_ordinal(day), year(found, "y"));
        Some(Ok(words))
    };
    let dates: Vec<_> = [date(one, two), date(two, one)].into_iter().flatten().collect();
    if dates.is_empty() { unclear::IMPOSSIBLE.refuse() } else { Ok(dates) }
}

fn decimal(found: &Found<'_>) -> Readings {
    let (facts, number) = (found.facts, Number::of(found.text, found.facts)?);
    let Some(decimals) = &number.decimals else { return Err(OtherForm) };
    let mut all = reading(number.words(facts, Itself))?;
    if !found.text.contains('.') {
        return Ok(all);
    }
    // `3.10` is also a version: each part of it is a whole number. Equal words are one reading, as in `3.1`.
    if !decimals.starts_with('0') {
        if decimals.len() > 15 {
            return unclear::TOO_LARGE.refuse();
        }
        let after = cardinal(decimals.parse().unwrap_or(0), facts.language, Itself);
        let whole = cardinal(number.whole, facts.language, Itself);
        all.push(Ok(format!("{whole} {} {after}", number.mark)));
    }
    // `9.30` is also a time. Its minutes have two digits.
    if let (Ok(minutes), 2) = (decimals.parse(), decimals.len()) {
        let hour = cardinal(number.whole, facts.language, Feminine);
        let after = cardinal(minutes, facts.language, Itself);
        if number.whole < 24 && minutes < 60 {
            let time = match (facts.language, minutes) {
                (English, 0) => format!("{hour} o'clock"),
                (English, 1..10) => format!("{hour} oh {after}"),
                (English, _) => format!("{hour} {after}"),
                (language, 0) => format!("{hour} {}", hour_noun(number.whole, language)),
                _ => format!("{hour} {} {after}", facts.and),
            };
            all.push(Ok(time));
        }
    }
    Ok(all)
}

fn digits(found: &Found<'_>) -> Readings {
    let words = spell(found.text, found.facts.language);
    if found.facts.language == English {
        return either([&words, &words.replace("zero", "oh")]);
    }
    reading(words)
}

fn scaled(found: &Found<'_>) -> Readings {
    let (facts, number, scale) = (found.facts, found.number("n")?, found.part("scale"));
    if scale == "mil" && number.whole == 1 && number.decimals.is_none() {
        return unclear::ONE_THOUSAND.refuse();
    }
    Ok(of_scale(scale, &number, facts, |gender| number.words(facts, gender)))
}

/// The readings of `number` and the word `scale`. `say` gives the words of the number for a gender.
fn of_scale(
    scale: &str,
    number: &Number,
    facts: &Facts,
    say: impl Fn(Gender) -> String,
) -> Vec<Reading> {
    if scale != "mil" {
        return vec![Ok(format!("{} {scale}", say(Masculine)))];
    }
    // "veintiún mil", also before a feminine noun.
    let words = |gender| format!("{} mil", say(if gender == Itself { Masculine } else { gender }));
    if number.whole < 100 && facts.language == Spanish {
        return vec![Ok(words(Masculine))];
    }
    genders(number, words)
}

/// The words of the scale `sign` after `number`: `mi` is "milhão" after 1, and "milhão" or "milhões" after 1,5. A word of the
/// author stays itself. Empty when `sign` is no scale.
fn scale_words(sign: &str, number: &Number, facts: &Facts) -> Vec<String> {
    let Some(many) = find(facts.scales, sign) else { return vec![] };
    let one = (number.is_one(facts.language) && many != sign).then(|| {
        let stem = many.strip_suffix("ões").map(|stem| format!("{stem}ão"));
        stem.or_else(|| many.strip_suffix("ones").map(|stem| format!("{stem}ón")))
    });
    match one.flatten() {
        Some(one) if number.decimals.is_some() => vec![one, many.to_string()],
        Some(one) => vec![one],
        None => vec![many.to_string()],
    }
}

/// The readings of the sign `symbol` after a number as a scale: `5 k`. `say` gives the words of the number for a gender.
/// `is_range`: `number` is the end of a range.
fn scaled_by_sign(
    symbol: &str,
    number: &Number,
    is_range: bool,
    facts: &Facts,
    say: impl Fn(Gender) -> String,
) -> Vec<Reading> {
    let is_one = number.whole == 1 && number.decimals.is_none() && !is_range;
    let mut all = vec![];
    for scale in scale_words(symbol, number, facts) {
        if scale == "mil" && is_one {
            // "mil", and no "um mil".
            all.push(Ok(say(Masculine).trim_end_matches(char::is_alphabetic).to_string() + "mil"));
        } else {
            all.extend(of_scale(&scale, number, facts, &say));
        }
    }
    all
}

/// True when `symbol` is the sign of a scale, such as `k`, and not its word.
fn is_scale_sign(symbol: &str, facts: &Facts) -> bool {
    find(facts.scales, symbol).is_some_and(|word| word != symbol)
}

fn signed(found: &Found<'_>) -> Readings {
    let (sign, number) = (found.part("sign"), found.number("n")?);
    let words = |gender| found.facts.sign_before(sign) + &number.words(found.facts, gender);
    if found.facts.language == English {
        return Ok(pairs_or_quantity(|say| found.facts.sign_before(sign) + &say(&number)));
    }
    Ok(genders(&number, words))
}

fn english_ordinals(found: &Found<'_>) -> Readings {
    let (number, before) = (found.number("n")?, found.part("w"));
    if english_end(number.whole) != found.part("end") {
        return unclear::ENDING.refuse();
    }
    let words = format!(
        "{} {}{}",
        before.replace('-', " "),
        english_ordinal(number.whole),
        found.part("more").replace('-', " ")
    );
    reading(words.trim_start().to_string())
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

fn ordinals(found: &Found<'_>) -> Readings {
    let (language, number) = (found.facts.language, found.number("n")?.whole);
    let end = found.part("end").trim_start_matches('.');
    let masculine = ordinal(number, language, false);
    let feminine = end == "ª" || end.ends_with('a');
    let short = matches!(number % 10, 1 | 3) && language == Spanish;
    let last = masculine.rsplit(' ').next().unwrap_or("");
    let right =
        matches!(end, "º" | "ª") || end == "er" && short || last.ends_with(&end.replace('a', "o"));
    if !right {
        return unclear::ENDING.refuse();
    }
    let before_noun = masculine.trim_end_matches('o').to_string();
    if end == "er" {
        return reading(before_noun);
    }
    // "el primer capítulo", and "el primero".
    if end == "º" && short {
        return either([&before_noun, &masculine]);
    }
    reading(if feminine { ordinal(number, language, true) } else { masculine })
}

fn fraction(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    if found.part("n").is_empty() {
        let all = facts.fraction(found.part("x")).ok_or(OtherForm)?;
        return Ok(all.iter().map(|words| Ok((*words).to_string())).collect());
    }
    // "duas xícaras e meia", "dois e meio".
    if facts.language != English {
        return unclear::HALF_NOUN.refuse();
    }
    reading(mixed(found)?)
}

/// "two and a half", in English.
fn mixed(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let [words] = facts.fraction(found.part("x")).ok_or(OtherForm)? else { return Err(OtherForm) };
    let half = if *words == "half" { "a half" } else { words };
    Ok(format!("{} {} {half}", found.number("n")?.words(facts, Itself), facts.and))
}

/// `2½ km`. In Portuguese and Spanish, and with no number, people say it in more than one way.
fn mixed_quantity(found: &Found<'_>) -> Readings {
    let (facts, symbol) = (found.facts, found.part("unit"));
    let is_unit = quantity_unit(symbol, true, facts).is_some();
    if !is_unit && !is_scale_sign(symbol, facts) {
        return Err(OtherForm);
    }
    if facts.language != English || found.part("n").is_empty() {
        return unclear::HALF_UNIT.refuse();
    }
    let words = facts.sign_before(found.part("sign")) + &mixed(found)?;
    let mut all = if is_unit {
        one_or_many(|one| Some(format!("{words} {}", quantity_unit(symbol, one, facts)?.0)))?
    } else {
        vec![]
    };
    all.extend(scaled_by_sign(symbol, &found.number("n")?, false, facts, |_| words.clone()));
    if units::is_also_itself(symbol, facts.language) {
        all.push(Ok(format!("{words} {symbol}")));
    }
    Ok(all)
}

/// The readings of an English measure: "a sixteen gigabyte stick" and "sixteen gigabytes". `say` gives the words with the
/// singular, or with the plural.
fn one_or_many(say: impl Fn(bool) -> Option<String>) -> Readings {
    let (one, many) = (say(true).ok_or(OtherForm)?, say(false).ok_or(OtherForm)?);
    Ok(vec![Ok(one), Ok(many)])
}

fn times(found: &Found<'_>) -> Readings {
    let (facts, number) = (found.facts, found.number("n")?);
    let [one, many] = facts.times;
    let noun = if number.is_one(facts.language) { one } else { many };
    reading(format!("{} {noun}", number.words(facts, Feminine)))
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
        unclear::DOWN.refuse()
    }
}

fn range(found: &Found<'_>) -> Readings {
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
        let words = |to: &str| {
            pairs_or_quantity(|say| format!("{} {to}{zero}{}", say(&first), say(&second)))
        };
        // "It ended 1–2."
        return Ok([words("to "), words("")].into_iter().flatten().collect());
    }
    Ok(genders(&second, |gender| {
        format!("{} {} {zero}{}", first.words(facts, gender), facts.to, second.words(facts, gender))
    }))
}

/// The words and the gender of a unit or a rate: `m/s²`, `mg/dose`.
fn quantity_unit(symbol: &str, one: bool, facts: &Facts) -> Option<(String, Gender)> {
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

fn quantity(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let (symbol, spaced) = (found.part("unit"), !found.part("space").is_empty());
    let is_unit = quantity_unit(symbol, true, facts).is_some();
    if !is_unit && !is_scale_sign(symbol, facts) {
        return Err(OtherForm);
    }
    let first = found.part("first");
    if !first.is_empty() && first != symbol {
        return Err(OtherForm);
    }
    let decimals = found.part("a").split_once('.').map(|(_, decimals)| decimals);
    if facts.language == Spanish
        && symbol == "h"
        && decimals.is_some_and(|part| part.len() == 2 && part < "60")
    {
        return unclear::TIME_DECIMAL.refuse();
    }
    // `5m`, `5h` and `1990s`.
    if !spaced && units::is_letter(symbol) {
        return Err(OtherForm);
    }
    let (first, second) = two(found)?;
    let number = second.as_ref().unwrap_or(&first);
    let of =
        if number.ends_in_noun(facts.language) && !"%‰".contains(symbol) { " de" } else { "" };
    let words = |gender| {
        let first = facts.sign_before(found.part("sign")) + &first.words(facts, gender);
        second.as_ref().map_or(first.clone(), |second| {
            format!("{first} {} {}", facts.to, second.words(facts, gender))
        })
    };
    let one = number.is_one(facts.language);
    let readings = |say: &dyn Fn(bool) -> Option<String>| {
        if facts.language == English && !one {
            one_or_many(say)
        } else {
            reading(say(one).ok_or(OtherForm)?)
        }
    };
    let mut all = if is_unit {
        readings(&|one| {
            let (unit, gender) = quantity_unit(symbol, one, facts)?;
            Some(format!("{}{of} {unit}", words(gender)))
        })?
    } else {
        vec![]
    };
    all.extend(scaled_by_sign(symbol, number, second.is_some(), facts, words));
    // "I live in flat 5 L."
    let itself = |say: &dyn Fn(&Number) -> String| {
        let to = second.as_ref().map(|second| format!(" {} {}", facts.to, say(second)));
        let sign = facts.sign_before(found.part("sign"));
        format!("{sign}{}{} {symbol}", say(&first), to.unwrap_or_default())
    };
    if units::is_also_itself(symbol, facts.language) {
        all.extend(if facts.language == English {
            pairs_or_quantity(itself)
        } else {
            vec![Ok(itself(&|number| number.words(facts, Itself)))]
        });
    }
    if symbol == "bps" {
        let [point, points] = facts.basis_points;
        all.extend(readings(&|one| {
            Some(format!("{}{of} {}", words(Masculine), if one { point } else { points }))
        })?);
    }
    Ok(all)
}

fn unit_alone(found: &Found<'_>) -> Readings {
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
    let say = |one| Some(quantity_unit(symbol, one, facts)?.0);
    let (one, many) = (say(true).ok_or(OtherForm)?, say(false).ok_or(OtherForm)?);
    Ok(vec![Ok(one), Ok(many)])
}

fn money(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let Money { one, many, cent, cents, gender, .. } =
        *facts.money.iter().find(|money| money.sign == found.part("money")).ok_or(OtherForm)?;
    let (first, second) = two(found)?;
    let number = second.as_ref().unwrap_or(&first);
    let single = number.is_one(facts.language);
    let to = |gender| match &second {
        Some(second) => {
            format!("{} {} {}", first.words(facts, gender), facts.to, second.words(facts, gender))
        }
        None => first.words(facts, gender),
    };
    let scales = scale_words(found.part("scale"), number, facts);
    // `singular` is the currency before a noun: "a five dollar bill".
    let say = |singular: bool, scale: Option<&str>| match (scale, &number.decimals) {
        (Some(scale), _) => {
            let of = if facts.language == English || scale == "mil" { "" } else { " de" };
            format!("{} {scale}{of} {}", to(Masculine), if singular { one } else { many })
        }
        (None, Some(decimals)) if decimals.len() == 2 && second.is_none() => {
            let part: u64 = decimals.parse().unwrap_or(0);
            let whole = cardinal(first.whole, facts.language, gender);
            let whole =
                format!("{whole} {}", if first.whole == 1 || singular { one } else { many });
            let part_words = format!(
                "{} {}",
                cardinal(part, facts.language, Masculine),
                if part == 1 || singular { cent } else { cents }
            );
            let and = if facts.language == Spanish { "con" } else { facts.and };
            match (first.whole, part) {
                (_, 0) => whole,
                // "a three dollar fifty ticket".
                (1.., _) if singular => {
                    let oh = if part < 10 { "oh " } else { "" };
                    format!("{whole} {oh}{}", cardinal(part, facts.language, Masculine))
                }
                (0, _) => part_words,
                _ => format!("{whole} {and} {part_words}"),
            }
        }
        _ => {
            let of = if number.ends_in_noun(facts.language) { " de" } else { "" };
            format!("{}{of} {}", to(gender), if single || singular { one } else { many })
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
    let say =
        |singular, scale| facts.sign_before(found.part("sign")) + &say(singular, scale) + &per;
    if facts.language == English {
        return one_or_many(|singular| Some(say(singular, scales.first().map(String::as_str))));
    }
    if scales.is_empty() {
        return reading(say(false, None));
    }
    Ok(scales.iter().map(|scale| Ok(say(false, Some(scale)))).collect())
}

fn cents(found: &Found<'_>) -> Readings {
    let (facts, number) = (found.facts, found.number("n")?);
    let name = if facts.language == English { "cent" } else { "centavo" };
    let say = |singular| {
        let end = if number.is_one(facts.language) || singular { "" } else { "s" };
        let sign = facts.sign_before(found.part("sign"));
        format!("{sign}{} {name}{end}", number.words(facts, Masculine))
    };
    if facts.language == English {
        return one_or_many(|singular| Some(say(singular)));
    }
    reading(say(false))
}

/// A year as people say it, from the part `name`.
fn year(found: &Found<'_>, name: &str) -> String {
    let year = found.part(name).parse().unwrap_or_default();
    if found.facts.language == English {
        english_pairs(year)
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

/// True when the month `month` has the day `day`.
fn is_date(day: u64, month: u64) -> bool {
    let month = usize::try_from(month).unwrap_or(0);
    (1..=12).contains(&month) && (1..=days_of(month)).contains(&day)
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
        return unclear::IMPOSSIBLE.refuse();
    }
    let the = if language == English { "the " } else { "" };
    match second {
        Some(second) if second <= first => unclear::DOWN.refuse(),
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

fn day_first(found: &Found<'_>) -> Readings {
    let (name, of) = (found.part("month"), found.facts.of);
    let days = days(found, month(found))?;
    if found.part("y").is_empty() {
        return reading(format!("{days} {of} {name}"));
    }
    reading(format!("{days} {of} {name} {} {}", found.part("de"), year(found, "y")))
}

fn month_and_year(found: &Found<'_>) -> Readings {
    let words = [found.part("month"), found.part("de"), &year(found, "y")].join(" ");
    reading(words.replace("  ", " "))
}

fn month_first(found: &Found<'_>) -> Readings {
    let end = found.part("end");
    let last = if found.part("e").is_empty() { "d" } else { "e" };
    if !end.is_empty() && english_end(found.part(last).parse().unwrap_or(0)) != end {
        return unclear::ENDING.refuse();
    }
    let days = days(found, month(found))?;
    let year =
        if found.part("y").is_empty() { String::new() } else { format!(", {}", year(found, "y")) };
    reading(format!("{} the {days}{year}", found.part("month")))
}

/// `May 2` is a day, or the number counts what comes after it: "In May 2 people came."
fn month_and_number(found: &Found<'_>) -> Readings {
    let (name, days) = (found.part("month"), days(found, month(found))?);
    let (first, second) = (found.number("d")?, found.number("e").ok());
    let quantity =
        second.map_or(String::new(), |second| format!(" to {}", second.words(found.facts, Itself)));
    either([
        &format!("{name} the {days}"),
        &format!("{name} {}{quantity}", first.words(found.facts, Itself)),
    ])
}

fn date(found: &Found<'_>) -> Readings {
    let (facts, month) = (found.facts, found.part("m").parse().unwrap_or(0));
    let (days, year) = (days(found, month)?, year(found, "y"));
    let name = facts.months[month - 1];
    reading(if facts.language == English {
        format!("{name} the {days}, {year}")
    } else {
        format!("{days} de {name} de {year}")
    })
}

fn prefixed_year(found: &Found<'_>) -> Readings {
    reading(format!("{} {}", found.part("w"), year(found, "n")))
}

fn decade(found: &Found<'_>) -> Readings {
    let number: u64 = found.part("n").parse().map_err(|_| OtherForm)?;
    let words =
        if number < 100 { cardinal(number, English, Itself) } else { english_pairs(number) };
    let words =
        words.strip_suffix('y').map_or_else(|| format!("{words}s"), |stem| format!("{stem}ies"));
    reading(
        format!("{} {words}", found.part("w").trim_end_matches(['-', '\'', '’', '‘']))
            .trim_start()
            .to_string(),
    )
}

fn english_time(found: &Found<'_>) -> Readings {
    let half = found.part("half").to_uppercase();
    let number = |name| found.part(name).parse::<u64>().unwrap_or(0);
    let words = |number| cardinal(number, English, Itself);
    let hours = words(number("h"));
    reading(match number("m") {
        0 => format!("{hours} {half}"),
        minutes @ 1..10 => format!("{hours} oh {} {half}", words(minutes)),
        minutes => format!("{hours} {} {half}", words(minutes)),
    })
}

/// `9:30 h`, and `9:30 am` in Spanish. `9:30` with no mark is also a ratio, a score or a verse.
fn time(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let half = match found.part("mark").trim_start() {
        "h" => String::new(),
        _ if facts.language != Spanish => return Err(OtherForm),
        "am" | "AM" => " a eme".to_string(),
        _ => " pe eme".to_string(),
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
    let words = if second.is_empty() {
        first + &half
    } else {
        format!("{first} {} {}{half}", facts.to, one(second, found.part("m2")))
    };
    reading(words)
}

fn hour_noun(hour: u64, language: Language) -> &'static str {
    if hour == 1 || hour == 0 && language == Portuguese { "hora" } else { "horas" }
}

fn hours(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let (hour, minutes): (u64, u64) =
        (found.part("h").parse().unwrap_or(0), found.part("m").parse().unwrap_or(0));
    let hours =
        format!("{} {}", cardinal(hour, facts.language, Feminine), hour_noun(hour, facts.language));
    let noun = if minutes == 1 { "minuto" } else { "minutos" };
    reading(if minutes == 0 {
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

fn name(found: &Found<'_>) -> Readings {
    reading(with_numbers(found.text, found.facts.language))
}

fn compound(found: &Found<'_>) -> Readings {
    let (noun, number) = (found.part("w"), found.number("n")?);
    let second = (!found.part("n2").is_empty()).then(|| found.number("n2")).transpose()?;
    if second.as_ref().is_some_and(|second| !second.larger(&number)) {
        return unclear::DOWN.refuse();
    }
    let noun = unit(noun, English).map_or_else(|| noun.replace('-', " "), |unit| unit.one);
    let last = with_numbers(found.part("z"), English);
    Ok(pairs_or_quantity(|say| {
        let to = second.as_ref().map_or_else(String::new, |second| format!(" to {}", say(second)));
        format!("{}{to} {noun} {last}", say(&number)).trim_end().to_string()
    }))
}

fn version(found: &Found<'_>) -> Readings {
    let (facts, text) = (found.facts, found.part("n"));
    let parts: Vec<u64> = text.split('.').filter_map(|part| part.parse().ok()).collect();
    let marked = !found.part("v").is_empty();
    // `1.000.000` is a whole number in Portuguese and Spanish.
    let groups = facts.language != English && text.split('.').skip(1).all(|part| part.len() == 3);
    if !marked && (parts.len() < 3 || groups) {
        return Err(OtherForm);
    }
    // `19.12.86` and `12.19.86`: a day, a month and a year of two digits, when this date exists.
    let has_year = text.rsplit('.').next().is_some_and(|year| year.len() == 2);
    if let [one, two, _] = parts[..]
        && !marked
        && has_year
        && (is_date(one, two) || is_date(two, one))
    {
        return unclear::VERSION_DATE.refuse();
    }
    if parts.iter().any(|part| *part > 99) {
        return unclear::CODE.refuse();
    }
    let words: Vec<_> = parts.iter().map(|part| cardinal(*part, facts.language, Itself)).collect();
    let words = words.join(&format!(" {} ", facts.point));
    reading(if marked { format!("{} {words}", facts.version) } else { words })
}

fn dotted(found: &Found<'_>) -> Readings {
    let long = found.text.split(|c: char| !c.is_ascii_digit()).any(|digits| digits.len() > 2);
    if long {
        return Err(OtherForm);
    }
    let parts: Vec<_> =
        found.text.split('.').map(|part| with_numbers(part, found.facts.language)).collect();
    reading(parts.join(&format!(" {} ", found.facts.dot)).trim_start().to_string())
}

fn and(found: &Found<'_>) -> Readings {
    reading(found.text.replace('&', &format!(" {} ", found.facts.and)).trim().to_string())
}

/// `π`, `β-lactam`.
fn greek(found: &Found<'_>) -> Readings {
    let letter = found.part("letter").chars().next().and_then(|c| found.facts.greek(c));
    reading(format!("{} {}", letter.ok_or(OtherForm)?, found.part("word")).trim_end().to_string())
}

/// What to write for `U.S.`
pub(crate) fn initials(text: &str, _: &Facts) -> Option<String> {
    Some(text.replace('.', ""))
}

fn label(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    let noun = find(facts.labels, found.part("label")).ok_or(OtherForm)?;
    let second = found.part("n2");
    let first = found.number("n")?;
    if !found.part("o").is_empty() {
        let small = first.decimals.is_none()
            && (1..1000).contains(&first.whole)
            && facts.language != English;
        return if small {
            reading(format!("{noun} {}", ordinal(first.whole, facts.language, false)))
        } else {
            Err(OtherForm)
        };
    }
    if facts.language == English && second.is_empty() {
        return Ok(pairs_or_quantity(|say| format!("{noun} {}", say(&first))));
    }
    let first_words = first.words(facts, Itself);
    if second.is_empty() {
        return reading(format!("{noun} {first_words}"));
    }
    let second = found.number("n2")?;
    if second.larger(&first) {
        reading(format!("{noun} {first_words} {} {}", facts.to, second.words(facts, Itself)))
    } else {
        unclear::DOWN.refuse()
    }
}

/// The names of a law, and the words between its name and its number.
const LAWS: &str = "lei decreto decreto-lei Decreto-Lei portaria resolução emenda medida instrução súmula complementar provisória normativa \
        federal estadual municipal constitucional ley real orden resolución directiva orgánica reglamento legislativo decreto-ley Decreto-Ley";

fn law(found: &Found<'_>) -> Readings {
    let facts = found.facts;
    if found.part("y").len() == 2 {
        return unclear::SHORT_YEAR.refuse();
    }
    let label = if found.part("label").is_empty() { "" } else { "número " };
    let number = found.number("n")?.words(facts, Itself);
    reading(format!("{}{label}{number} de {}", found.part("law"), year(found, "y")))
}
