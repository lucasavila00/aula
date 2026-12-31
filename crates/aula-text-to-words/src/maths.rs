//! The terms and the signs of mathematics, and chemical formulas.

use crate::Language::{English, Spanish};
use crate::facts::{Facts, SIGNS, find, has};
use crate::forms::{Found, is_word, letters, quantity_unit};
use crate::marks::{ends, plain};
use crate::numbers::Gender::Itself;
use crate::numbers::{cardinal, roman};
use crate::unclear::No::{self, OtherForm};
use crate::unclear::letters_or_name;
use crate::unclear::{BOND, BY, EN_DASH, NOT_MATHS, SIGN_WORDS, SPACED_DASH, UNSPOKEN_HYPHEN};

pub(crate) const POWERS: [char; 13] =
    ['⁰', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '⁹', '⁻', 'ⁿ', 'ˣ'];
const SMALL: [char; 10] = ['₀', '₁', '₂', '₃', '₄', '₅', '₆', '₇', '₈', '₉'];
/// The names of a formula with one meaning in each text.
const NAMES: [&str; 6] = ["pi", "Pi", "ln", "lg", "pH", "pK"];
/// The small steps of calculus. A person says their letters.
const STEPS: [&str; 4] = ["dx", "dy", "dz", "dt"];
/// The signs that are only mathematics.
const RELATIONS: &str = "=≠<>≤≥≈";

fn is_sign(word: &str) -> bool {
    let mut chars = word.chars();
    chars.next().is_some_and(|c| SIGNS.contains(&c)) && chars.next().is_none()
}

/// A mark such as "²": what it raises a term to.
enum Power {
    Letter(char),
    Number { minus: bool, value: u64 },
}

impl Power {
    fn of(text: &str) -> Option<Power> {
        match text {
            "ⁿ" => return Some(Power::Letter('n')),
            "ˣ" => return Some(Power::Letter('x')),
            _ => {}
        }
        let digits = text.strip_prefix('⁻').unwrap_or(text);
        let digit = |c| POWERS[..10].iter().position(|one| *one == c);
        let value = digits
            .chars()
            .try_fold(0u64, |value, c| Some(value.checked_mul(10)? + digit(c)? as u64))?;
        (!digits.is_empty()).then_some(Power::Number { minus: digits.len() < text.len(), value })
    }
}

/// The words of the power `text`: "squared", "to the power of minus three".
pub(crate) fn power(text: &str, found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let [squared, cubed, to] = facts.powers;
    Ok(match Power::of(text).ok_or(OtherForm)? {
        Power::Number { minus: false, value: 2 } => squared.to_string(),
        Power::Number { minus: false, value: 3 } => cubed.to_string(),
        Power::Number { minus, value } => {
            let minus = if minus { facts.sign_before("−") } else { String::new() };
            format!("{to} {minus}{}", cardinal(value, facts.language, Itself))
        }
        Power::Letter(letter) => format!("{to} {letter}"),
    })
}

/// The number that small digits write: `₁₂`.
fn small(text: &str) -> Option<u64> {
    text.chars()
        .try_fold(0, |value, c| Some(value * 10 + SMALL.iter().position(|one| *one == c)? as u64))
}

/// A run of characters at the start of `text` for which `is` is true, and the rest.
fn run(text: &str, is: impl Fn(char) -> bool) -> (&str, &str) {
    text.split_at(text.find(|c| !is(c)).unwrap_or(text.len()))
}

/// The words of a term: `3x²`, `mc²`, `−b`, `2πr`, `√2`, `5`. `None` when `text` is no term.
pub(crate) fn term(text: &str, found: &Found<'_>) -> Result<Option<String>, No> {
    let facts = found.facts;
    let (sign, rest) = run(text, |c| "-−+±".contains(c));
    let (root, rest) = run(rest, |c| c == '√');
    let (number, rest) = match rest.chars().next() {
        Some(c) if facts.fraction(&rest[..c.len_utf8()]).is_some() => rest.split_at(c.len_utf8()),
        _ => run(rest, |c| c.is_ascii_digit() || ".,".contains(c)),
    };
    let (raised, letters) = run(rest, |c| POWERS.contains(&c));
    let is_letter = |c: char| c.is_ascii_alphabetic() || facts.greek(c).is_some();
    if sign.chars().count() > 1
        || root.chars().count() > 1
        || number.is_empty() && (letters.is_empty() || !raised.is_empty())
    {
        return Ok(None);
    }
    let mut out = vec![];
    if !sign.is_empty() {
        out.push(facts.sign_before(sign).trim_end().to_string());
    }
    if !root.is_empty() {
        out.push(facts.root.to_string());
    }
    if let Some(fraction) = facts.fraction(number) {
        out.push(fraction.to_string());
    } else if !number.is_empty() {
        // `007` and `0x1F` are codes.
        let Some(number) = found.whole_number(number)? else { return Ok(None) };
        out.push(number.words(facts, Itself));
    }
    if !raised.is_empty() {
        out.push(power(raised, found)?);
    }
    let count = letters.chars().filter(|c| is_letter(*c)).count();
    let plain = letters.chars().all(|c| c.is_ascii_alphabetic());
    if count > 4 || !number.is_empty() && plain && count > 3 {
        return Ok(None);
    }
    if plain && number.is_empty() && letters.len() > 1 && !may_be_product(letters, facts) {
        let each = STEPS.contains(&letters).then(|| spaced(letters));
        out.push(each.unwrap_or_else(|| find(facts.functions, letters).unwrap_or(letters).into()));
        return Ok(Some(out.join(" ")));
    }
    let mut rest = letters;
    // `sin²θ`. `sin⁻¹` is the inverse function, and "sin to the power of minus one" is another thing.
    let (name, after) = run(letters, |c| c.is_ascii_alphabetic());
    if let (Some(function), false) = (find(facts.functions, name), after.is_empty()) {
        let (high, after) = run(after, |c| POWERS.contains(&c));
        if high.is_empty() || high.contains('⁻') {
            return Ok(None);
        }
        out.extend([function.to_string(), power(high, found)?]);
        rest = after;
    }
    while let Some(letter) = rest.chars().next() {
        if !is_letter(letter) {
            return Ok(None);
        }
        let (letters, _) = run(rest, |c| c.is_ascii_alphabetic());
        let name = if NAMES.contains(&letters) { letters } else { &rest[..letter.len_utf8()] };
        if letters.len() > name.len() && !STEPS.contains(&letters) && !is_capitals(letters) {
            return Err(letters_or_name(&with_spaces(found.text, facts), facts).into());
        }
        out.push(facts.greek(letter).unwrap_or(name).to_string());
        let (low, after) = run(&rest[name.len()..], |c| SMALL.contains(&c));
        let (high, after) = run(after, |c| POWERS.contains(&c));
        if !low.is_empty() {
            out.push(cardinal(small(low).ok_or(OtherForm)?, facts.language, Itself));
        }
        if !high.is_empty() {
            out.push(power(high, found)?);
        }
        rest = after;
    }
    Ok(Some(out.join(" ")))
}

fn is_capitals(letters: &str) -> bool {
    letters.chars().all(|c| c.is_ascii_uppercase())
}

/// Two or three letters that a formula can multiply: `ma`, `abc`. Four letters or more are a word, letters in capitals are
/// read as in each other text, and these lists have one meaning in each text.
pub(crate) fn may_be_product(letters: &str, facts: &Facts) -> bool {
    // "sin" is a word of Spanish, and the sine of a formula.
    let word = letters.len() == 3 && letters != "sin" && has(facts.function_words, letters);
    (2..4).contains(&letters.len())
        && letters.chars().all(|c| c.is_ascii_alphabetic())
        && !is_capitals(letters)
        && !word
        && !NAMES.contains(&letters)
        && !STEPS.contains(&letters)
        && find(facts.functions, letters).is_none()
}

/// `letters` with a space between two of them.
fn spaced(letters: &str) -> String {
    letters.chars().map(String::from).collect::<Vec<_>>().join(" ")
}

/// The formula `text` with a space between two letters that it multiplies, and around each sign.
fn with_spaces(text: &str, facts: &Facts) -> String {
    let mut out = String::new();
    let mut rest = text;
    while let Some(c) = rest.chars().next() {
        let (letters, _) = run(rest, |c| c.is_ascii_alphabetic());
        let part = if letters.is_empty() { &rest[..c.len_utf8()] } else { letters };
        out += &match c {
            '/' => format!(" {} ", facts.over),
            _ if SIGNS.contains(&c) => format!(" {c} "),
            _ if letters.len() > 1 && !NAMES.contains(&letters) && !is_capitals(letters) => {
                spaced(letters)
            }
            _ => part.to_string(),
        };
        rest = &rest[part.len()..];
    }
    out
}

/// The words of one side of a sign: a term, a word, `f(x)`, `a/b`, or a number with its unit.
fn operand(text: &str, found: &Found<'_>) -> Result<Option<String>, No> {
    if let Some(term) = term(text, found)? {
        return Ok(Some(term));
    }
    if is_word(text) {
        return Ok(Some(text.to_string()));
    }
    if let Some((name, inside)) = text.strip_suffix(')').and_then(|text| text.split_once('(')) {
        return function_of(name, inside, found);
    }
    if let Some((a, b)) = text.split_once('/')
        && let (Some(a), Some(b)) = (term(a, found)?, term(b, found)?)
    {
        return Ok(Some(format!("{a} {} {b}", found.facts.over)));
    }
    let (number, unit) = run(text, |c| c.is_ascii_digit() || ".,".contains(c));
    if !number.is_empty()
        && let Some(number) = found.whole_number(number)?
        && let Some(unit) = quantity_unit(unit, number.is_one(found.facts.language), found.facts)
    {
        return Ok(Some(format!("{} {}", number.words(found.facts, unit.1), unit.0)));
    }
    // A minus between two terms: `v−u`.
    let minus = text.char_indices().skip(1).find(|(_, c)| "-−".contains(*c));
    if let Some((at, sign)) = minus {
        let (a, b) = (&text[..at], &text[at + sign.len_utf8()..]);
        let word = |part: &str| part.chars().count() > 2 && part.chars().all(char::is_alphabetic);
        if !word(a)
            && !word(b)
            && let (Some(a), Some(b)) = (operand(a, found)?, operand(b, found)?)
        {
            return Ok(Some(format!("{a} {} {b}", found.facts.sign('−'))));
        }
    }
    Ok(None)
}

/// "f of x", "sine of thirty degrees".
fn function_of(name: &str, inside: &str, found: &Found<'_>) -> Result<Option<String>, No> {
    let facts = found.facts;
    let known = find(facts.functions, name);
    if name.is_empty()
        || name.len() > 1 && known.is_none()
        || roman(inside).is_some() && inside.contains(['I', 'V'])
    {
        return Ok(None);
    }
    let mut parts = vec![];
    for part in inside.split(' ') {
        match find(facts.functions, part).map(str::to_string) {
            Some(function) => parts.push(function),
            None => parts.push(match operand(part, found)? {
                Some(part) => part,
                None => return Ok(None),
            }),
        }
    }
    Ok(Some(format!("{} {} {}", known.unwrap_or(name), facts.of, parts.join(" "))))
}

pub(crate) fn function(found: &Found<'_>) -> Result<String, No> {
    function_of(found.part("name"), found.part("x"), found)?.ok_or(OtherForm)
}

pub(crate) fn function_name(found: &Found<'_>) -> Result<String, No> {
    let name = find(found.facts.functions, found.text).ok_or(OtherForm)?;
    let next = plain(found.next());
    let one = next.chars().count() == 1
        && next.chars().all(|c| c.is_ascii_alphabetic() || found.facts.greek(c).is_some());
    if one || found.beside_sign() { Ok(name.to_string()) } else { Err(OtherForm) }
}

impl Found<'_> {
    /// The form is beside a sign of mathematics. A hyphen is one in a line that has another sign.
    pub(crate) fn beside_sign(&self) -> bool {
        let (before, next) = (self.word(-1), self.next());
        is_sign(before) || is_sign(next) || (before == "-" || next == "-") && self.in_equation()
    }

    /// A sign that is only mathematics is in the same run of terms and signs.
    fn in_equation(&self) -> bool {
        let part = |word: &str| {
            let inside = plain(word);
            word == "-"
                || inside.chars().count() <= 3
                || inside.contains(|c: char| {
                    c.is_ascii_digit()
                        || c == '/'
                        || POWERS.contains(&c)
                        || self.facts.greek(c).is_some()
                })
        };
        let before = (1..9).map(|n| self.word(-n)).take_while(|word| !word.is_empty());
        let after =
            (0..8).map(|n| self.word(self.count as isize + n)).take_while(|word| !word.is_empty());
        let mut stopped = false;
        let left =
            before.take_while(|word| is_sign(word) || !ends(word) && part(word)).any(is_sign);
        let right = !ends(self.word(self.count as isize - 1))
            && after
                .take_while(|word| {
                    let on = !stopped && (is_sign(word) || part(word));
                    stopped = ends(word);
                    on
                })
                .any(is_sign);
        left || right
    }

    /// A number, or a quantity, ends before the form.
    fn after_number(&self) -> bool {
        let (before, two) = (plain(self.word(-1)), plain(self.word(-2)));
        let digit = |word: &str| word.contains(|c: char| c.is_ascii_digit());
        let unit = |word: &str| quantity_unit(word, false, self.facts).is_some();
        digit(before) || digit(two) && unit(before)
    }
}

/// `=` between spaces.
pub(crate) fn sign(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (before, next) = (found.word(-1), found.next());
    if before.is_empty() || next.is_empty() || !found.lead.is_empty() || !found.trail.is_empty() {
        return Err(OtherForm);
    }
    let sign = found.text.chars().next().ok_or(OtherForm)?;
    let number = |word: &str| {
        !plain(word).is_empty()
            && plain(word).chars().all(|c| c.is_ascii_digit() || ".,".contains(c))
    };
    if "×·".contains(sign) && facts.language != Spanish && number(next) {
        let equation =
            (-6..7).map(|n| found.word(n)).any(|word| is_sign(word) && !matches!(word, "×" | "·"));
        let relation =
            (-6..0).map(|n| found.word(n)).any(|word| is_sign(word) && RELATIONS.contains(word));
        // `30 cm × 20 cm` is a size.
        let quantity = !ends(next) && quantity_unit(plain(found.word(2)), false, facts).is_some();
        if number(before) && !equation || quantity && !relation {
            return BY.refuse(facts.language);
        }
    }
    let word = |word: &str| is_word(plain(word)) && plain(word).chars().count() > 3;
    if "<>".contains(sign) && word(before) && !next.contains(|c: char| c.is_ascii_digit()) {
        return SIGN_WORDS.refuse(facts.language);
    }
    Ok(facts.sign(sign).to_string())
}

/// ` – `, ` -- ` and ` - `: a pause between words, a minus in an equation.
pub(crate) fn dash(found: &Found<'_>) -> Result<String, No> {
    let facts = found.facts;
    let (before, next, hyphen) = (found.word(-1), found.next(), found.text == "-");
    if !found.lead.is_empty() || !found.trail.is_empty() {
        return Err(OtherForm);
    }
    if found.text == "--" {
        return Ok("—".to_string());
    }
    if hyphen && found.in_equation() {
        return Ok(facts.sign('−').to_string());
    }
    let number = next
        .trim_start_matches(|c: char| !c.is_alphanumeric())
        .trim_start_matches(['R', 'U', 'S', '$']);
    let number = number.starts_with(|c: char| c.is_ascii_digit());
    let vowels = if facts.language == English { "aI" } else { "aeoyAEOY" };
    let letter = |word: &str| {
        let word = plain(word).trim_end_matches(|c| POWERS.contains(&c) || SMALL.contains(&c));
        word.chars().count() == 1
            && !vowels.contains(word)
            && word.chars().all(|c| c.is_ascii_alphabetic() || facts.greek(c).is_some())
    };
    let left = found.after_number() || letter(before);
    if left && (number || letter(next)) || hyphen && ends(before) && number {
        return SPACED_DASH.refuse(facts.language);
    }
    if hyphen && !(before.to_string() + next).contains(char::is_alphabetic) {
        return UNSPOKEN_HYPHEN.refuse(facts.language);
    }
    Ok("—".to_string())
}

/// One term beside a sign, or a term that no text has for another reason: `x²`, `2πr`.
pub(crate) fn one_term(found: &Found<'_>) -> Result<String, No> {
    let text = found.text;
    let facts = found.facts;
    if text.is_empty() || is_word(text) && !found.beside_sign() {
        return Err(OtherForm);
    }
    if found.beside_sign() {
        let long = is_word(text) && text.chars().count() > 3;
        return if long { Err(OtherForm) } else { term(text, found)?.ok_or(OtherForm) };
    }
    let mark = |c: char| c == '√' || POWERS.contains(&c) || facts.greek(c).is_some();
    let numbered =
        text.starts_with(|c: char| c.is_ascii_alphabetic()) && small(&text[1..]).is_some();
    if !text.contains(mark) && !numbered || quantity_unit(text, false, facts).is_some() {
        return Err(OtherForm);
    }
    term(text, found)?.ok_or(OtherForm)
}

pub(crate) fn quotient(found: &Found<'_>) -> Result<String, No> {
    let text = found.text;
    let marked =
        text.contains(|c| c == '√' || POWERS.contains(&c) || found.facts.greek(c).is_some());
    let words = text.split('/').any(|part| part.chars().filter(|c| c.is_alphabetic()).count() > 2);
    let unit = text.trim_start_matches(|c: char| c.is_ascii_digit() || ".,".contains(c));
    let rate = quantity_unit(unit, false, found.facts).is_some();
    if found.beside_sign() || marked && !words && !rate {
        operand(text, found)?.ok_or(OtherForm)
    } else {
        Err(OtherForm)
    }
}

/// Terms and signs with no space: `y=3x+2`.
pub(crate) fn joined(found: &Found<'_>) -> Result<String, No> {
    let (facts, text) = (found.facts, found.text);
    let signs: Vec<char> = text.chars().filter(|c| SIGNS.contains(c)).collect();
    let parts: Vec<&str> = text.split(|c| SIGNS.contains(&c)).collect();
    let relation = signs.iter().any(|sign| RELATIONS.contains(*sign));
    if parts.iter().any(|part| part.is_empty()) {
        return Err(OtherForm);
    }
    if !relation && !found.beside_sign() {
        if signs.iter().any(|sign| "×÷·".contains(*sign)) {
            return BY.refuse(facts.language);
        }
        let symbol = |part: &&str| {
            part.starts_with(|c: char| c.is_ascii_uppercase()) && part.len() < 3 && is_word(part)
        };
        if parts.iter().all(symbol) {
            return BOND.refuse(facts.language);
        }
    }
    let code = |part: &&str| {
        part.len() > 1
            && (part.starts_with('0') && !part.starts_with("0.") && !part.starts_with("0,")
                || has(facts.function_words, &part.to_lowercase()))
    };
    if parts.iter().any(code) {
        return NOT_MATHS.refuse(facts.language);
    }
    let mut out = vec![];
    for (at, part) in parts.iter().enumerate() {
        if at > 0 {
            out.push(facts.sign(signs[at - 1]).to_string());
        }
        match operand(part, found)? {
            Some(words) => out.push(words),
            None => return NOT_MATHS.refuse(facts.language),
        }
    }
    Ok(out.join(" "))
}

/// `H₂O`: each letter and each number.
pub(crate) fn formula(found: &Found<'_>) -> Result<String, No> {
    if !found.text.contains(SMALL) || found.text.chars().count() < 3 && found.beside_sign() {
        return Err(OtherForm);
    }
    let mut out = vec![];
    let mut rest = found.text;
    while let Some(letter) = rest.chars().next() {
        let (low, after) = run(rest, |c| SMALL.contains(&c));
        if low.is_empty() {
            out.push(letter.to_ascii_uppercase().to_string());
            rest = &rest[letter.len_utf8()..];
        } else {
            out.push(cardinal(small(low).ok_or(OtherForm)?, found.facts.language, Itself));
            rest = after;
        }
    }
    Ok(out.join(" "))
}

/// `β-lactam`.
pub(crate) fn greek(found: &Found<'_>) -> Result<String, No> {
    let letter =
        found.part("letter").chars().next().and_then(|c| found.facts.greek(c)).ok_or(OtherForm)?;
    Ok(format!("{letter} {}", found.part("word")))
}

/// A word with an en dash inside it.
pub(crate) fn dashed(found: &Found<'_>) -> Result<String, No> {
    if letters(found.text).any(|part| roman(part).is_some()) {
        Err(OtherForm)
    } else {
        EN_DASH.refuse(found.facts.language)
    }
}
