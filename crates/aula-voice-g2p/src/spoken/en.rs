//! The English rules of the spoken step. The number words are those of
//! `crate::numbers`: four digits are a year ("twenty twenty four"), a number
//! has no "and" and no hyphen, and a decimal is "point" and its digits. A number with a leading
//! zero is said digit by digit.

use super::{Gender, Money, Rules, Unit};
use crate::numbers;

/// The rules of English.
pub(crate) struct English;

const M: Gender = Gender::Masculine;

const fn unit(symbol: &'static str, one: &'static str, more: &'static str, alone: bool) -> Unit {
    Unit { symbol, one, more, gender: M, alone }
}

/// The digit words.
const DIGITS: [&str; 10] =
    ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine"];

const MONTHS: [&str; 12] = [
    "January",
    "February",
    "March",
    "April",
    "May",
    "June",
    "July",
    "August",
    "September",
    "October",
    "November",
    "December",
];

impl Rules for English {
    const SYMBOLS: &'static [(&'static str, &'static str)] = &[
        ("!=", "not equal to"),
        ("!==", "not equal to"),
        ("#", "hash"),
        ("$", "dollar"),
        ("%", "percent"),
        ("&", "and"),
        ("&&", "and"),
        ("*", "times"),
        ("+", "plus"),
        ("++", "plus plus"),
        ("->", "arrow"),
        ("/", "slash"),
        ("<", "less than"),
        ("<=", "less than or equal to"),
        ("=", "equals"),
        ("==", "equals"),
        ("===", "equals"),
        ("=>", "arrow"),
        (">", "greater than"),
        (">=", "greater than or equal to"),
        ("@", "at"),
        ("C#", "C sharp"),
        ("F#", "F sharp"),
        ("\\", "backslash"),
        ("||", "or"),
        ("~", "tilde"),
        ("£", "pound"),
        ("¥", "yen"),
        ("§", "section"),
        ("©", "copyright"),
        ("¬", "not"),
        ("®", "registered"),
        ("°", "degrees"),
        ("°C", "degrees Celsius"),
        ("°F", "degrees Fahrenheit"),
        ("±", "plus or minus"),
        ("·", "dot"),
        ("¼", "a quarter"),
        ("½", "a half"),
        ("¾", "three quarters"),
        ("×", "times"),
        ("÷", "divided by"),
        ("Γ", "gamma"),
        ("Δ", "delta"),
        ("Θ", "theta"),
        ("Λ", "lambda"),
        ("Ξ", "xi"),
        ("Π", "pi"),
        ("Σ", "sigma"),
        ("Φ", "phi"),
        ("Ψ", "psi"),
        ("Ω", "omega"),
        ("α", "alpha"),
        ("β", "beta"),
        ("γ", "gamma"),
        ("δ", "delta"),
        ("ε", "epsilon"),
        ("ζ", "zeta"),
        ("η", "eta"),
        ("θ", "theta"),
        ("ι", "iota"),
        ("κ", "kappa"),
        ("λ", "lambda"),
        ("μ", "mu"),
        ("ν", "nu"),
        ("ξ", "xi"),
        ("π", "pi"),
        ("ρ", "rho"),
        ("σ", "sigma"),
        ("τ", "tau"),
        ("υ", "upsilon"),
        ("φ", "phi"),
        ("χ", "chi"),
        ("ψ", "psi"),
        ("ω", "omega"),
        ("′", "prime"),
        ("″", "double prime"),
        ("₀", "zero"),
        ("₁", "one"),
        ("₂", "two"),
        ("₃", "three"),
        ("₄", "four"),
        ("₅", "five"),
        ("₆", "six"),
        ("₇", "seven"),
        ("₈", "eight"),
        ("₉", "nine"),
        ("€", "euros"),
        ("ℕ", "N"),
        ("ℝ", "R"),
        ("™", "trademark"),
        ("ℤ", "Z"),
        ("⅓", "a third"),
        ("⅔", "two thirds"),
        ("←", "left arrow"),
        ("↑", "up arrow"),
        ("→", "right arrow"),
        ("↓", "down arrow"),
        ("↔", "left right arrow"),
        ("⇒", "implies"),
        ("⇔", "if and only if"),
        ("∀", "for all"),
        ("∂", "partial"),
        ("∃", "there exists"),
        ("∅", "empty set"),
        ("∇", "nabla"),
        ("∈", "in"),
        ("∉", "not in"),
        ("∏", "product"),
        ("∑", "sum"),
        ("−", "minus"),
        ("∓", "minus or plus"),
        ("√", "square root of"),
        ("∞", "infinity"),
        ("∧", "and"),
        ("∨", "or"),
        ("∩", "intersection"),
        ("∪", "union"),
        ("∫", "integral"),
        ("≈", "approximately"),
        ("≠", "not equal to"),
        ("≡", "identical to"),
        ("≤", "less than or equal to"),
        ("≥", "greater than or equal to"),
        ("⊂", "subset of"),
        ("⊆", "subset of or equal to"),
    ];

    const UNITS: &'static [Unit] = &[
        unit("°", "degree", "degrees", false),
        unit("Gbps", "gigabit per second", "gigabits per second", false),
        unit("Mbps", "megabit per second", "megabits per second", false),
        unit("V", "volt", "volts", false),
        unit("W", "watt", "watts", false),
        unit("a.m", "AM", "AM", false),
        unit("am", "AM", "AM", false),
        unit("fps", "frame per second", "frames per second", false),
        unit("ft", "foot", "feet", false),
        unit("hr", "hour", "hours", false),
        unit("hrs", "hour", "hours", false),
        unit("kW", "kilowatt", "kilowatts", false),
        unit("kWh", "kilowatt hour", "kilowatt hours", false),
        unit("lb", "pound", "pounds", false),
        unit("lbs", "pound", "pounds", false),
        unit("mph", "mile per hour", "miles per hour", false),
        unit("nm", "nanometre", "nanometres", false),
        unit("p.m", "PM", "PM", false),
        unit("pm", "PM", "PM", false),
        unit("sec", "second", "seconds", false),
        unit("secs", "second", "seconds", false),
        unit("µm", "micrometre", "micrometres", false),
        unit("μm", "micrometre", "micrometres", false),
        unit("μs", "microsecond", "microseconds", false),
        unit("%", "percent", "percent", false),
        unit("°C", "degree Celsius", "degrees Celsius", false),
        unit("°F", "degree Fahrenheit", "degrees Fahrenheit", false),
        unit("GB", "gigabyte", "gigabytes", true),
        unit("GHz", "gigahertz", "gigahertz", false),
        unit("Hz", "hertz", "hertz", false),
        unit("MHz", "megahertz", "megahertz", false),
        unit("kHz", "kilohertz", "kilohertz", false),
        unit("GiB", "gibibyte", "gibibytes", true),
        unit("KB", "kilobyte", "kilobytes", true),
        unit("KiB", "kibibyte", "kibibytes", true),
        unit("MB", "megabyte", "megabytes", true),
        unit("MiB", "mebibyte", "mebibytes", true),
        unit("TB", "terabyte", "terabytes", true),
        unit("cm", "centimetre", "centimetres", true),
        unit("dB", "decibel", "decibels", true),
        unit("g", "gram", "grams", false),
        unit("h", "hour", "hours", false),
        unit("kB", "kilobyte", "kilobytes", true),
        unit("kg", "kilogram", "kilograms", true),
        unit("km", "kilometre", "kilometres", true),
        unit("m", "metre", "metres", false),
        unit("mA", "milliamp", "milliamps", true),
        unit("mAh", "milliamp hour", "milliamp hours", true),
        unit("mg", "milligram", "milligrams", true),
        unit("min", "minute", "minutes", false),
        unit("ml", "millilitre", "millilitres", true),
        unit("mL", "millilitre", "millilitres", true),
        unit("mm", "millimetre", "millimetres", true),
        unit("ms", "millisecond", "milliseconds", true),
        unit("ns", "nanosecond", "nanoseconds", true),
        unit("px", "pixel", "pixels", true),
        unit("s", "second", "seconds", false),
        unit("µs", "microsecond", "microseconds", true),
    ];

    /// The currencies: pence for one and for more. `US$` comes before `$`.
    const MONEY: &'static [Money] = &[
        Money {
            sign: "US$",
            one: "US dollar",
            more: "US dollars",
            gender: M,
            cent_one: "cent",
            cent_more: "cents",
        },
        Money {
            sign: "$",
            one: "dollar",
            more: "dollars",
            gender: M,
            cent_one: "cent",
            cent_more: "cents",
        },
        Money {
            sign: "£",
            one: "pound",
            more: "pounds",
            gender: M,
            cent_one: "pence",
            cent_more: "pence",
        },
        Money {
            sign: "€",
            one: "euro",
            more: "euros",
            gender: M,
            cent_one: "cent",
            cent_more: "cents",
        },
    ];

    const SCALES: &'static [(&'static str, bool)] =
        &[("thousand", false), ("million", false), ("billion", false), ("trillion", false)];
    const CENTS_JOIN: &'static str = "and";
    const OF: &'static str = "";
    const DOT: &'static str = "dot";
    const POINT: &'static str = "point";
    const TIMES: Unit = unit("x", "time", "times", false);
    const SIGNS: &'static [(&'static str, &'static str)] =
        &[("~", "about"), ("<", "less than"), (">", "greater than"), ("+", "plus")];
    const SIZES: &'static [(&'static str, &'static str, &'static str)] = &[
        ("k", "thousand", "thousand"),
        ("K", "thousand", "thousand"),
        ("m", "million", "million"),
        ("M", "million", "million"),
        ("bn", "billion", "billion"),
        ("B", "billion", "billion"),
    ];
    const FRACTIONS: &'static [(&'static str, &'static str)] = &[
        ("1/2", "one half"),
        ("1/3", "one third"),
        ("1/4", "one quarter"),
        ("2/3", "two thirds"),
        ("3/4", "three quarters"),
    ];
    const HALF: [&'static str; 2] = ["a half", "a half"];
    const BY: &'static str = "by";
    const AND: &'static str = "and";
    const SLASH: &'static str = "slash";
    const ARTICLES: &'static [&'static str] = &["a", "an"];
    const SHORT: &'static [(&'static str, &'static str)] = &[
        ("e.g.", "for example"),
        ("i.e.", "that is"),
        ("etc.", "et cetera"),
        ("vs.", "versus"),
        ("Dr.", "Doctor"),
        ("Prof.", "Professor"),
    ];
    const NUMBERED: &'static [&'static str] = &["Chapter", "Part", "Volume"];
    const DASH: &'static str = "dash";
    const PLUS: &'static str = "plus";
    const TO: &'static str = "to";
    const PER: &'static str = "per";
    const NUMBER: &'static str = "number";
    const LABELS: &'static [(&'static str, &'static str)] = &[("No.", "number")];
    const DECIMAL: char = '.';

    /// A number as English writes it: a sign, digits with `,` between thousands, and `.` before
    /// its decimals (`-1,500.25`).
    fn number_len(t: &str) -> usize {
        let sign = super::sign_len(t);
        let body = &t[sign..];
        if !body.starts_with(|c: char| c.is_ascii_digit()) {
            return 0;
        }
        let digits = |t: &str| t.find(|c: char| !c.is_ascii_digit()).unwrap_or(t.len());
        let mut end = digits(body);
        // Groups of three digits, or a list (`1,2,3`).
        while end < 4 || body[..end].contains(',') {
            let Some(group) = body[end..].strip_prefix(',').filter(|g| digits(g) == 3) else {
                break;
            };
            end += 1 + digits(group);
        }
        if let Some(frac) = body[end..].strip_prefix('.') {
            let digits = frac.find(|c: char| !c.is_ascii_digit()).unwrap_or(frac.len());
            if digits > 0 {
                end += 1 + digits;
            }
        }
        sign + end
    }

    fn number(n: &str, _gender: Option<Gender>) -> String {
        let sign = super::sign_len(n);
        let minus = if sign > 0 { "minus " } else { "" };
        let body = &n[sign..];
        let said = match body.split_once('.') {
            Some((int, "0")) => format!("{} point oh", whole(int, sign == 0)),
            Some((int, frac)) => {
                format!("{} point {}", whole(int, false), super::digit_words(frac, &DIGITS))
            }
            None => whole(body, sign == 0),
        };
        format!("{minus}{said}")
    }

    fn cents(n: &str) -> Option<(&str, &str)> {
        let (int, cents) = n.split_once('.')?;
        (cents.len() == 2).then_some((int, cents))
    }

    /// The number of an amount: there is no year in an amount.
    fn amount(n: &str, gender: Gender) -> String {
        if n.contains('.') { Self::number(n, Some(gender)) } else { cardinal(&n.replace(',', "")) }
    }

    fn rule(core: &str) -> Option<String> {
        let rules = [function, time, date, ordinal, plural];
        rules.iter().find_map(|rule| rule(core))
    }

    fn more(words: &str) -> String {
        format!("{words} plus")
    }

    fn power_of_unit(words: &str, cube: bool) -> String {
        format!("{} {words}", if cube { "cubic" } else { "square" })
    }

    /// A time with no "am" or "pm" can be a length of time or a ratio, `30s` seconds or a decade, and `GB` alone Great
    /// Britain.
    fn guess(core: &str) -> Option<String> {
        if core == "GB" {
            return super::unit_alone::<Self>(core);
        }
        let digits = core.strip_suffix('s').unwrap_or(core).len();
        let clock = core.ends_with(|c: char| c.is_ascii_digit());
        time(core).filter(|_| clock).or_else(|| plural(core).filter(|_| digits < 4))
    }

    /// `²` is "squared", `³` "cubed", and others "to the power of" the number (`⁻³`, `ⁿ`).
    fn power(run: &str) -> Option<String> {
        let (minus, said) = super::superscript_parts(run)?;
        let said = if said == "n" { said } else { cardinal(&said) };
        Some(match (minus, said.as_str()) {
            (false, "two") => "squared".to_string(),
            (false, "three") => "cubed".to_string(),
            (true, _) => format!("to the power of minus {said}"),
            _ => format!("to the power of {said}"),
        })
    }
}

/// num2words' words with no "and", no comma and no hyphen: "twenty four" is two words.
fn clean(words: &str) -> String {
    words
        .split([' ', ',', '-'])
        .filter(|w| !w.is_empty() && *w != "and")
        .collect::<Vec<_>>()
        .join(" ")
}

/// The words of a whole number with no sign: a run with a leading zero is said digit by digit;
/// four digits (with no sign before them, `year`) are a year; others are a cardinal.
fn whole(int: &str, year: bool) -> String {
    if int.contains(',') {
        return cardinal(&int.replace(',', ""));
    }
    if int.len() > 1 && int.starts_with('0') {
        return super::digit_words(int, &DIGITS);
    }
    if year
        && int.len() == 4
        && let Some(words) = numbers::year(int)
    {
        return clean(&words);
    }
    cardinal(int)
}

/// The cardinal words of a run of digits, or each digit when num2words has no words for it.
fn cardinal(digits: &str) -> String {
    match numbers::cardinal(digits) {
        Some(words) => clean(&words),
        None => super::digit_words(digits, &DIGITS),
    }
}

/// A symbol alone, as words.
fn symbol(t: &str) -> Option<&'static str> {
    super::symbol::<English>(t)
}

/// The word `t` with the words of each symbol in it that is not ASCII (`2π`, `a→b`), and with a
/// letter in place of each letter of mathematics (`𝑥`): the G2P reads none of them.
pub(super) fn symbols(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    for c in t.chars() {
        let mut bytes = [0; 4];
        match symbol(c.encode_utf8(&mut bytes)).filter(|_| !c.is_ascii()) {
            Some(words) => {
                let after_word = out.ends_with(|c: char| !c.is_whitespace());
                out.push_str(if after_word { " " } else { "" });
                out.push_str(words);
                out.push(' ');
            }
            None => out.push(letter(c)),
        }
    }
    out.trim_end().to_string()
}

/// The letter of a letter of mathematics: 13 alphabets of `A` to `Z` and `a` to `z`.
fn letter(c: char) -> char {
    match c {
        '\u{1D400}'..='\u{1D6A3}' => {
            let at = ((c as u32 - 0x1D400) % 52) as u8;
            char::from(if at < 26 { b'A' + at } else { b'a' + at - 26 })
        }
        _ => c,
    }
}

/// A function of one letter (`f(x)`, `f'(x)`, `P(A)`, `O(n²)`): "f of x", "f prime of x".
fn function(t: &str) -> Option<String> {
    let mut chars = t.chars();
    let f = chars.next().filter(char::is_ascii_alphabetic)?;
    let rest = chars.as_str();
    let primes = rest.chars().take_while(|c| matches!(c, '\'' | '′')).count();
    let arg = rest.trim_start_matches(['\'', '′']).strip_prefix('(')?.strip_suffix(')')?;
    if arg.is_empty() || arg.contains(['(', ')']) || primes > 2 {
        return None;
    }
    let prime = ["", " prime", " double prime"][primes.min(2)];
    let arg = super::superscripts::<English>(arg)
        .split_whitespace()
        .map(super::say_part::<English>)
        .collect::<Vec<_>>()
        .join(" ");
    Some(format!("{f}{prime} of {arg}"))
}

/// A time (`9:30`, `9:00am`, `14:00`): "nine thirty", "nine AM", "fourteen hundred". `9:00` is
/// "nine o'clock", and `9:05` is "nine oh five".
fn time(t: &str) -> Option<String> {
    let lower = t.to_ascii_lowercase();
    let (clock, half) = match lower.strip_suffix("am").or_else(|| lower.strip_suffix("a.m.")) {
        Some(c) => (c, " AM"),
        None => match lower.strip_suffix("pm").or_else(|| lower.strip_suffix("p.m.")) {
            Some(c) => (c, " PM"),
            None => (lower.as_str(), ""),
        },
    };
    let (h, m) = clock.split_once(':')?;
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
    let minutes = match minute {
        0 if !half.is_empty() => String::new(),
        0 if hour <= 12 && !h.starts_with('0') => " o'clock".to_string(),
        0 => " hundred".to_string(),
        1..=9 => format!(" oh {}", DIGITS[minute as usize]),
        _ => format!(" {}", cardinal(&minute.to_string())),
    };
    Some(format!("{}{minutes}{half}", cardinal(&hour.to_string())))
}

/// A date in ISO form (`2026-12-02`): "two December twenty twenty-six".
fn date(t: &str) -> Option<String> {
    let parts: Vec<&str> = t.split('-').collect();
    let &[y, m, d] = parts.as_slice() else { return None };
    if y.len() != 4 || m.len() != 2 || d.len() != 2 {
        return None;
    }
    if !(y.chars().chain(m.chars()).chain(d.chars())).all(|c| c.is_ascii_digit()) {
        return None;
    }
    let (m, d): (usize, u32) = (m.parse().ok()?, d.parse().ok()?);
    let month = MONTHS.get(m.checked_sub(1)?)?;
    if !(1..=31).contains(&d) {
        return None;
    }
    Some(format!("{} {month} {}", cardinal(&d.to_string()), whole(y, true)))
}

/// An ordinal (`1st`, `3rd`, `21st`): "first", "third", "twenty first".
fn ordinal(t: &str) -> Option<String> {
    let n = t.find(|c: char| !(c.is_ascii_digit() || c == ','))?;
    let (digits, suffix) = t.split_at(n);
    if n == 0 || !matches!(suffix.to_ascii_lowercase().as_str(), "st" | "nd" | "rd" | "th") {
        return None;
    }
    numbers::ordinal(&digits.replace(',', "")).map(|w| clean(&w))
}

/// The plural of a number (`1990s`, `20s`): "nineteen nineties", "twenties".
fn plural(t: &str) -> Option<String> {
    let digits = t.strip_suffix('s')?;
    if digits.is_empty() || !digits.chars().all(|c| c.is_ascii_digit()) {
        return None;
    }
    let words = whole(digits, true);
    Some(match words.strip_suffix('y') {
        Some(stem) => format!("{stem}ies"),
        None if words.ends_with('x') => format!("{words}es"),
        None => format!("{words}s"),
    })
}

#[cfg(test)]
mod tests {
    use super::super::{Language, spoken};

    fn say(text: &str) -> String {
        let words: Vec<&str> = text.split_whitespace().collect();
        let said = spoken(&words, Language::English);
        said.into_iter().filter(|w| !w.is_empty()).collect::<Vec<_>>().join(" ")
    }

    #[test]
    fn the_cases_of_the_issue_are_said_as_words() {
        // The number words of a number are written apart.
        for (text, words) in [
            ("1,024", "one thousand twenty four"),
            ("1,000,000", "one million"),
            ("3.5", "three point five"),
            ("0.25", "zero point two five"),
            ("-2.5", "minus two point five"),
            ("2024", "twenty twenty four"),
            ("007", "zero zero seven"),
            ("12%", "twelve percent"),
            ("$20", "twenty dollars"),
            ("£20", "twenty pounds"),
            ("$3.50", "three dollars and fifty cents"),
            ("$1.5M", "one point five million dollars"),
            ("25°C", "twenty five degrees Celsius"),
            ("10 km/h", "ten kilometres per hour"),
            ("1 h", "one hour"),
            ("2 h", "two hours"),
            ("1 km", "one kilometre"),
            ("3rd", "third"),
            ("2026-12-02", "two December twenty twenty six"),
            ("9:30", "nine thirty"),
            ("x²", "x squared"),
            ("a ≤ b", "a less than or equal to b"),
        ] {
            let said = say(text);
            assert_eq!(said, words, "{text}");
            assert!(!said.contains(|c: char| c.is_ascii_digit()), "{text}: {said}");
        }
    }

    #[test]
    fn a_unit_after_a_number_is_said_as_words() {
        for (text, expected) in [
            ("50 ms", "fifty milliseconds"),
            ("1 s, then 2 s.", "one second, then two seconds."),
            ("(34 MB)", "(thirty four megabytes)"),
            ("8GB", "eight gigabytes"),
            ("0.8s", "zero point eight seconds"),
            ("1,500 px", "one thousand five hundred pixels"),
            ("1 °C", "one degree Celsius"),
            ("10 %", "ten percent"),
            ("24kHz", "twenty four kilohertz"),
            ("3GHz", "three gigahertz"),
            ("in ms", "in milliseconds"),
            ("the MB.", "the megabytes."),
            ("the 1990s", "the nineteen nineties"),
            ("a s", "a s"),
            ("min(a, b)", "min(a, b)"),
            ("the %", "the percent"),
        ] {
            assert_eq!(say(text), expected, "{text}");
        }
    }

    #[test]
    fn maths_times_and_amounts_are_said_as_words() {
        for (text, expected) in [
            ("x³", "x cubed"),
            ("10⁻³", "ten to the power of minus three"),
            ("2ⁿ", "two to the power of n"),
            ("f(x)", "f of x"),
            ("f'(x)", "f prime of x"),
            ("O(n²).", "O of n squared."),
            ("1/2", "one half"),
            ("3/4", "three quarters"),
            ("9:05", "nine oh five"),
            ("10:00", "ten o'clock"),
            ("14:00", "fourteen hundred"),
            ("9:00am", "nine AM"),
            ("3:15pm.", "three fifteen PM."),
            ("1920x1080", "nineteen twenty by ten eighty"),
            ("$1", "one dollar"),
            ("$20k", "twenty thousand dollars"),
            ("$250,000", "two hundred fifty thousand dollars"),
            ("$1.5 million", "one point five million dollars"),
            ("€40,000", "forty thousand euros"),
            ("$0.50", "fifty cents"),
            ("3,000.50", "three thousand point five zero"),
            ("2.0", "two point oh"),
            ("v1.2", "v one point two"),
            ("1.0.0", "one point zero point zero"),
            ("SHA-256", "SHA-two hundred fifty six"),
            ("1, 2, 3", "one, two, three"),
            ("21st", "twenty first"),
        ] {
            assert_eq!(say(text), expected, "{text}");
        }
    }

    #[test]
    fn names_and_symbols_are_said_as_words() {
        for (text, expected) in [
            ("package.json", "package dot json"),
            ("video.mp4", "video dot M P four"),
            ("$5/month", "five dollars per month"),
            ("~$5", "about five dollars"),
            ("$5!", "five dollars!"),
            ("US$5", "five US dollars"),
            ("US$ 5", "five US dollars"),
            ("US$1", "one US dollar"),
            (".mp4", "dot M P four"),
            ("²", "two"),
            ("Node.js.", "Node dot J S."),
            ("a/package.json", "a slash package dot json"),
            (".tar.gz", "dot tar dot G Z"),
            ("(.yml)", "(dot yml)"),
            ("(∑).", "(sum)."),
            ("χ²", "chi squared"),
            ("a -> b", "a arrow b"),
        ] {
            assert_eq!(say(text), expected, "{text}");
        }
        for text in ["a - b", "the U.S.", "..."] {
            assert_eq!(say(text), text);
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
            ("`foo`,", "'foo',"),
            ("24/7", "twenty four seven"),
            ("a<b", "a b"),
            ("x*y", "x y"),
            ("./src", "src"),
            ("foo→bar ✅,", "foo right arrow bar,"),
        ] {
            assert_eq!(say(text), words, "{text}");
        }
    }
}
