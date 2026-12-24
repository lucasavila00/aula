//! The Spanish rules of the spoken step, with their own number words: `1.024` is
//! "mil veinticuatro", `3,5` is "tres coma cinco", and a number takes the gender of the noun after
//! it ("una hora", "un kilómetro"); alone, one is "uno".

use super::pt::{date_words, ends_in_scale_noun, localized_number, localized_number_len};
use super::{Gender, Money, Rules, Unit};

/// The rules of Spanish.
pub(crate) struct Spanish;

const M: Gender = Gender::Masculine;
const F: Gender = Gender::Feminine;

const fn unit(
    symbol: &'static str,
    one: &'static str,
    more: &'static str,
    gender: Gender,
    alone: bool,
) -> Unit {
    Unit { symbol, one, more, gender, alone }
}

const DIGITS: [&str; 10] =
    ["cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve"];

const LOW: [&str; 30] = [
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

const TENS: [&str; 10] = [
    "",
    "",
    "veinte",
    "treinta",
    "cuarenta",
    "cincuenta",
    "sesenta",
    "setenta",
    "ochenta",
    "noventa",
];

const HUNDREDS: [&str; 10] = [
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

const MONTHS: [&str; 12] = [
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
];

impl Rules for Spanish {
    /// `$` and `US$` alone are the currency words; with a number after them they are amounts.
    const SYMBOLS: &'static [(&'static str, &'static str)] = &[
        ("!=", "distinto de"),
        ("#", "numeral"),
        ("$", "pesos"),
        ("->", "flecha"),
        ("<", "menor que"),
        (">", "mayor que"),
        ("=>", "flecha"),
        ("US$", "dólares"),
        ("≤", "menor o igual a"),
        ("≥", "mayor o igual a"),
        ("∈", "pertenece a"),
        ("∑", "suma"),
    ];

    const UNITS: &'static [Unit] = &[
        unit("%", "por ciento", "por ciento", M, false),
        unit("°C", "grado Celsius", "grados Celsius", M, false),
        unit("°F", "grado Fahrenheit", "grados Fahrenheit", M, false),
        unit("GB", "gigabyte", "gigabytes", M, true),
        unit("GHz", "gigahercio", "gigahercios", M, true),
        unit("GiB", "gibibyte", "gibibytes", M, true),
        unit("Hz", "hercio", "hercios", M, true),
        unit("KB", "kilobyte", "kilobytes", M, true),
        unit("KiB", "kibibyte", "kibibytes", M, true),
        unit("MB", "megabyte", "megabytes", M, true),
        unit("MHz", "megahercio", "megahercios", M, true),
        unit("MiB", "mebibyte", "mebibytes", M, true),
        unit("TB", "terabyte", "terabytes", M, true),
        unit("cm", "centímetro", "centímetros", M, true),
        unit("dB", "decibel", "decibeles", M, true),
        unit("g", "gramo", "gramos", M, false),
        unit("h", "hora", "horas", F, false),
        unit("kg", "kilogramo", "kilogramos", M, true),
        unit("km", "kilómetro", "kilómetros", M, true),
        unit("km/h", "kilómetro por hora", "kilómetros por hora", M, false),
        unit("kHz", "kilohercio", "kilohercios", M, true),
        unit("m", "metro", "metros", M, false),
        unit("mg", "miligramo", "miligramos", M, true),
        unit("min", "minuto", "minutos", M, false),
        unit("ml", "mililitro", "mililitros", M, true),
        unit("mL", "mililitro", "mililitros", M, true),
        unit("mm", "milímetro", "milímetros", M, true),
        unit("ms", "milisegundo", "milisegundos", M, true),
        unit("ns", "nanosegundo", "nanosegundos", M, true),
        unit("px", "píxel", "píxeles", M, true),
        unit("s", "segundo", "segundos", M, false),
        unit("µs", "microsegundo", "microsegundos", M, true),
    ];

    /// `US$` comes before `$`, which it ends with.
    const MONEY: &'static [Money] = &[
        Money {
            sign: "US$",
            one: "dólar",
            more: "dólares",
            gender: M,
            cent_one: "centavo",
            cent_more: "centavos",
        },
        Money {
            sign: "$",
            one: "peso",
            more: "pesos",
            gender: M,
            cent_one: "centavo",
            cent_more: "centavos",
        },
        Money {
            sign: "€",
            one: "euro",
            more: "euros",
            gender: M,
            cent_one: "céntimo",
            cent_more: "céntimos",
        },
    ];

    const SCALES: &'static [(&'static str, bool)] = &[
        ("mil", false),
        ("millón", true),
        ("millones", true),
        ("billón", true),
        ("billones", true),
        ("trillón", true),
        ("trillones", true),
    ];
    const CENTS_JOIN: &'static str = "con";
    const OF: &'static str = "de";
    const DOT: &'static str = "punto";
    const POINT: &'static str = "punto";
    const TIMES: Unit = unit("x", "vez", "veces", F, false);
    const ABOUT: &'static str = "cerca de";
    const DASH: &'static str = "guion";
    const PLUS: &'static str = "más";

    fn number_len(t: &str) -> usize {
        localized_number_len(t)
    }

    /// A decimal number before a masculine noun keeps "uno" (`1,5 km` is "uno coma cinco
    /// kilómetros"); only a whole number takes "un".
    fn number(n: &str, gender: Option<Gender>) -> String {
        let gender = if n.contains(',') && gender == Some(M) { None } else { gender };
        localized_number(n, gender, "menos", "coma", "punto", &cardinal)
    }

    fn cents(n: &str) -> Option<(&str, &str)> {
        let (int, cents) = n.rsplit_once(',')?;
        (cents.len() == 2).then_some((int, cents))
    }

    fn ends_in_noun(n: &str) -> bool {
        ends_in_scale_noun(n)
    }

    fn rule(core: &str) -> Option<String> {
        ordinal(core).or_else(|| time(core)).or_else(|| date(core))
    }

    /// `²` is "al cuadrado", `³` "al cubo", and others "elevado a" the number (`⁻³` is "elevado a
    /// menos tres").
    fn power(run: &str) -> Option<String> {
        let (minus, said) = super::superscript_parts(run)?;
        let said = if said == "n" { said } else { cardinal(&said, None) };
        Some(match (minus, said.as_str()) {
            (false, "dos") => "al cuadrado".to_string(),
            (false, "tres") => "al cubo".to_string(),
            (true, _) => format!("elevado a menos {said}"),
            _ => format!("elevado a {said}"),
        })
    }
}

/// The words of a value below a hundred: one is "uno" alone, "un" before a masculine noun and "una"
/// before a feminine one.
fn below_hundred(n: u32, gender: Option<Gender>) -> String {
    let one = |word: &str| match gender {
        None => word.to_string(),
        Some(M) => format!("{}ún", word.trim_end_matches("uno")),
        Some(F) => format!("{}una", word.trim_end_matches("uno")),
    };
    match n {
        1 => match gender {
            None => "uno".to_string(),
            Some(M) => "un".to_string(),
            Some(F) => "una".to_string(),
        },
        21 => one("veintiuno"),
        0..=29 => LOW[n as usize].to_string(),
        _ => match n % 10 {
            0 => TENS[(n / 10) as usize].to_string(),
            u => format!("{} y {}", TENS[(n / 10) as usize], below_hundred(u, gender)),
        },
    }
}

/// The words of a value below a thousand.
fn below_thousand(n: u32, gender: Option<Gender>) -> String {
    if n == 100 {
        return "cien".to_string();
    }
    let (h, rest) = (n / 100, n % 100);
    if h == 0 {
        return below_hundred(rest, gender);
    }
    let hundreds = HUNDREDS[h as usize];
    let hundreds = match hundreds.strip_suffix("os") {
        Some(stem) if gender == Some(F) && h > 1 => format!("{stem}as"),
        _ => hundreds.to_string(),
    };
    if rest == 0 { hundreds } else { format!("{hundreds} {}", below_hundred(rest, gender)) }
}

/// The words of a value below a million: "mil veinticuatro", "veintiún mil".
fn below_million(n: u64, gender: Option<Gender>) -> String {
    let (t, u) = ((n / 1000) as u32, (n % 1000) as u32);
    let thousands = match t {
        0 => String::new(),
        1 => "mil".to_string(),
        // "veintiún mil", "veintiuna mil": a thousand is said as a noun.
        _ => format!("{} mil", below_thousand(t, Some(gender.unwrap_or(M)))),
    };
    match (thousands.is_empty(), u) {
        (true, _) => below_thousand(u, gender),
        (false, 0) => thousands,
        (false, _) => format!("{thousands} {}", below_thousand(u, gender)),
    }
}

/// The cardinal words of a run of digits, in `gender` (None: the number alone). A run with a
/// leading zero, or of more than eighteen digits, is said digit by digit.
pub(crate) fn cardinal(digits: &str, gender: Option<Gender>) -> String {
    if digits.len() > 18 || (digits.len() > 1 && digits.starts_with('0')) {
        return super::digit_words(digits, &DIGITS);
    }
    let Ok(value) = digits.parse::<u64>() else {
        return super::digit_words(digits, &DIGITS);
    };
    if value == 0 {
        return DIGITS[0].to_string();
    }
    let (billions, millions, rest) =
        (value / 1_000_000_000_000, value / 1_000_000 % 1_000_000, value % 1_000_000);
    let mut parts = Vec::new();
    match billions {
        0 => {}
        1 => parts.push("un billón".to_string()),
        b => parts.push(format!("{} billones", below_million(b, Some(M)))),
    }
    match millions {
        0 => {}
        1 => parts.push("un millón".to_string()),
        m => parts.push(format!("{} millones", below_million(m, Some(M)))),
    }
    if rest > 0 {
        parts.push(below_million(rest, gender));
    }
    parts.join(" ")
}

const ORDINAL_UNITS: [&str; 10] = [
    "", "primero", "segundo", "tercero", "cuarto", "quinto", "sexto", "séptimo", "octavo", "noveno",
];
const ORDINAL_TENS: [&str; 10] = [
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
];
const ORDINAL_HUNDREDS: [&str; 10] = [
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
];

/// An ordinal (`3º`, `3ª`, `21º`): "tercero", "tercera", "vigésimo primero". Up to 999.
fn ordinal(t: &str) -> Option<String> {
    let (digits, feminine) = match t.strip_suffix('º') {
        Some(d) => (d, false),
        None => (t.strip_suffix('ª')?, true),
    };
    let n: usize = digits.parse().ok().filter(|n| (1..1000).contains(n))?;
    let words: Vec<String> =
        [ORDINAL_HUNDREDS[n / 100], ORDINAL_TENS[n / 10 % 10], ORDINAL_UNITS[n % 10]]
            .into_iter()
            .filter(|w| !w.is_empty())
            .map(|w| match (feminine, w.strip_suffix('o')) {
                (true, Some(stem)) => format!("{stem}a"),
                _ => w.to_string(),
            })
            .collect();
    Some(words.join(" "))
}

/// A time (`9:30`, `14:00`): "nueve y treinta", "catorce horas", "una hora".
fn time(t: &str) -> Option<String> {
    let (h, m) = t.split_once(':')?;
    if h.is_empty()
        || h.len() > 2
        || m.len() != 2
        || !(h.chars().chain(m.chars())).all(|c| c.is_ascii_digit())
    {
        return None;
    }
    let (hour, minute): (u32, u32) = (h.parse().ok()?, m.parse().ok()?);
    if hour > 23 || minute > 59 {
        return None;
    }
    let hours = cardinal(&hour.to_string(), Some(F));
    Some(match minute {
        0 if hour == 1 => format!("{hours} hora"),
        0 => format!("{hours} horas"),
        _ => format!("{hours} y {}", cardinal(&minute.to_string(), None)),
    })
}

/// A date (`02/12/2026`, `2026-12-02`): "dos de diciembre de dos mil veintiséis".
fn date(t: &str) -> Option<String> {
    let (d, m, y) = if let Some((y, rest)) = t.split_once('-') {
        let (m, d) = rest.split_once('-')?;
        (d, m, y)
    } else {
        let (d, rest) = t.split_once('/')?;
        let (m, y) = rest.split_once('/')?;
        (d, m, y)
    };
    date_words(d, m, y, &MONTHS, "primero", "de", &cardinal)
}

#[cfg(test)]
mod tests {
    use super::super::{Language, spoken};

    fn say(text: &str) -> String {
        let words: Vec<&str> = text.split_whitespace().collect();
        let said = spoken(&words, Language::Spanish);
        said.into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn the_cases_of_the_issue_are_said_as_words() {
        // The es column of the table of #1541.
        for (text, words) in [
            ("1.024", "mil veinticuatro"),
            ("1.000.000", "un millón"),
            ("3,5", "tres coma cinco"),
            ("0,25", "cero coma veinticinco"),
            ("-2,5", "menos dos coma cinco"),
            ("2024", "dos mil veinticuatro"),
            ("007", "cero cero siete"),
            ("12%", "doce por ciento"),
            ("$ 20", "veinte pesos"),
            ("US$ 20", "veinte dólares"),
            ("$ 3,50", "tres pesos con cincuenta centavos"),
            ("$ 3,5 millones", "tres coma cinco millones de pesos"),
            ("25°C", "veinticinco grados Celsius"),
            ("10 km/h", "diez kilómetros por hora"),
            ("1 h", "una hora"),
            ("2 h", "dos horas"),
            ("1 km", "un kilómetro"),
            ("3º", "tercero"),
            ("3ª", "tercera"),
            ("2026-12-02", "dos de diciembre de dos mil veintiséis"),
            ("02/12/2026", "dos de diciembre de dos mil veintiséis"),
            ("9:30", "nueve y treinta"),
            ("x²", "x al cuadrado"),
            ("a < b", "a menor que b"),
        ] {
            let said = say(text);
            assert_eq!(said, words, "{text}");
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{text}: {said}");
        }
    }

    #[test]
    fn numbers_amounts_and_units_are_said_as_words() {
        for (text, words) in [
            ("1", "uno"),
            ("21", "veintiuno"),
            ("21 km", "veintiún kilómetros"),
            ("21 h", "veintiuna horas"),
            ("$ 1", "un peso"),
            ("$20", "veinte pesos"),
            ("US$20", "veinte dólares"),
            ("US$ 1 millón", "un millón de dólares"),
            ("$ 2 mil", "dos mil pesos"),
            ("$ 0,50", "cincuenta centavos"),
            ("¿3,5 GB?", "¿tres coma cinco gigabytes?"),
            ("¿$ 20?", "¿veinte pesos?"),
            ("100", "cien"),
            ("101", "ciento uno"),
            ("31", "treinta y uno"),
            ("200 h", "doscientas horas"),
            ("21.000", "veintiún mil"),
            ("2.000.000", "dos millones"),
            ("1.000.000.000", "mil millones"),
            ("en ms", "en milisegundos"),
            ("el s", "el s"),
            ("10⁻³", "diez elevado a menos tres"),
            ("21ª", "vigésima primera"),
            ("1:05", "una y cinco"),
            ("en $ y US$", "en pesos y dólares"),
            ("el package.json", "el package punto json"),
            ("1,5 km", "uno coma cinco kilómetros"),
            ("$ 1,5 millones", "uno coma cinco millones de pesos"),
            ("1 km", "un kilómetro"),
            ("video.mp4", "video punto mp cuatro"),
            ("US$5", "cinco dólares"),
            ("$5/mes", "cinco pesos/mes"),
        ] {
            assert_eq!(say(text), words, "{text}");
        }
    }
}
