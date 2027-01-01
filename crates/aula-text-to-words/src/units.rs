//! The units of measurement, their words and their genders.

use crate::Language;
use crate::numbers::Gender::{self, Feminine, Masculine};

/// A unit in one language.
#[derive(Clone, Debug)]
pub(crate) struct Unit {
    pub(crate) one: String,
    pub(crate) many: String,
    pub(crate) gender: Gender,
}

/// A row: the symbol, the prefixes that people use with it, and its singular and plural in each language.
/// A name with no plural here adds an "s".
struct Row {
    symbol: &'static str,
    prefixes: &'static str,
    english: Name,
    /// Not in this language: `None`.
    portuguese: Option<Name>,
    spanish: Option<Name>,
}

type Name = (&'static str, &'static str, Gender);

const fn m(one: &'static str) -> Name {
    (one, "", Masculine)
}

const fn f(one: &'static str) -> Name {
    (one, "", Feminine)
}

const fn row(
    symbol: &'static str,
    prefixes: &'static str,
    english: Name,
    portuguese: Name,
    spanish: Name,
) -> Row {
    Row { symbol, prefixes, english, portuguese: Some(portuguese), spanish: Some(spanish) }
}

const fn english(symbol: &'static str, one: &'static str, many: &'static str) -> Row {
    Row { symbol, prefixes: "", english: (one, many, Masculine), portuguese: None, spanish: None }
}

const UNITS: &[Row] = &[
    row("m", "kcdmµn", m("metre"), m("metro"), m("metro")),
    row("g", "kµm", m("gram"), m("grama"), m("gramo")),
    row("s", "mµn", m("second"), m("segundo"), m("segundo")),
    row("L", "µmcdh", m("litre"), m("litro"), m("litro")),
    row("l", "µmcdh", m("litre"), m("litro"), m("litro")),
    row("A", "nµmk", m("amp"), m("ampere"), m("amperio")),
    row("V", "µmk", m("volt"), m("volt"), m("voltio")),
    row("W", "mkMGT", m("watt"), m("watt"), m("vatio")),
    row(
        "Wh",
        "kMGT",
        m("watt hour"),
        ("watt-hora", "watts-hora", Masculine),
        ("vatio hora", "vatios hora", Masculine),
    ),
    row("Hz", "kMGT", ("hertz", "hertz", Masculine), ("hertz", "hertz", Masculine), m("hercio")),
    row("Pa", "hkMG", m("pascal"), m("pascal"), ("pascal", "pascales", Masculine)),
    row("J", "mkMGT", m("joule"), m("joule"), m("julio")),
    row("N", "mkM", m("newton"), m("newton"), m("newton")),
    row("Ω", "kM", m("ohm"), m("ohm"), m("ohmio")),
    row("T", "mµ", m("tesla"), m("tesla"), m("tesla")),
    row("Sv", "mµ", m("sievert"), m("sievert"), m("sievert")),
    row("Bq", "kMG", m("becquerel"), m("becquerel"), m("becquerel")),
    row("K", "", m("kelvin"), m("kelvin"), m("kelvin")),
    row("mol", "mµ", m("mole"), m("mol"), ("mol", "moles", Masculine)),
    row(
        "eV",
        "kMGT",
        m("electronvolt"),
        ("elétron-volt", "elétrons-volt", Masculine),
        m("electronvoltio"),
    ),
    row("cal", "k", m("calorie"), f("caloria"), f("caloría")),
    row("bar", "m", m("bar"), m("bar"), ("bar", "bares", Masculine)),
    row("bit", "kMGT", m("bit"), m("bit"), m("bit")),
    row("B", "kKMGT", m("byte"), m("byte"), m("byte")),
    row(
        "bps",
        "kMGT",
        ("bit per second", "bits per second", Masculine),
        ("bit por segundo", "bits por segundo", Masculine),
        ("bit por segundo", "bits por segundo", Masculine),
    ),
    row("min", "", m("minute"), m("minuto"), m("minuto")),
    row("h", "", m("hour"), f("hora"), f("hora")),
    row("t", "", m("tonne"), f("tonelada"), f("tonelada")),
    row("ha", "", m("hectare"), m("hectare"), f("hectárea")),
    row("dB", "", m("decibel"), m("decibel"), m("decibelio")),
    row("°", "", m("degree"), ("grau", "graus", Masculine), m("grado")),
    row(
        "°C",
        "",
        ("degree Celsius", "degrees Celsius", Masculine),
        ("grau Celsius", "graus Celsius", Masculine),
        ("grado Celsius", "grados Celsius", Masculine),
    ),
    row(
        "°F",
        "",
        ("degree Fahrenheit", "degrees Fahrenheit", Masculine),
        ("grau Fahrenheit", "graus Fahrenheit", Masculine),
        ("grado Fahrenheit", "grados Fahrenheit", Masculine),
    ),
    row(
        "%",
        "",
        ("percent", "percent", Masculine),
        ("por cento", "por cento", Masculine),
        ("por ciento", "por ciento", Masculine),
    ),
    row(
        "‰",
        "",
        ("per thousand", "per thousand", Masculine),
        ("por mil", "por mil", Masculine),
        ("por mil", "por mil", Masculine),
    ),
    row(
        "ppm",
        "",
        ("part per million", "parts per million", Masculine),
        ("parte por milhão", "partes por milhão", Feminine),
        ("parte por millón", "partes por millón", Feminine),
    ),
    row(
        "rpm",
        "",
        ("revolution per minute", "revolutions per minute", Masculine),
        ("rotação por minuto", "rotações por minuto", Feminine),
        ("revolución por minuto", "revoluciones por minuto", Feminine),
    ),
    row(
        "mmHg",
        "",
        ("millimetre of mercury", "millimetres of mercury", Masculine),
        ("milímetro de mercúrio", "milímetros de mercúrio", Masculine),
        ("milímetro de mercurio", "milímetros de mercurio", Masculine),
    ),
    row("px", "", m("pixel"), m("pixel"), ("píxel", "píxeles", Masculine)),
    row(
        "fps",
        "",
        ("frame per second", "frames per second", Masculine),
        ("quadro por segundo", "quadros por segundo", Masculine),
        ("cuadro por segundo", "cuadros por segundo", Masculine),
    ),
    english("hp", "horsepower", "horsepower"),
    english("d", "day", "days"),
    english("hr", "hour", "hours"),
    english("hrs", "hour", "hours"),
    english("sec", "second", "seconds"),
    english("mins", "minute", "minutes"),
    english("mph", "mile per hour", "miles per hour"),
    english("ft", "foot", "feet"),
    english("mi", "mile", "miles"),
    english("yd", "yard", "yards"),
    english("lb", "pound", "pounds"),
    english("lbs", "pound", "pounds"),
    english("oz", "ounce", "ounces"),
    english("tsp", "teaspoon", "teaspoons"),
    english("tbsp", "tablespoon", "tablespoons"),
    english("KiB", "kibibyte", "kibibytes"),
    english("MiB", "mebibyte", "mebibytes"),
    english("GiB", "gibibyte", "gibibytes"),
];

const PREFIXES: [(char, [&str; 3]); 11] = [
    ('p', ["pico"; 3]),
    ('n', ["nano"; 3]),
    ('µ', ["micro"; 3]),
    ('m', ["milli", "mili", "mili"]),
    ('c', ["centi"; 3]),
    ('d', ["deci"; 3]),
    ('h', ["hecto"; 3]),
    ('k', ["kilo", "quilo", "kilo"]),
    ('M', ["mega"; 3]),
    ('G', ["giga"; 3]),
    ('T', ["tera"; 3]),
];

/// The names that are not the prefix and the unit side by side: an accent, a double "s" or a lost vowel.
const JOINED: [(&str, [&str; 3]); 14] = [
    ("km", ["kilometre", "quilômetro", "kilómetro"]),
    ("dm", ["decimetre", "decímetro", "decímetro"]),
    ("cm", ["centimetre", "centímetro", "centímetro"]),
    ("mm", ["millimetre", "milímetro", "milímetro"]),
    ("µm", ["micrometre", "micrômetro", "micrómetro"]),
    ("nm", ["nanometre", "nanômetro", "nanómetro"]),
    ("ms", ["millisecond", "milissegundo", "milisegundo"]),
    ("µs", ["microsecond", "microssegundo", "microsegundo"]),
    ("ns", ["nanosecond", "nanossegundo", "nanosegundo"]),
    ("mSv", ["millisievert", "milissievert", "milisievert"]),
    ("µSv", ["microsievert", "microssievert", "microsievert"]),
    ("kΩ", ["kilohm", "quiloohm", "kiloohmio"]),
    ("MΩ", ["megohm", "megaohm", "megaohmio"]),
    ("ml", ["millilitre", "mililitro", "mililitro"]),
];

/// A unit that is also a letter, or the short form of a scale: `5 A`, `16 K`. In Spanish, "ha" is also a verb: "2020 ha".
pub(crate) fn is_letter_or_word(symbol: &str, language: Language) -> bool {
    matches!(symbol, "A" | "B" | "K" | "T") || symbol == "ha" && language == Language::Spanish
}

/// The other thing that `symbol` is after a number: "25 bps" is a speed, or a part of an interest rate.
pub(crate) fn also(symbol: &str, language: Language) -> Option<Unit> {
    let (one, many) = match language {
        Language::English => ("basis point", "basis points"),
        Language::Portuguese => ("ponto-base", "pontos-base"),
        Language::Spanish => ("punto básico", "puntos básicos"),
    };
    (symbol == "bps").then(|| Unit { one: one.into(), many: many.into(), gender: Masculine })
}

/// A unit that has one meaning with no number before it.
pub(crate) const ALONE: [&str; 22] = [
    "kg", "km", "cm", "mm", "mg", "mL", "ml", "kWh", "kW", "kHz", "MHz", "GHz", "Hz", "dB", "kcal",
    "kJ", "kPa", "mmHg", "µm", "µg", "nm", "ms",
];

/// The unit with the symbol `symbol`: `km`, `°C`.
pub(crate) fn unit(symbol: &str, language: Language) -> Option<Unit> {
    // Two characters look the same, and people write each of them: the micro sign and the letter, the degree and "º".
    let symbol = symbol.replace('μ', "µ").replace("ºC", "°C");
    let at = language as usize;
    let of = |row: &Row| match language {
        Language::English => Some(row.english),
        Language::Portuguese => row.portuguese,
        Language::Spanish => row.spanish,
    };
    let named = |prefix: &str, (one, many, gender): Name| Unit {
        one: format!("{prefix}{one}"),
        many: if many.is_empty() { format!("{prefix}{one}s") } else { format!("{prefix}{many}") },
        gender,
    };
    if let Some(row) = UNITS.iter().find(|row| row.symbol == symbol) {
        return of(row).map(|name| named("", name));
    }
    let first = symbol.chars().next()?;
    let row = UNITS
        .iter()
        .find(|row| row.symbol == &symbol[first.len_utf8()..] && row.prefixes.contains(first))?;
    if let Some((_, names)) = JOINED.iter().find(|(joined, _)| *joined == symbol) {
        return Some(named("", (names[at], "", Masculine)));
    }
    let first = if first == 'K' { 'k' } else { first };
    let (_, prefix) = PREFIXES.iter().find(|(prefix, _)| *prefix == first)?;
    of(row).map(|name| named(prefix[at], name))
}

/// All the symbols of a language, with their prefixes.
#[cfg(test)]
pub(crate) fn symbols(language: Language) -> Vec<String> {
    let all = UNITS.iter().flat_map(|row| {
        let prefixed = row.prefixes.chars().map(|prefix| format!("{prefix}{}", row.symbol));
        [row.symbol.to_string()].into_iter().chain(prefixed)
    });
    all.filter(|symbol| unit(symbol, language).is_some()).collect()
}

/// The gender of the name of a unit: "watts".
pub(crate) fn gender_of(name: &str, language: Language) -> Option<Gender> {
    UNITS.iter().find_map(|row| {
        let unit = unit(row.symbol, language)?;
        (unit.one == name || unit.many == name).then_some(unit.gender)
    })
}

/// A length, whose square and cube are an area and a volume.
pub(crate) fn is_length(symbol: &str) -> bool {
    symbol.ends_with('m') && !matches!(symbol, "ppm" | "rpm")
        || matches!(symbol, "ft" | "mi" | "yd")
}
