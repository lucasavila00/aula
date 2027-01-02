//! The number words of the three languages.

use crate::Language;

/// The form of a number that has more than one: "um" and "uma", "duzentos" and "duzentas".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Gender {
    /// Before a masculine noun: "un", "um".
    Masculine,
    /// Before a feminine noun: "una", "uma".
    Feminine,
    /// The number names itself: "uno", "um".
    Itself,
}

use Gender::{Feminine, Masculine};

const ENGLISH: [&str; 20] = [
    "zero",
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
    "fifteen",
    "sixteen",
    "seventeen",
    "eighteen",
    "nineteen",
];
const ENGLISH_TENS: [&str; 10] =
    ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
const PORTUGUESE: [&str; 20] = [
    "zero",
    "um",
    "dois",
    "três",
    "quatro",
    "cinco",
    "seis",
    "sete",
    "oito",
    "nove",
    "dez",
    "onze",
    "doze",
    "treze",
    "catorze",
    "quinze",
    "dezesseis",
    "dezessete",
    "dezoito",
    "dezenove",
];
const PORTUGUESE_TENS: [&str; 10] = [
    "",
    "",
    "vinte",
    "trinta",
    "quarenta",
    "cinquenta",
    "sessenta",
    "setenta",
    "oitenta",
    "noventa",
];
const PORTUGUESE_HUNDREDS: [&str; 10] = [
    "",
    "cento",
    "duzentos",
    "trezentos",
    "quatrocentos",
    "quinhentos",
    "seiscentos",
    "setecentos",
    "oitocentos",
    "novecentos",
];
const SPANISH: [&str; 30] = [
    "cero",
    "uno",
    "dos",
    "tres",
    "cuatro",
    "cinco",
    "seis",
    "siete",
    "ocho",
    "nueve",
    "diez",
    "once",
    "doce",
    "trece",
    "catorce",
    "quince",
    "dieciséis",
    "diecisiete",
    "dieciocho",
    "diecinueve",
    "veinte",
    "veintiuno",
    "veintidós",
    "veintitrés",
    "veinticuatro",
    "veinticinco",
    "veintiséis",
    "veintisiete",
    "veintiocho",
    "veintinueve",
];
const SPANISH_TENS: [&str; 10] =
    ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const SPANISH_HUNDREDS: [&str; 10] = [
    "",
    "ciento",
    "doscientos",
    "trescientos",
    "cuatrocientos",
    "quinientos",
    "seiscientos",
    "setecientos",
    "ochocientos",
    "novecientos",
];

/// The words of `n`, which has 15 digits or fewer.
pub(crate) fn cardinal(n: u64, language: Language, gender: Gender) -> String {
    match language {
        Language::English => english(n),
        Language::Portuguese => portuguese(n, gender),
        Language::Spanish => spanish(n, gender),
    }
}

/// The parts of `n` with a scale word above a thousand, and the rest.
fn scales(
    mut n: u64,
    scales: &[(u64, &str, &str)],
    count: impl Fn(u64) -> String,
) -> (Vec<String>, u64) {
    let mut out = vec![];
    for &(size, one, many) in scales {
        if n >= size {
            out.push(format!("{} {}", count(n / size), if n / size == 1 { one } else { many }));
            n %= size;
        }
    }
    (out, n)
}

pub(crate) fn english(n: u64) -> String {
    const SCALES: [(u64, &str, &str); 4] = [
        (1_000_000_000_000, "trillion", "trillion"),
        (1_000_000_000, "billion", "billion"),
        (1_000_000, "million", "million"),
        (1000, "thousand", "thousand"),
    ];
    let small = |n: u64| match n {
        0..20 => ENGLISH[n as usize].to_string(),
        _ if n.is_multiple_of(10) => ENGLISH_TENS[n as usize / 10].to_string(),
        _ => format!("{} {}", ENGLISH_TENS[n as usize / 10], ENGLISH[n as usize % 10]),
    };
    let (mut out, rest) = scales(n, &SCALES, english);
    if rest >= 100 {
        out.push(format!("{} hundred", ENGLISH[rest as usize / 100]));
    }
    if rest % 100 > 0 || out.is_empty() {
        let and = if out.is_empty() { "" } else { "and " };
        out.push(format!("{and}{}", small(rest % 100)));
    }
    out.join(" ")
}

/// The feminine of a hundred: "duzentas".
fn hundred(word: &str, n: u64, gender: Gender) -> String {
    match word.strip_suffix("os") {
        Some(stem) if gender == Feminine && n >= 200 => format!("{stem}as"),
        _ => word.to_string(),
    }
}

fn portuguese(n: u64, gender: Gender) -> String {
    const SCALES: [(u64, &str, &str); 3] = [
        (1_000_000_000_000, "trilhão", "trilhões"),
        (1_000_000_000, "bilhão", "bilhões"),
        (1_000_000, "milhão", "milhões"),
    ];
    let below = |n: u64| {
        if n == 100 {
            return "cem".to_string();
        }
        let mut out = vec![];
        if n >= 100 {
            out.push(hundred(PORTUGUESE_HUNDREDS[n as usize / 100], n, gender));
        }
        let mut rest = n % 100;
        if rest >= 20 {
            out.push(PORTUGUESE_TENS[rest as usize / 10].to_string());
            rest %= 10;
        }
        if rest > 0 || out.is_empty() {
            out.push(match (rest, gender) {
                (1, Feminine) => "uma".to_string(),
                (2, Feminine) => "duas".to_string(),
                _ => PORTUGUESE[rest as usize].to_string(),
            });
        }
        out.join(" e ")
    };
    let (mut out, rest) = scales(n, &SCALES, |count| portuguese(count, Masculine));
    let (thousands, units) = (rest / 1000, rest % 1000);
    // "e" comes before the last part when it is short: "mil e quinhentos", but "mil duzentos e um".
    let and = |out: &[String], part: u64| {
        if !out.is_empty() && (part < 100 || part.is_multiple_of(100)) { "e " } else { "" }
    };
    if thousands > 0 {
        let and = if units == 0 { and(&out, thousands) } else { "" };
        let count = if thousands == 1 { String::new() } else { below(thousands) + " " };
        out.push(format!("{and}{count}mil"));
    }
    if units > 0 || out.is_empty() {
        out.push(format!("{}{}", and(&out, units), below(units)));
    }
    out.join(" ")
}

fn spanish(n: u64, gender: Gender) -> String {
    const SCALES: [(u64, &str, &str); 2] =
        [(1_000_000_000_000, "billón", "billones"), (1_000_000, "millón", "millones")];
    let below = |n: u64, gender: Gender| {
        if n == 100 {
            return "cien".to_string();
        }
        let mut out = vec![];
        if n >= 100 {
            out.push(hundred(SPANISH_HUNDREDS[n as usize / 100], n, gender));
        }
        let rest = n % 100;
        let unit = |unit: usize| match (unit, gender) {
            (1, Masculine) => "un",
            (1, Feminine) => "una",
            (21, Masculine) => "veintiún",
            (21, Feminine) => "veintiuna",
            _ => SPANISH[unit],
        };
        match rest {
            0 if !out.is_empty() => {}
            0..30 => out.push(unit(rest as usize).to_string()),
            _ if rest.is_multiple_of(10) => out.push(SPANISH_TENS[rest as usize / 10].to_string()),
            _ => out.push(format!(
                "{} y {}",
                SPANISH_TENS[rest as usize / 10],
                unit(rest as usize % 10)
            )),
        }
        out.join(" ")
    };
    let (mut out, rest) = scales(n, &SCALES, |count| spanish(count, Masculine));
    match rest / 1000 {
        0 => {}
        1 => out.push("mil".to_string()),
        thousands => {
            let gender = if gender == Feminine { Feminine } else { Masculine };
            out.push(format!("{} mil", below(thousands, gender)));
        }
    }
    if rest % 1000 > 0 || out.is_empty() {
        out.push(below(rest % 1000, gender));
    }
    out.join(" ")
}

/// A number of three or four digits as English says it in pairs: "nineteen oh five", "one ten".
pub(crate) fn english_pairs(n: u64) -> String {
    let (century, year) = (n / 100, n % 100);
    match year {
        _ if century.is_multiple_of(10) && year < 10 => english(n),
        0 => format!("{} hundred", english(century)),
        1..10 => format!("{} oh {}", english(century), english(year)),
        _ => format!("{} {}", english(century), english(year)),
    }
}

/// The ordinal of `n` in English: "twenty second".
pub(crate) fn english_ordinal(n: u64) -> String {
    let words = english(n);
    let (before, last) = words.rsplit_once(' ').map_or(("", &*words), |(a, b)| (a, b));
    let last = match last {
        "one" => "first".to_string(),
        "two" => "second".to_string(),
        "three" => "third".to_string(),
        "five" => "fifth".to_string(),
        "eight" => "eighth".to_string(),
        "nine" => "ninth".to_string(),
        "twelve" => "twelfth".to_string(),
        _ => {
            last.strip_suffix('y').map_or_else(|| format!("{last}th"), |stem| format!("{stem}ieth"))
        }
    };
    format!("{before} {last}").trim_start().to_string()
}

const PORTUGUESE_ORDINALS: [[&str; 10]; 4] = [
    ["", "milésimo", "segundo milésimo", "terceiro milésimo", "", "", "", "", "", ""],
    [
        "",
        "centésimo",
        "ducentésimo",
        "trecentésimo",
        "quadringentésimo",
        "quingentésimo",
        "sexcentésimo",
        "septingentésimo",
        "octingentésimo",
        "noningentésimo",
    ],
    [
        "",
        "décimo",
        "vigésimo",
        "trigésimo",
        "quadragésimo",
        "quinquagésimo",
        "sexagésimo",
        "septuagésimo",
        "octogésimo",
        "nonagésimo",
    ],
    [
        "", "primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo",
        "nono",
    ],
];
const SPANISH_ORDINALS: [[&str; 10]; 4] = [
    ["", "milésimo", "dosmilésimo", "tresmilésimo", "", "", "", "", "", ""],
    [
        "",
        "centésimo",
        "ducentésimo",
        "tricentésimo",
        "cuadringentésimo",
        "quingentésimo",
        "sexcentésimo",
        "septingentésimo",
        "octingentésimo",
        "noningentésimo",
    ],
    [
        "",
        "décimo",
        "vigésimo",
        "trigésimo",
        "cuadragésimo",
        "quincuagésimo",
        "sexagésimo",
        "septuagésimo",
        "octogésimo",
        "nonagésimo",
    ],
    [
        "", "primero", "segundo", "tercero", "cuarto", "quinto", "sexto", "séptimo", "octavo",
        "noveno",
    ],
];

/// The ordinal of `n`, 1 to 3,999, in Portuguese or Spanish: "vigésima segunda".
pub(crate) fn ordinal(n: u64, language: Language, feminine: bool) -> String {
    let table =
        if language == Language::Portuguese { &PORTUGUESE_ORDINALS } else { &SPANISH_ORDINALS };
    let digits = [n / 1000, n / 100 % 10, n / 10 % 10, n % 10];
    let words = table.iter().zip(digits).map(|(words, digit)| words[digit as usize]);
    let words = words.flat_map(str::split_whitespace).map(|word| match word.strip_suffix('o') {
        Some(stem) if feminine => format!("{stem}a"),
        _ => word.to_string(),
    });
    words.collect::<Vec<_>>().join(" ")
}

/// The value of the Roman number `text`, when it is a correct one: 1 to 3,999.
pub(crate) fn roman(text: &str) -> Option<u64> {
    const PARTS: [(&str, u64); 13] = [
        ("M", 1000),
        ("CM", 900),
        ("D", 500),
        ("CD", 400),
        ("C", 100),
        ("XC", 90),
        ("L", 50),
        ("XL", 40),
        ("X", 10),
        ("IX", 9),
        ("V", 5),
        ("IV", 4),
        ("I", 1),
    ];
    let (mut rest, mut value) = (text, 0);
    let mut correct = String::new();
    for (letters, size) in PARTS {
        while let Some(after) = rest.strip_prefix(letters) {
            (rest, value) = (after, value + size);
        }
    }
    let mut left = value;
    for (letters, size) in PARTS {
        while left >= size {
            correct.push_str(letters);
            left -= size;
        }
    }
    (rest.is_empty() && (1..4000).contains(&value) && correct == text).then_some(value)
}
