//! English number words. The output is the same as num2words 0.5.14 (`lang="en"`) gives for
//! `num2words(int(s))`, `num2words(int(s), to="ordinal")` and
//! `num2words(int(s), to="year")`. `None` where num2words raises (a value of 10^306 or more).
//!
//! The rules (written for this crate from num2words' documented output, not from its code):
//!
//! - Up to 20: one word. Up to 99: the tens word and the unit, with a hyphen ("forty-two").
//! - Larger: the leading part and its scale word (hundred, thousand, million ... centillion,
//!   10^303), then the rest: after " and " when the rest is below 100, else after ", "
//!   ("one thousand, two hundred and three").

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
                _ => year(input),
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
