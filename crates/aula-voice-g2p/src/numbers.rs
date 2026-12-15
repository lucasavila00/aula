//! English number words. The output is the same as num2words 0.5.14 (`lang="en"`) gives, as
//! misaki calls it: `num2words(int(s))`, `num2words(int(s), to="ordinal")`,
//! `num2words(int(s), to="year")` and `num2words(float(s))`. `None` where num2words raises (a
//! value of 10^306 or more, or a float that Python cannot convert).
//!
//! The rules (written for this crate from num2words' documented output, not from its code):
//!
//! - Up to 20: one word. Up to 99: the tens word and the unit, with a hyphen ("forty-two").
//! - Larger: the leading part and its scale word (hundred, thousand, million ... centillion,
//!   10^303), then the rest: after " and " when the rest is below 100, else after ", "
//!   ("one thousand, two hundred and three").
//! - A float that is a whole number is read in Python float arithmetic: its parts come from
//!   `divmod` by the float nearest to each scale, so a huge float can read differently from
//!   the exact integer.
//! - Another float: the whole part, "point", and one word per digit. The number of digits is the
//!   number of decimals of Python's `repr` of the float.

use std::cmp::Ordering;

const LOW: [&str; 21] = [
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
    "twenty",
];
const TENS: [&str; 10] =
    ["", "", "twenty", "thirty", "forty", "fifty", "sixty", "seventy", "eighty", "ninety"];
/// The largest scale is 10^(3 * 101); values from 10^306 have no words.
const MAX_GROUP: usize = 101;

/// The scale word of 10^(3 * group), for `group` 1 (thousand) to 101 (centillion).
fn scale(group: usize) -> String {
    if group == 1 {
        return "thousand".to_string();
    }
    const SMALL: [&str; 10] = ["", "m", "b", "tr", "quadr", "quint", "sext", "sept", "oct", "non"];
    const UNITS: [&str; 10] =
        ["", "un", "duo", "tre", "quattuor", "quin", "sex", "sept", "octo", "novem"];
    const TENS_LATIN: [&str; 10] = [
        "",
        "dec",
        "vigint",
        "trigint",
        "quadragint",
        "quinquagint",
        "sexagint",
        "septuagint",
        "octogint",
        "nonagint",
    ];
    let i = group - 1;
    let stem = if i < 10 {
        SMALL[i].to_string()
    } else if i < 100 {
        format!("{}{}", UNITS[i % 10], TENS_LATIN[i / 10])
    } else {
        "cent".to_string()
    };
    stem + "illion"
}

/// Words of a value below 1000.
fn below_thousand(v: u32) -> String {
    if v <= 20 {
        LOW[v as usize].to_string()
    } else if v < 100 {
        let unit = v % 10;
        if unit == 0 {
            TENS[(v / 10) as usize].to_string()
        } else {
            format!("{}-{}", TENS[(v / 10) as usize], LOW[unit as usize])
        }
    } else {
        let head = format!("{} hundred", LOW[(v / 100) as usize]);
        match v % 100 {
            0 => head,
            rest => format!("{head} and {}", below_thousand(rest)),
        }
    }
}

/// The digits of `text` without leading zeros ("0" for zero); `None` unless only ASCII digits.
fn normal_digits(text: &str) -> Option<&str> {
    if text.is_empty() || !text.bytes().all(|b| b.is_ascii_digit()) {
        return None;
    }
    let trimmed = text.trim_start_matches('0');
    Some(if trimmed.is_empty() { "0" } else { trimmed })
}

/// Groups of three digits, the lowest first.
fn groups(digits: &str) -> Vec<u32> {
    let bytes = digits.as_bytes();
    let mut out = Vec::with_capacity(bytes.len() / 3 + 1);
    let mut end = bytes.len();
    while end > 0 {
        let start = end.saturating_sub(3);
        out.push(bytes[start..end].iter().fold(0u32, |n, b| n * 10 + u32::from(b - b'0')));
        end = start;
    }
    out
}

/// Words of an exact integer, from its groups (the lowest first, no zero groups on top).
fn group_words(groups: &[u32]) -> String {
    let top = groups.len() - 1;
    if top == 0 {
        return below_thousand(groups[0]);
    }
    let head = format!("{} {}", below_thousand(groups[top]), scale(top));
    let mut rest = groups[..top].to_vec();
    while rest.len() > 1 && rest[rest.len() - 1] == 0 {
        rest.pop();
    }
    if rest.len() == 1 && rest[0] == 0 {
        head
    } else if rest.len() == 1 && rest[0] < 100 {
        format!("{head} and {}", below_thousand(rest[0]))
    } else {
        format!("{head}, {}", group_words(&rest))
    }
}

/// `num2words(int(digits))`.
pub fn cardinal(digits: &str) -> Option<String> {
    let groups = groups(normal_digits(digits)?);
    if groups.len() > MAX_GROUP + 1 {
        return None;
    }
    Some(group_words(&groups))
}

/// An ordinal from a cardinal: the last word, after its last hyphen, becomes ordinal.
fn ordinal_of(words: &str) -> String {
    let (head, last) = match words.rfind([' ', '-']) {
        Some(at) => words.split_at(at + 1),
        None => ("", words),
    };
    let last = match last {
        "one" => "first".to_string(),
        "two" => "second".to_string(),
        "three" => "third".to_string(),
        "five" => "fifth".to_string(),
        "eight" => "eighth".to_string(),
        "nine" => "ninth".to_string(),
        "twelve" => "twelfth".to_string(),
        word => match word.strip_suffix('y') {
            Some(stem) => format!("{stem}ieth"),
            None => format!("{word}th"),
        },
    };
    format!("{head}{last}")
}

/// `num2words(int(digits), to="ordinal")`.
pub fn ordinal(digits: &str) -> Option<String> {
    cardinal(digits).map(|words| ordinal_of(&words))
}

/// `num2words(int(digits), to="year")`.
pub fn year(digits: &str) -> Option<String> {
    let digits = normal_digits(digits)?;
    if digits.len() > 4 {
        return cardinal(digits);
    }
    let value: u32 = digits.parse().ok()?;
    let (high, low) = (value / 100, value % 100);
    if high == 0 || (high % 10 == 0 && low < 10) || high >= 100 {
        return cardinal(digits);
    }
    let low = match low {
        0 => "hundred".to_string(),
        1..=9 => format!("oh-{}", below_thousand(low)),
        _ => below_thousand(low),
    };
    Some(format!("{} {low}", below_thousand(high)))
}

/// The exact decimal digits of a finite, whole, non-negative float.
fn float_digits(f: f64) -> String {
    let bits = f.to_bits();
    let exponent = ((bits >> 52) & 0x7ff) as i32;
    let fraction = bits & ((1u64 << 52) - 1);
    if exponent == 0 && fraction == 0 {
        return "0".to_string();
    }
    let (mantissa, shift) =
        if exponent == 0 { (fraction, -1074) } else { (fraction | (1u64 << 52), exponent - 1075) };
    if shift <= 0 {
        return (mantissa >> (-shift).min(63)).to_string();
    }
    // Base 10^9 limbs, the lowest first, doubled `shift` times.
    const BASE: u64 = 1_000_000_000;
    let mut limbs = vec![mantissa % BASE, (mantissa / BASE) % BASE, mantissa / BASE / BASE];
    let mut left = shift;
    while left > 0 {
        let step = left.min(30);
        let mut carry = 0u64;
        for limb in &mut limbs {
            let v = (*limb << step) + carry;
            *limb = v % BASE;
            carry = v / BASE;
        }
        while carry > 0 {
            limbs.push(carry % BASE);
            carry /= BASE;
        }
        left -= step;
    }
    while limbs.len() > 1 && limbs[limbs.len() - 1] == 0 {
        limbs.pop();
    }
    let mut out = limbs[limbs.len() - 1].to_string();
    for limb in limbs.iter().rev().skip(1) {
        out.push_str(&format!("{limb:09}"));
    }
    out
}

/// The float nearest to 10^n (`None` past the largest float).
fn pow10(n: usize) -> Option<f64> {
    let f: f64 = format!("1e{n}").parse().ok()?;
    f.is_finite().then_some(f)
}

/// A number as num2words carries it: a float, or the exact integer 10^n (a Python int).
#[derive(Clone, Copy)]
enum Num {
    Float(f64),
    Pow10(usize),
}

impl Num {
    fn float(self) -> f64 {
        match self {
            Num::Float(f) => f,
            Num::Pow10(n) => pow10(n).unwrap_or(f64::INFINITY),
        }
    }

    /// The exact order of two numbers, as Python compares an int and a float.
    fn cmp(self, other: Num) -> Ordering {
        match (self, other) {
            (Num::Float(a), Num::Float(b)) => a.partial_cmp(&b).unwrap_or(Ordering::Equal),
            (Num::Pow10(a), Num::Pow10(b)) => a.cmp(&b),
            (Num::Float(f), Num::Pow10(n)) => cmp_pow10(f, n),
            (Num::Pow10(n), Num::Float(f)) => cmp_pow10(f, n).reverse(),
        }
    }
}

/// The exact order of a whole float and 10^n.
fn cmp_pow10(f: f64, n: usize) -> Ordering {
    let digits = float_digits(f);
    if digits.len() != n + 1 {
        return digits.len().cmp(&(n + 1));
    }
    let power = format!("1{}", "0".repeat(n));
    digits.cmp(&power)
}

/// The scales of num2words, the largest first: 10^303 ... 10^6, 1000, 100, 90 ... 30, 20 ... 0.
fn cards() -> Vec<(Num, String)> {
    let mut out = Vec::new();
    for group in (1..=MAX_GROUP).rev() {
        let n = 3 * group;
        let value = if n <= 22 { Num::Float(pow10(n).unwrap_or(0.0)) } else { Num::Pow10(n) };
        out.push((value, scale(group)));
    }
    out.push((Num::Float(100.0), "hundred".to_string()));
    for tens in (3..10).rev() {
        out.push((Num::Float(f64::from(tens * 10)), TENS[tens as usize].to_string()));
    }
    for low in (0..=20).rev() {
        out.push((Num::Float(f64::from(low)), LOW[low as usize].to_string()));
    }
    out
}

/// Python's `divmod` of two positive floats.
fn py_divmod(x: f64, y: f64) -> (f64, f64) {
    let rest = x % y;
    let div = (x - rest) / y;
    let div = if div != 0.0 {
        let floor = div.floor();
        if div - floor > 0.5 { floor + 1.0 } else { floor }
    } else {
        0.0
    };
    (div, rest)
}

/// Two parts joined, with their value.
fn merge(left: (String, Num, bool), right: (String, Num, bool)) -> (String, Num, bool) {
    let (ltext, lnum, lone) = left;
    let (rtext, rnum, _) = right;
    let hundred = Num::Float(100.0);
    let sum = || Num::Float(lnum.float() + rnum.float());
    if lnum.cmp(Num::Float(1.0)) == Ordering::Equal && rnum.cmp(hundred) == Ordering::Less {
        return (rtext, rnum, false);
    }
    if hundred.cmp(lnum) == Ordering::Greater && lnum.cmp(rnum) == Ordering::Greater {
        (format!("{ltext}-{rtext}"), sum(), false)
    } else if lnum.cmp(hundred) != Ordering::Less && hundred.cmp(rnum) == Ordering::Greater {
        (format!("{ltext} and {rtext}"), sum(), false)
    } else if rnum.cmp(lnum) == Ordering::Greater {
        // A Python int times a Python int stays exact: 1 * 10^n.
        let product = if lone { rnum } else { Num::Float(lnum.float() * rnum.float()) };
        (format!("{ltext} {rtext}"), product, false)
    } else {
        (format!("{ltext}, {rtext}"), sum(), false)
    }
}

/// num2words' reading of a whole float, in float arithmetic. The flag is "the Python int 1".
fn float_words(value: f64, cards: &[(Num, String)]) -> (String, Num, bool) {
    let Some((elem, word)) =
        cards.iter().find(|(elem, _)| elem.cmp(Num::Float(value)) != Ordering::Greater)
    else {
        return (LOW[0].to_string(), Num::Float(value), false);
    };
    let card = (word.clone(), *elem, false);
    if value == 0.0 {
        return merge((LOW[1].to_string(), Num::Float(1.0), true), card);
    }
    let (div, rest) = py_divmod(value, elem.float());
    let left = if div == 1.0 {
        (LOW[1].to_string(), Num::Float(1.0), true)
    } else {
        float_words(div, cards)
    };
    let head = merge(left, card);
    if rest != 0.0 { merge(head, float_words(rest, cards)) } else { head }
}

/// The shortest decimal digits of a positive float and the place of its point: `0.0125` is
/// ("125", -2): the value is 0.125 * 10^(-2+1)... that is, digits d1 d2 ... with d1 at 10^exp.
fn shortest(f: f64) -> (String, i32) {
    let text = format!("{f:e}");
    let (mantissa, exp) = text.split_once('e').unwrap_or((&text, "0"));
    (mantissa.replace('.', ""), exp.parse().unwrap_or(0))
}

/// `num2words(float(text))` for a text of ASCII digits with at most one `.`.
pub fn float(text: &str) -> Option<String> {
    let dots = text.bytes().filter(|&b| b == b'.').count();
    let digits = text.bytes().filter(u8::is_ascii_digit).count();
    if dots > 1 || digits == 0 || digits + dots != text.len() {
        return None;
    }
    let value: f64 = text.parse().ok()?;
    if !value.is_finite() {
        return None;
    }
    if value.fract() == 0.0 {
        if cmp_pow10(value, 3 * MAX_GROUP + 3) != Ordering::Less {
            return None;
        }
        return Some(float_words(value, &cards()).0);
    }
    // Not whole, so below 2^52: the whole part is exact.
    let whole = value.trunc();
    let (shortest_digits, exp) = shortest(value);
    let precision = (shortest_digits.len() as i32 - 1 - exp).max(0) as usize;
    let mut post = (value - whole).abs() * pow10(precision)?;
    let rounded = post.round_ties_even();
    post = if (rounded - post).abs() < 0.01 { rounded } else { post.floor() };
    let post = float_digits(post);
    let post = format!("{}{post}", "0".repeat(precision.saturating_sub(post.len())));
    let mut out = vec![group_words(&groups(&float_digits(whole)))];
    if precision > 0 {
        out.push("point".to_string());
    }
    for b in post.bytes().take(precision) {
        out.push(LOW[usize::from(b - b'0')].to_string());
    }
    Some(out.join(" "))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cardinals() {
        let cases = [
            ("0", "zero"),
            ("007", "seven"),
            ("21", "twenty-one"),
            ("100", "one hundred"),
            ("101", "one hundred and one"),
            ("1100", "one thousand, one hundred"),
            ("1050", "one thousand and fifty"),
            ("1000000", "one million"),
            ("2000100", "two million, one hundred"),
            ("999999", "nine hundred and ninety-nine thousand, nine hundred and ninety-nine"),
            ("1000000000000000000000000000000000", "one decillion"),
        ];
        for (input, words) in cases {
            assert_eq!(cardinal(input).as_deref(), Some(words), "{input}");
        }
        assert!(cardinal(&format!("1{}", "0".repeat(306))).is_none());
        assert_eq!(cardinal(&format!("1{}", "0".repeat(303))).as_deref(), Some("one centillion"));
        assert!(cardinal("").is_none());
        assert!(cardinal("1a").is_none());
    }

    #[test]
    fn ordinals() {
        let cases = [
            ("0", "zeroth"),
            ("1", "first"),
            ("2", "second"),
            ("3", "third"),
            ("5", "fifth"),
            ("12", "twelfth"),
            ("20", "twentieth"),
            ("21", "twenty-first"),
            ("100", "one hundredth"),
            ("1100", "one thousand, one hundredth"),
            ("108", "one hundred and eighth"),
        ];
        for (input, words) in cases {
            assert_eq!(ordinal(input).as_deref(), Some(words), "{input}");
        }
    }

    #[test]
    fn years() {
        let cases = [
            ("1905", "nineteen oh-five"),
            ("1900", "nineteen hundred"),
            ("2000", "two thousand"),
            ("2005", "two thousand and five"),
            ("2024", "twenty twenty-four"),
            ("0042", "forty-two"),
            ("1066", "ten sixty-six"),
            ("12345", "twelve thousand, three hundred and forty-five"),
        ];
        for (input, words) in cases {
            assert_eq!(year(input).as_deref(), Some(words), "{input}");
        }
    }

    #[test]
    fn floats() {
        let cases = [
            ("0.5", "zero point five"),
            ("3.14", "three point one four"),
            ("10.0", "ten"),
            ("5.", "five"),
            ("0.05", "zero point zero five"),
            ("1.005", "one point zero zero five"),
            ("2.675", "two point six seven five"),
            ("1.10", "one point one"),
            ("0.00001", "zero point zero zero zero zero one"),
            // The float is 12345678901234567168.
            (
                "12345678901234567890.0",
                "twelve quintillion, three hundred and forty-five quadrillion, six hundred and seventy-eight trillion, \
                 nine hundred and one billion, two hundred and thirty-four million, five hundred and sixty-seven \
                 thousand, one hundred and sixty-eight",
            ),
            // In float arithmetic: divmod by the float nearest to 10^27 leaves a remainder.
            (
                "123000000000000000000000000000.0",
                "one hundred and twenty-three octillion, one trillion, three hundred and seventy-four billion, three \
                 hundred and eighty-nine million, five hundred and thirty-four thousand, seven hundred and twenty",
            ),
            ("1000000000000000000000000000000.0", "one nonillion"),
        ];
        for (input, words) in cases {
            assert_eq!(float(input).as_deref(), Some(words), "{input}");
        }
        assert!(float(&format!("{}.0", "9".repeat(309))).is_none());
        assert!(float("1.2.3").is_none());
    }

    /// The long parity run: `AULA_G2P_NUMBERS=cases.jsonl cargo test -p aula-voice-g2p -- --ignored`,
    /// with the cases of num2words 0.5.14 (one JSON object per line: `fn`, `input`, `output`).
    #[test]
    #[ignore]
    fn parity_with_num2words() {
        let Ok(path) = std::env::var("AULA_G2P_NUMBERS") else { return };
        let text = std::fs::read_to_string(path).expect("cases");
        let mut differences = std::collections::BTreeMap::<String, usize>::new();
        let mut total = 0;
        for line in text.lines() {
            let case: serde_json::Value = serde_json::from_str(line).expect("json");
            let (name, input) =
                (case["fn"].as_str().expect("fn"), case["input"].as_str().expect("input"));
            let expected = case["output"].as_str();
            let got = match name {
                "cardinal" => cardinal(input),
                "ordinal" => ordinal(input),
                "year" => year(input),
                _ => float(input),
            };
            total += 1;
            if got.as_deref() != expected {
                let count = differences.entry(name.to_string()).or_default();
                if *count < 5 {
                    eprintln!("{name}({input:.80}): {got:?} != {expected:?}");
                }
                *count += 1;
            }
        }
        eprintln!("{total} cases, differences: {differences:?}");
        assert!(differences.is_empty());
    }
}
