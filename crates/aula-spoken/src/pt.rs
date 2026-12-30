//! The Brazilian Portuguese rules of the spoken step, with their own number words: `1.024` is
//! "mil e vinte e quatro", `3,5` is "três vírgula cinco", and a number takes the gender of the
//! noun after it ("uma hora", "duas horas", "um quilômetro").

use super::{Gender, Money, Rules, Unit};

/// Feminine nouns whose plural does not show it.
const FEMININE: &[&str] = &[
    "vezes", "partes", "fases", "frases", "classes", "bases", "redes", "chaves", "noites",
    "tardes", "leis", "luzes", "cores", "ordens", "vozes", "mãos", "mulheres", "séries",
];

/// The rules of Brazilian Portuguese.
pub(crate) struct Portuguese;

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
    ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove"];

const LOW: [&str; 20] = [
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

const TENS: [&str; 10] = [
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

const HUNDREDS: [&str; 10] = [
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

/// The scales above a thousand: one, and more.
const SCALE_NOUNS: [(&str, &str); 3] =
    [("milhão", "milhões"), ("bilhão", "bilhões"), ("trilhão", "trilhões")];

const MONTHS: [&str; 12] = [
    "janeiro",
    "fevereiro",
    "março",
    "abril",
    "maio",
    "junho",
    "julho",
    "agosto",
    "setembro",
    "outubro",
    "novembro",
    "dezembro",
];

impl Rules for Portuguese {
    const SYMBOLS: &'static [(&'static str, &'static str)] = &[
        ("%", "por cento"),
        ("&", "e"),
        ("+", "mais"),
        ("/", "barra"),
        ("=", "igual a"),
        ("×", "vezes"),
        ("÷", "dividido por"),
        ("−", "menos"),
        ("¼", "um quarto"),
        ("½", "meio"),
        ("¾", "três quartos"),
        ("⅓", "um terço"),
        ("⅔", "dois terços"),
        ("!=", "diferente de"),
        ("#", "cerquilha"),
        ("->", "seta"),
        ("<", "menor que"),
        (">", "maior que"),
        ("=>", "seta"),
        ("R$", "reais"),
        ("US$", "dólares"),
        ("≤", "menor ou igual a"),
        ("≥", "maior ou igual a"),
        ("∈", "pertence a"),
        ("∑", "soma"),
    ];

    const UNITS: &'static [Unit] = &[
        unit("°", "grau", "graus", M, false),
        unit("Gbps", "gigabit por segundo", "gigabits por segundo", M, false),
        unit("Mbps", "megabit por segundo", "megabits por segundo", M, false),
        unit("V", "volt", "volts", M, false),
        unit("W", "watt", "watts", M, false),
        unit("fps", "quadro por segundo", "quadros por segundo", M, false),
        unit("kW", "quilowatt", "quilowatts", M, false),
        unit("kWh", "quilowatt-hora", "quilowatts-hora", M, false),
        unit("nm", "nanômetro", "nanômetros", M, false),
        unit("µm", "micrômetro", "micrômetros", M, false),
        unit("μm", "micrômetro", "micrômetros", M, false),
        unit("μs", "microssegundo", "microssegundos", M, false),
        unit("ºC", "grau Celsius", "graus Celsius", M, false),
        unit("%", "por cento", "por cento", M, false),
        unit("°C", "grau Celsius", "graus Celsius", M, false),
        unit("°F", "grau Fahrenheit", "graus Fahrenheit", M, false),
        unit("GB", "gigabyte", "gigabytes", M, true),
        unit("GHz", "gigahertz", "gigahertz", M, true),
        unit("GiB", "gibibyte", "gibibytes", M, true),
        unit("Hz", "hertz", "hertz", M, true),
        unit("KB", "quilobyte", "quilobytes", M, true),
        unit("KiB", "kibibyte", "kibibytes", M, true),
        unit("MB", "megabyte", "megabytes", M, true),
        unit("MHz", "megahertz", "megahertz", M, true),
        unit("MiB", "mebibyte", "mebibytes", M, true),
        unit("TB", "terabyte", "terabytes", M, true),
        unit("cm", "centímetro", "centímetros", M, true),
        unit("dB", "decibel", "decibéis", M, true),
        unit("g", "grama", "gramas", M, false),
        unit("h", "hora", "horas", F, false),
        unit("kg", "quilograma", "quilogramas", M, true),
        unit("km", "quilômetro", "quilômetros", M, true),
        unit("kHz", "quilohertz", "quilohertz", M, true),
        unit("m", "metro", "metros", M, false),
        unit("mg", "miligrama", "miligramas", M, true),
        unit("min", "minuto", "minutos", M, false),
        unit("ml", "mililitro", "mililitros", M, true),
        unit("mL", "mililitro", "mililitros", M, true),
        unit("mm", "milímetro", "milímetros", M, true),
        unit("ms", "milissegundo", "milissegundos", M, true),
        unit("ns", "nanossegundo", "nanossegundos", M, true),
        unit("px", "pixel", "pixels", M, true),
        unit("s", "segundo", "segundos", M, false),
        unit("µs", "microssegundo", "microssegundos", M, true),
    ];

    const MONEY: &'static [Money] = &[
        Money {
            sign: "R$",
            one: "real",
            more: "reais",
            gender: M,
            cent_one: "centavo",
            cent_more: "centavos",
        },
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
            one: "dólar",
            more: "dólares",
            gender: M,
            cent_one: "centavo",
            cent_more: "centavos",
        },
        Money {
            sign: "£",
            one: "libra",
            more: "libras",
            gender: F,
            cent_one: "pêni",
            cent_more: "pence",
        },
        Money {
            sign: "€",
            one: "euro",
            more: "euros",
            gender: M,
            cent_one: "centavo",
            cent_more: "centavos",
        },
    ];

    const SCALES: &'static [(&'static str, bool)] = &[
        ("mil", false),
        ("milhão", true),
        ("milhões", true),
        ("bilhão", true),
        ("bilhões", true),
        ("trilhão", true),
        ("trilhões", true),
    ];
    const CENTS_JOIN: &'static str = "e";
    const OF: &'static str = "de";
    const DOT: &'static str = "ponto";
    const POINT: &'static str = "ponto";
    const TIMES: Unit = unit("x", "vez", "vezes", F, false);
    const SIGNS: &'static [(&'static str, &'static str)] =
        &[("~", "cerca de"), ("<", "menos de"), (">", "mais de"), ("+", "mais")];
    const SIZES: &'static [(&'static str, &'static str, &'static str)] = &[
        ("k", "mil", "mil"),
        ("mi", "milhão", "milhões"),
        ("M", "milhão", "milhões"),
        ("bi", "bilhão", "bilhões"),
    ];
    const FRACTIONS: &'static [(&'static str, &'static str)] = &[
        ("1/2", "um meio"),
        ("1/3", "um terço"),
        ("1/4", "um quarto"),
        ("2/3", "dois terços"),
        ("3/4", "três quartos"),
    ];
    const HALF: [&'static str; 2] = ["meio", "meia"];
    const BY: &'static str = "por";
    const AND: &'static str = "e";
    const SLASH: &'static str = "barra";
    const SHORT: &'static [(&'static str, &'static str)] = &[
        ("p. ex.", "por exemplo"),
        ("etc.", "et cetera"),
        ("vs.", "versus"),
        ("Dr.", "doutor"),
        ("Dra.", "doutora"),
        ("Sr.", "senhor"),
        ("Sra.", "senhora"),
        ("Prof.", "professor"),
        ("Profa.", "professora"),
        ("Av.", "avenida"),
        ("av.", "avenida"),
    ];
    const NUMBERED: &'static [&'static str] =
        &["capítulo", "Capítulo", "parte", "Parte", "volume", "Volume", "século", "Século"];
    const DASH: &'static str = "traço";
    const PLUS: &'static str = "mais";
    const TO: &'static str = "a";
    const PER: &'static str = "por";
    const NUMBER: &'static str = "número";
    const LABELS: &'static [(&'static str, &'static str)] = &[
        ("No.", "número"),
        ("nº", "número"),
        ("Nº", "número"),
        ("n.º", "número"),
        ("N.º", "número"),
        ("N°", "número"),
    ];
    const DECIMAL: char = ',';

    fn number_len(t: &str) -> usize {
        localized_number_len(t)
    }

    fn number(n: &str, gender: Option<Gender>) -> String {
        localized_number(n, gender, "menos", "vírgula", "ponto", &|d, g| {
            cardinal(d, g.unwrap_or(M))
        })
    }

    fn cents(n: &str) -> Option<(&str, &str)> {
        let (int, cents) = n.rsplit_once(',')?;
        (cents.len() == 2).then_some((int, cents))
    }

    fn ends_in_noun(n: &str) -> bool {
        ends_in_scale_noun(n)
    }

    fn more(words: &str) -> String {
        format!("mais de {words}")
    }

    fn power_of_unit(words: &str, cube: bool) -> String {
        let more = if words.ends_with('s') { "s" } else { "" };
        format!("{words} {}{more}", if cube { "cúbico" } else { "quadrado" })
    }

    fn counted(n: &str, word: &str, before: Option<&str>) -> Option<Gender> {
        counted_gender(n, word, before, FEMININE)
    }

    fn rule(core: &str) -> Option<String> {
        ordinal(core).or_else(|| time(core)).or_else(|| date(core))
    }

    /// `²` is "ao quadrado", `³` "ao cubo", and others "elevado a" the number (`⁻³` is "elevado a
    /// menos três").
    fn power(run: &str) -> Option<String> {
        let (minus, said) = super::superscript_parts(run)?;
        let said = if said == "n" { said } else { cardinal(&said, M) };
        Some(match (minus, said.as_str()) {
            (false, "dois") => "ao quadrado".to_string(),
            (false, "três") => "ao cubo".to_string(),
            (true, _) => format!("elevado a menos {said}"),
            _ => format!("elevado a {said}"),
        })
    }
}

/// The length of the localized number at the start of `t` (`1.024`, `3,5`, `-2`), as Portuguese
/// and Spanish write it: digits with `.` as the thousands mark and `,` as the decimal mark, each
/// followed by a digit. 0 when there is none.
pub(crate) fn localized_number_len(t: &str) -> usize {
    let sign = super::sign_len(t);
    let body = &t[sign..];
    if !body.starts_with(|c: char| c.is_ascii_digit()) {
        return 0;
    }
    let mut end = 0;
    let mut rest = body;
    loop {
        let digits = rest.chars().take_while(char::is_ascii_digit).count();
        if digits == 0 {
            break;
        }
        end += digits;
        rest = &body[end..];
        // One mark for the decimals: `1,2,3` is a list.
        let comma = body[..end].contains(',');
        let mark = rest.chars().next().filter(|c| !comma && matches!(c, '.' | ','));
        let after = mark.map_or("", |c| &rest[c.len_utf8()..]);
        if mark.is_none() || !after.starts_with(|c: char| c.is_ascii_digit()) {
            break;
        }
        end += 1;
        rest = &body[end..];
    }
    sign + end
}

/// True when the whole part `int` has `.` between groups of three digits (`1.024`, `1.000.000`).
fn is_grouped(int: &str) -> bool {
    let mut groups = int.split('.');
    let first = groups.next().unwrap_or("");
    (1..=3).contains(&first.len()) && groups.all(|g| g.len() == 3)
}

/// The words of a localized number `n` (`-1.024,5`): its sign word, the whole part in `gender`,
/// and the decimal word with the decimals. A whole part whose dots are not between groups of three
/// (`1.5`, `192.168.0.1`) is each part with `point` between them. `cardinal` is the cardinal of the
/// language.
pub(crate) fn localized_number(
    n: &str,
    gender: Option<Gender>,
    minus: &str,
    comma: &str,
    point: &str,
    cardinal: &dyn Fn(&str, Option<Gender>) -> String,
) -> String {
    let sign = super::sign_len(n);
    let body = &n[sign..];
    let (int, frac) = body.split_once(',').map_or((body, None), |(int, frac)| (int, Some(frac)));
    let int_words = if !int.contains('.') || is_grouped(int) {
        cardinal(&int.replace('.', ""), gender)
    } else {
        let parts: Vec<String> = int.split('.').map(|p| cardinal(p, gender)).collect();
        parts.join(&format!(" {point} "))
    };
    let mut out = if sign > 0 { format!("{minus} {int_words}") } else { int_words };
    if let Some(frac) = frac {
        // A decimal part of more than three digits is said digit by digit (`3,14159`).
        let zeros = if frac.len() > 3 {
            frac.len()
        } else {
            frac.len() - frac.trim_start_matches('0').len()
        };
        let mut said: Vec<String> = if frac.len() > 3 {
            frac.chars().map(|c| cardinal(&c.to_string(), None)).collect()
        } else {
            vec![cardinal("0", None); zeros]
        };
        if zeros < frac.len() {
            said.push(cardinal(&frac[zeros..], None));
        }
        out = format!("{out} {comma} {}", said.join(" "));
    }
    out
}

/// The gender of the plural noun `word` that the number `n` of Portuguese or Spanish counts, or None when the number
/// is a year, or `word` is not a noun. The nouns of `feminine` have no feminine ending. `before` is the word before the
/// number: after an article or a small word, "1" counts a noun in the singular.
pub(crate) fn counted_gender(
    n: &str,
    word: &str,
    before: Option<&str>,
    feminine: &[&str],
) -> Option<Gender> {
    const NOT_NOUNS: &[&str] = &[
        "mais", "más", "menos", "depois", "después", "antes", "entonces", "además", "apenas",
        "mas", "três", "tres", "seis", "dois", "dos", "es", "nos", "les", "os", "as", "los", "las",
        "das", "nas", "aos", "às", "eles", "elas", "ellos", "ellas", "esses", "essas", "esos",
        "esas", "estes", "estas", "estos", "unos", "unas", "uns", "umas", "muitos", "muitas",
        "muchos", "muchas", "outros", "outras", "otros", "otras", "sus", "seus", "suas",
    ];
    const TIMES: &[&str] =
        &["hora", "minuto", "segundo", "dia", "día", "semana", "mês", "mes", "ano", "año", "vez"];
    const BEFORE_ONE: &[&str] = &[
        "de", "em", "en", "com", "con", "por", "só", "solo", "tem", "tiene", "há", "hay", "ou",
        "cada",
    ];
    // "problemas", "programas", "sistemas".
    const MASCULINE: &[&str] =
        &["emas", "gramas", "ramas", "días", "dias", "mapas", "idiomas", "sintomas", "planetas"];
    const ENDINGS: &[&str] = &["as", "ções", "sões", "ciones", "siones", "dades", "agens"];
    let year = n.len() == 4 && (n.starts_with("19") || n.starts_with("20"));
    let noun = word.chars().count() > 2
        && word.chars().all(char::is_lowercase)
        && !NOT_NOUNS.contains(&word);
    if year || !noun {
        return None;
    }
    if n == "1" {
        let small = TIMES.contains(&word)
            || before.is_none_or(|b| BEFORE_ONE.contains(&b.to_lowercase().as_str()));
        let gender = match word {
            "dia" | "día" => M,
            "vez" => F,
            _ if ["a", "ção", "são", "ción", "sión", "dade", "dad"]
                .iter()
                .any(|e| word.ends_with(e)) =>
            {
                F
            }
            _ => M,
        };
        return small.then_some(gender);
    }
    if !word.ends_with('s') {
        return None;
    }
    let ends = |endings: &[&str]| endings.iter().any(|e| word.ends_with(e));
    Some(if feminine.contains(&word) || (ends(ENDINGS) && !ends(MASCULINE)) { F } else { M })
}

/// True when the localized number `n` ends in the noun of a scale (`1.000.000`, `2.000.000.000`):
/// a whole number of millions or more.
pub(crate) fn ends_in_scale_noun(n: &str) -> bool {
    let body = &n[super::sign_len(n)..];
    if body.contains(',') || (body.contains('.') && !is_grouped(body)) {
        return false;
    }
    let digits = body.replace('.', "");
    let value: u128 = match digits.parse() {
        Ok(v) => v,
        Err(_) => return false,
    };
    value >= 1_000_000 && value.is_multiple_of(1_000_000) && !digits.starts_with('0')
}

/// The words of a value below a hundred, in `gender`.
fn below_hundred(n: u32, gender: Gender) -> String {
    match n {
        1 if gender == F => "uma".to_string(),
        2 if gender == F => "duas".to_string(),
        0..=19 => LOW[n as usize].to_string(),
        _ => match n % 10 {
            0 => TENS[(n / 10) as usize].to_string(),
            u => format!("{} e {}", TENS[(n / 10) as usize], below_hundred(u, gender)),
        },
    }
}

/// The words of a value below a thousand, in `gender`.
fn below_thousand(n: u32, gender: Gender) -> String {
    if n == 100 {
        return "cem".to_string();
    }
    let (h, rest) = (n / 100, n % 100);
    if h == 0 {
        return below_hundred(rest, gender);
    }
    let hundreds = HUNDREDS[h as usize];
    let hundreds = match hundreds.strip_suffix("os") {
        Some(stem) if gender == F && h > 1 => format!("{stem}as"),
        _ => hundreds.to_string(),
    };
    if rest == 0 { hundreds } else { format!("{hundreds} e {}", below_hundred(rest, gender)) }
}

/// The cardinal words of a run of digits, in `gender`: "mil e vinte e quatro", "duas mil". A run
/// with a leading zero, or of more than fifteen digits, is said digit by digit.
pub(crate) fn cardinal(digits: &str, gender: Gender) -> String {
    if digits.len() > 15 || (digits.len() > 1 && digits.starts_with('0')) {
        return super::digit_words(digits, &DIGITS);
    }
    let Ok(mut value) = digits.parse::<u64>() else {
        return super::digit_words(digits, &DIGITS);
    };
    if value == 0 {
        return DIGITS[0].to_string();
    }
    // The groups of three digits, from the units up.
    let mut groups = Vec::new();
    while value > 0 {
        groups.push((value % 1000) as u32);
        value /= 1000;
    }
    let mut parts: Vec<(String, u32)> = Vec::new();
    for (k, &g) in groups.iter().enumerate().rev() {
        if g == 0 {
            continue;
        }
        let words = match k {
            0 => below_thousand(g, gender),
            1 if g == 1 => "mil".to_string(),
            1 => format!("{} mil", below_thousand(g, gender)),
            _ => {
                let (one, more) = SCALE_NOUNS[k - 2];
                if g == 1 {
                    format!("um {one}")
                } else {
                    format!("{} {more}", below_thousand(g, M))
                }
            }
        };
        parts.push((words, g));
    }
    // "e" before the last group when it is below a hundred or a whole hundred.
    let last = parts.len() - 1;
    let mut out = String::new();
    for (i, (words, g)) in parts.iter().enumerate() {
        if i > 0 {
            out.push_str(if i == last && (*g < 100 || g % 100 == 0) { " e " } else { " " });
        }
        out.push_str(words);
    }
    out
}

const ORDINAL_UNITS: [&str; 10] = [
    "", "primeiro", "segundo", "terceiro", "quarto", "quinto", "sexto", "sétimo", "oitavo", "nono",
];
const ORDINAL_TENS: [&str; 10] = [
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
];
const ORDINAL_HUNDREDS: [&str; 10] = [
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
];

/// An ordinal (`3º`, `3ª`, `21º`): "terceiro", "terceira", "vigésimo primeiro". Up to 999.
fn ordinal(t: &str) -> Option<String> {
    let t = &t.replace(".º", "º").replace(".ª", "ª");
    let (digits, gender) = match t.strip_suffix('º') {
        Some(d) => (d, M),
        None => (t.strip_suffix('ª')?, F),
    };
    let n: usize = digits.parse().ok().filter(|n| (1..1000).contains(n))?;
    let words: Vec<&str> =
        [ORDINAL_HUNDREDS[n / 100], ORDINAL_TENS[n / 10 % 10], ORDINAL_UNITS[n % 10]]
            .into_iter()
            .filter(|w| !w.is_empty())
            .collect();
    let words = words.join(" ");
    Some(if gender == F {
        words.replace("o ", "a ").trim_end_matches('o').to_string() + "a"
    } else {
        words
    })
}

/// A time (`9:30`, `10h30`, `14:00`): "nove e trinta", "catorze horas", "uma hora".
fn time(t: &str) -> Option<String> {
    let (h, m) = t.split_once([':', 'h'])?;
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
    let hours = cardinal(&hour.to_string(), F);
    Some(match minute {
        0 if hour == 1 => format!("{hours} hora"),
        0 => format!("{hours} horas"),
        _ => format!("{hours} e {}", cardinal(&minute.to_string(), M)),
    })
}

/// The day, the month and the year of a date: the day is "primeiro" for one.
pub(crate) fn date_words(
    d: &str,
    m: &str,
    y: &str,
    months: &[&str; 12],
    first: &str,
    of: &str,
    cardinal: &dyn Fn(&str, Option<Gender>) -> String,
) -> Option<String> {
    if d.len() > 2 || m.len() > 2 || y.len() != 4 {
        return None;
    }
    if !(d.chars().chain(m.chars()).chain(y.chars())).all(|c| c.is_ascii_digit()) {
        return None;
    }
    let (day, month): (u32, usize) = (d.parse().ok()?, m.parse().ok()?);
    let month = months.get(month.checked_sub(1)?)?;
    if !(1..=31).contains(&day) {
        return None;
    }
    let day = if day == 1 { first.to_string() } else { cardinal(&day.to_string(), None) };
    Some(format!("{day} {of} {month} {of} {}", cardinal(y, None)))
}

/// A date (`02/12/2026`, `2026-12-02`): "dois de dezembro de dois mil e vinte e seis".
fn date(t: &str) -> Option<String> {
    let (d, m, y) = if let Some((y, rest)) = t.split_once('-') {
        let (m, d) = rest.split_once('-')?;
        (d, m, y)
    } else {
        let (d, rest) = t.split_once('/')?;
        let (m, y) = rest.split_once('/')?;
        (d, m, y)
    };
    date_words(d, m, y, &MONTHS, "primeiro", "de", &|d, g| cardinal(d, g.unwrap_or(M)))
}

#[cfg(test)]
mod tests {
    use super::super::{Language, spoken};

    fn say(text: &str) -> String {
        let words: Vec<&str> = text.split_whitespace().collect();
        let said = spoken(&words, Language::Portuguese);
        said.into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn the_cases_of_the_issue_are_said_as_words() {
        // The pt-BR column of the table of #1541.
        for (text, words) in [
            ("1.024", "mil e vinte e quatro"),
            ("1.000.000", "um milhão"),
            ("3,5", "três vírgula cinco"),
            ("0,25", "zero vírgula vinte e cinco"),
            ("-2,5", "menos dois vírgula cinco"),
            ("2024", "dois mil e vinte e quatro"),
            ("007", "zero zero sete"),
            ("12%", "doze por cento"),
            ("R$ 20", "vinte reais"),
            ("US$ 20", "vinte dólares"),
            ("R$ 3,50", "três reais e cinquenta centavos"),
            ("R$ 3,5 milhões", "três vírgula cinco milhões de reais"),
            ("25°C", "vinte e cinco graus Celsius"),
            ("10 km/h", "dez quilômetros por hora"),
            ("1 h", "uma hora"),
            ("2 h", "duas horas"),
            ("1 km", "um quilômetro"),
            ("3º", "terceiro"),
            ("3ª", "terceira"),
            ("2026-12-02", "dois de dezembro de dois mil e vinte e seis"),
            ("02/12/2026", "dois de dezembro de dois mil e vinte e seis"),
            ("9:30", "nove e trinta"),
            ("x²", "x ao quadrado"),
            ("a < b", "a menor que b"),
        ] {
            let said = say(text);
            assert_eq!(said, words, "{text}");
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{text}: {said}");
        }
    }

    #[test]
    fn a_sign_gives_its_words_to_the_number() {
        let words = ["custa", "R$", "3,5", "milhões."];
        assert_eq!(
            super::super::spoken(&words, Language::Portuguese),
            ["custa", "", "três vírgula cinco milhões de reais.", ""]
        );
        assert_eq!(
            super::super::spoken(&["em", "1", "h"], Language::Portuguese),
            ["em", "uma", "hora"]
        );
    }

    #[test]
    fn numbers_amounts_and_units_are_said_as_words() {
        for (text, words) in [
            ("R$ 1", "um real"),
            ("R$20", "vinte reais"),
            ("R$ 1 milhão", "um milhão de reais"),
            ("R$ 1.000.000", "um milhão de reais"),
            ("R$ 2 mil", "dois mil reais"),
            ("R$ 0,50", "cinquenta centavos"),
            ("R$ 1,01", "um real e um centavo"),
            ("1.200", "mil e duzentos"),
            ("1.250", "mil duzentos e cinquenta"),
            ("200 h", "duzentas horas"),
            ("21 h", "vinte e uma horas"),
            ("2.000 h", "duas mil horas"),
            ("100", "cem"),
            ("101", "cento e um"),
            ("1.020.000", "um milhão e vinte mil"),
            ("50 ms", "cinquenta milissegundos"),
            ("50ms", "cinquenta milissegundos"),
            ("0,8s", "zero vírgula oito segundos"),
            ("em ms", "em milissegundos"),
            ("o s", "o s"),
            ("10⁻³", "dez elevado a menos três"),
            ("1º", "primeiro"),
            ("21ª", "vigésima primeira"),
            ("01/12/2026", "primeiro de dezembro de dois mil e vinte e seis"),
            ("14:00", "catorze horas"),
            ("1:05", "uma e cinco"),
            ("v1.2", "v um ponto dois"),
            ("package.json", "package ponto json"),
            ("video.mp4", "video ponto M P quatro"),
            ("R$5/mês", "cinco reais por mês"),
            ("US$5", "cinco dólares"),
            ("3,14159", "três vírgula um quatro um cinco nove"),
            (".ts", "ponto T S"),
            ("a => b", "a seta b"),
        ] {
            assert_eq!(say(text), words, "{text}");
        }
    }

    #[test]
    fn a_word_that_no_rule_reads_is_said_with_its_letters_only() {
        for (text, words) in [
            ("__init__,", "init,"),
            ("(_x_)", "(x)"),
            ("__", ""),
            ("foo=bar", "foo bar"),
            ("#foo", "foo"),
            ("d´água", "d'água"),
            ("24/7", "vinte e quatro sete"),
        ] {
            assert_eq!(say(text), words, "{text}");
        }
    }
}
