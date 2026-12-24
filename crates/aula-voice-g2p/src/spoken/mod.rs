//! The words that a narrator says for the written words of a cue (#1541): one step, for each
//! language, that writes numbers, amounts, units, dates, times, powers, symbols and file names as
//! words. Every narrator speaks its output: aula-voice phonemizes it (its neural G2P), and
//! a voice that reads text gets it as its text. No digit gets past it, so no G2P reads a number, and
//! two voices say the same words for the same cue.
//!
//! [`spoken`] takes the written words of a cue and gives, for each one, the words that are said
//! for it: letters and sentence marks only. A form of two written words with a sign before its
//! number (`R$ 20`) gives all its words to the number, and none to the sign. A word in the
//! inline form (`[word](/phonemes/)`, a `pronounce` word) stays as it is.
//!
//! The rules of each language are in its module: [`en`] (a year for four
//! digits, no "and", "point" and the digits), [`pt`] and [`es`] (their own number words, with the
//! gender of the noun after the number: `1 h` is "uma hora" and "una hora").

pub mod en;
pub mod es;
pub mod pt;

/// The language of a cue.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Language {
    /// British English (`en-GB`).
    English,
    /// Brazilian Portuguese (`pt-BR`).
    Portuguese,
    /// Spanish (`es`).
    Spanish,
}

/// The gender of the noun after a number: "um quilômetro", "uma hora".
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Gender {
    /// "um", "un".
    Masculine,
    /// "uma", "una".
    Feminine,
}

/// The words of each written word of a cue, in `language`.
pub fn spoken(words: &[&str], language: Language) -> Vec<String> {
    match language {
        Language::English => say_all::<en::English>(words)
            .into_iter()
            .map(|w| if has_inline_form(&w) { w } else { en::symbols(&w) })
            .collect(),
        Language::Portuguese => say_all::<pt::Portuguese>(words),
        Language::Spanish => say_all::<es::Spanish>(words),
    }
}

/// `text` as the G2P of `language` reads it: `words`, its written words, after the spoken step.
/// `before` and `after` are the lexicon of the caller: they change each word before the step and
/// what the step gives for it. A word in the inline form does not go through them.
pub fn say_text(
    text: &str,
    words: &[&str],
    language: Language,
    before: impl Fn(&str) -> String,
    after: impl Fn(&str) -> String,
) -> String {
    // The inline form has square brackets: a square bracket of the text would take a part
    // of the text into the inline form. So a changed text has round brackets.
    let words: Vec<String> =
        words
            .iter()
            .map(|w| {
                if has_inline_form(w) {
                    w.to_string()
                } else {
                    w.replace('[', "(").replace(']', ")")
                }
            })
            .collect();
    let given: Vec<String> =
        words.iter().map(|w| if has_inline_form(w) { w.clone() } else { before(w) }).collect();
    let said: Vec<String> = spoken(&given.iter().map(String::as_str).collect::<Vec<_>>(), language)
        .into_iter()
        .filter(|w| !w.is_empty())
        .map(|w| if has_inline_form(&w) { w } else { after(&w) })
        .collect();
    if said == words { text.to_string() } else { said.join(" ") }
}

/// A unit after a number: its symbol, its words for one and for more, the gender of its noun, and
/// true when it is said as words alone too. A unit that can be another word alone (`s`, `min`,
/// `%`, `h`) is said as words only after a number.
pub(crate) struct Unit {
    pub(crate) symbol: &'static str,
    pub(crate) one: &'static str,
    pub(crate) more: &'static str,
    pub(crate) gender: Gender,
    pub(crate) alone: bool,
}

/// A currency sign before its amount: its words for one and for more, its gender, and the words
/// of its cents for one and for more.
pub(crate) struct Money {
    pub(crate) sign: &'static str,
    pub(crate) one: &'static str,
    pub(crate) more: &'static str,
    pub(crate) gender: Gender,
    pub(crate) cent_one: &'static str,
    pub(crate) cent_more: &'static str,
}

/// The rules of one language.
pub(crate) trait Rules {
    /// A symbol alone, between spaces, and its words.
    const SYMBOLS: &'static [(&'static str, &'static str)];
    /// The units after a number.
    const UNITS: &'static [Unit];
    /// The currency signs before an amount.
    const MONEY: &'static [Money];
    /// The scale words after an amount (`3,5 milhões`), and true when the scale is a noun that
    /// takes "de" before the currency ("milhões de reais"), not a number ("mil reais").
    const SCALES: &'static [(&'static str, bool)];
    /// The word between the amount and its cents: "and", "e", "con".
    const CENTS_JOIN: &'static str;
    /// The word between a noun of a scale and the currency or the unit ("de"), or nothing.
    const OF: &'static str;
    /// The word for the dot of a file name.
    const DOT: &'static str;
    /// The word for each dot of a number with more than one dot (`1.0.0`, `192.168.0.1`).
    const POINT: &'static str;
    /// The unit of a multiplier joined to its number (`12x`).
    const TIMES: Unit;
    /// The words for "~" before a number.
    const ABOUT: &'static str;
    /// The word for each dash of a flag (`--watch`).
    const DASH: &'static str;
    /// The word for each sign of `++`.
    const PLUS: &'static str;

    /// The byte length of the number at the start of `t` (its sign, its digits and its marks), or 0.
    fn number_len(t: &str) -> usize;
    /// The words of the number `n` (a whole [`Rules::number_len`]), before a noun of `gender`
    /// (None: the number alone).
    fn number(n: &str, gender: Option<Gender>) -> String;
    /// The whole part and the cents of an amount `n`, when it has two decimals.
    fn cents(n: &str) -> Option<(&str, &str)>;
    /// The words of the whole number of an amount, before a currency of `gender`.
    fn amount(n: &str, gender: Gender) -> String {
        Self::number(n, Some(gender))
    }
    /// True when the number `n` ends in the noun of a scale (`1.000.000` is "um milhão"), so "de"
    /// goes before the noun after it.
    fn ends_in_noun(_n: &str) -> bool {
        false
    }
    /// The words of the forms of one token of this language that no shared rule reads (a time, a
    /// date, an ordinal, a fraction), or None.
    fn rule(core: &str) -> Option<String>;
    /// The words of a run of superscript characters after a character, or None.
    fn power(run: &str) -> Option<String>;
    /// The words of the factorial of `core` (`n` of `n!`), or None.
    fn factorial(_core: &str) -> Option<String> {
        None
    }
    /// The words of an amount with a letter for its size (`$1.5M`), or None.
    fn letter_amount(_core: &str) -> Option<String> {
        None
    }
}

/// The digit words of a run of digits: each digit as its word.
pub(crate) fn digit_words(run: &str, names: &[&str; 10]) -> String {
    run.chars()
        .filter_map(|c| c.to_digit(10).map(|d| names[d as usize]))
        .collect::<Vec<_>>()
        .join(" ")
}

/// True when the number `n` is one (`1`, `-1`), so its unit is singular.
pub(crate) fn is_one(n: &str) -> bool {
    matches!(n.trim_start_matches(['-', '−']), "1")
}

/// The sign of a number at the start of `t`: its byte length (0 when none).
pub(crate) fn sign_len(t: &str) -> usize {
    t.strip_prefix(['-', '−']).map_or(0, |rest| t.len() - rest.len())
}

/// True when `word` has the inline form (`[word](/phonemes/)`) in it.
pub fn has_inline_form(word: &str) -> bool {
    word.char_indices().any(|(i, _)| inline_form(&word[i..]).is_some())
}

/// The word, the phonemes and the byte length of the inline form `[word](/phonemes/)` at the start
/// of `text`, if it starts with one.
pub(crate) fn inline_form(text: &str) -> Option<(&str, &str, usize)> {
    let rest = text.strip_prefix('[')?;
    let close = rest.find(|c: char| c == ']' || c == '[' || c.is_whitespace())?;
    let after = rest[close..].strip_prefix("](/")?;
    let end = after.find('/')?;
    let form = (&rest[..close], &after[..end], 1 + close + 3 + end + 2);
    after[end + 1..].starts_with(')').then_some(form)
}

/// The marks that can come before a word.
pub const OPENING: &str = "(\"“‘'«¿¡";

/// The marks that end a sentence.
pub const FINAL: &str = ".!?…";

/// The marks that end a clause.
pub const CLAUSE: &str = ",;:";

/// The closing marks that can come after the mark of a sentence or a clause.
pub const CLOSING: &str = "\"”’')]»";

/// True when `before` ends with the "No." of the number that `after` starts with ("figura No. 5"):
/// its full stop does not end a sentence.
pub fn is_number_sign(before: &str, after: &str) -> bool {
    before.strip_suffix("No.").is_some_and(|rest| !rest.ends_with(char::is_alphanumeric))
        && after.starts_with(char::is_numeric)
}

/// True for a mark that can end a token after its word.
pub fn is_end_mark(c: char) -> bool {
    [FINAL, CLAUSE, CLOSING].iter().any(|marks| marks.contains(c))
}

/// The opening marks, the middle and the end marks of a token. A closing bracket stays in the
/// middle when the middle opens it (`f(x)`, `a[0]`).
pub fn marks(t: &str) -> (&str, &str, &str) {
    let core = t.trim_start_matches(|c| OPENING.contains(c));
    let lead = &t[..t.len() - core.len()];
    let mut end = core.len();
    while let Some(c) = core[..end].chars().last() {
        let opened =
            |open: char| core[..end].matches(open).count() >= core[..end].matches(c).count();
        if !is_end_mark(c) || (c == ')' && opened('(')) || (c == ']' && opened('[')) {
            break;
        }
        end -= c.len_utf8();
    }
    (lead, &core[..end], &core[end..])
}

/// True when the whole of `t` is one number of the language.
pub(crate) fn is_number<R: Rules>(t: &str) -> bool {
    !t.is_empty() && R::number_len(t) == t.len()
}

/// The unit of the symbol `u`.
fn unit<R: Rules>(u: &str) -> Option<&'static Unit> {
    R::UNITS.iter().find(|unit| unit.symbol == u)
}

/// The words of a unit after the number `n`.
fn unit_words(unit: &Unit, n: &str) -> &'static str {
    if is_one(n) { unit.one } else { unit.more }
}

/// The words of the number `n` before the noun `noun` of `gender`, with "de" after a noun of a
/// scale ("um milhão de reais").
fn number_before<R: Rules>(n: &str, gender: Gender, noun: &str) -> String {
    let words = R::number(n, Some(gender));
    if R::ends_in_noun(n) && !R::OF.is_empty() {
        format!("{words} {} {noun}", R::OF)
    } else {
        format!("{words} {noun}")
    }
}

/// The symbol `t` of the table, as words.
pub(crate) fn symbol<R: Rules>(t: &str) -> Option<&'static str> {
    R::SYMBOLS.iter().find(|(s, _)| *s == t).map(|(_, w)| *w)
}

/// The words of a unit that is said as words alone (`in ms`).
pub(crate) fn unit_alone<R: Rules>(u: &str) -> Option<&'static str> {
    R::UNITS.iter().find(|unit| unit.alone && unit.symbol == u).map(|unit| unit.more)
}

/// A number and a unit with no space (`50ms`, `8GB`, `25°C`, `12%`): the number and the words of
/// the unit. `s` joined to a number is a unit only after a decimal mark (`0.8s`), so `1990s` and
/// `3s` are not seconds.
fn number_and_unit<R: Rules>(t: &str) -> Option<String> {
    let n = R::number_len(t);
    let (num, u) = t.split_at(n);
    if n == 0 || u.is_empty() {
        return None;
    }
    if u == "s" && !num.contains(['.', ',']) {
        return None;
    }
    let unit = unit::<R>(u)?;
    Some(number_before::<R>(num, unit.gender, unit_words(unit, num)))
}

/// An amount at `words[i]`: a currency sign alone with its number at `words[i + 1]`, or joined to
/// it, with an optional scale word after the number (`R$ 3,5 milhões`). It writes the words into
/// `out`: all of them to the number, none to the sign and the scale word. The written words that
/// it takes, or None.
fn amount<R: Rules>(words: &[&str], i: usize, out: &mut [String]) -> Option<usize> {
    let (lead, core, trail) = marks(words[i]);
    for money in R::MONEY {
        let Some(rest) = core.strip_prefix(money.sign) else { continue };
        // The number, the index of its word, the marks after it, and the words taken.
        let (num, at, mut after, mut taken) = if rest.is_empty() {
            if !trail.is_empty() {
                return None;
            }
            let next = words.get(i + 1).filter(|n| !has_inline_form(n))?;
            let (nlead, ncore, ntrail) = marks(next);
            if !nlead.is_empty() || !is_number::<R>(ncore) {
                return None;
            }
            (ncore, i + 1, ntrail, 2)
        } else if is_number::<R>(rest) {
            (rest, i, trail, 1)
        } else {
            continue;
        };
        let scale = words
            .get(i + taken)
            .filter(|s| after.is_empty() && !has_inline_form(s))
            .map(|s| marks(s))
            .filter(|(slead, _, _)| slead.is_empty())
            .and_then(|(_, score, strail)| {
                R::SCALES.iter().find(|(s, _)| *s == score).map(|&(s, noun)| (s, noun, strail))
            });
        let said = if let Some((scale, noun, strail)) = scale {
            after = strail;
            taken += 1;
            let gender = if noun { Gender::Masculine } else { money.gender };
            let of = if noun && !R::OF.is_empty() { format!(" {}", R::OF) } else { String::new() };
            format!("{} {scale}{of} {}", R::number(num, Some(gender)), money.more)
        } else {
            money_words::<R>(money, num)
        };
        for word in &mut out[i..i + taken] {
            word.clear();
        }
        out[at] = format!("{lead}{said}{after}");
        return Some(taken);
    }
    None
}

/// The words of an amount `num` of `money`, with its cents when it has two decimals.
fn money_words<R: Rules>(money: &Money, num: &str) -> String {
    let whole = |n: &str| {
        let unit = if is_one(n) { money.one } else { money.more };
        let words = R::amount(n, money.gender);
        if R::ends_in_noun(n) && !R::OF.is_empty() {
            format!("{words} {} {unit}", R::OF)
        } else {
            format!("{words} {unit}")
        }
    };
    let Some((int, cents)) = R::cents(num) else {
        return whole(num);
    };
    let cents = cents.trim_start_matches('0');
    let cent_words = || {
        let unit = if cents == "1" { money.cent_one } else { money.cent_more };
        format!("{} {unit}", R::amount(cents, Gender::Masculine))
    };
    let zero = int.trim_start_matches(['-', '−']).chars().all(|c| c == '0' || !c.is_ascii_digit());
    match (zero, cents.is_empty()) {
        (true, false) => cent_words(),
        (_, true) => whole(int),
        (false, false) => format!("{} {} {}", whole(int), R::CENTS_JOIN, cent_words()),
    }
}

/// True when every part of a dotted name has two or more characters and a letter. So
/// `package.json` and `Node.js` are file names, but `e.g`, `U.S` and `3.5` are not.
pub(crate) fn is_file_name(parts: &[&str]) -> bool {
    parts.len() > 1
        && parts.iter().all(|p| p.chars().count() > 1 && p.chars().any(char::is_alphabetic))
}

/// An extension or a hidden file (`.ts`, `.tar.gz`, `.gitignore`): the dot word before each part.
fn extension<R: Rules>(t: &str) -> Option<String> {
    let rest = t.strip_prefix('.')?;
    let ok = rest.starts_with(|c: char| c.is_alphabetic())
        && rest.chars().all(|c| c.is_alphanumeric() || c == '.')
        && !rest.ends_with('.')
        && !rest.contains("..");
    ok.then(|| {
        let parts: Vec<String> = rest.split('.').map(numbers_in::<R>).collect();
        format!("{} {}", R::DOT, parts.join(&format!(" {} ", R::DOT)))
    })
}

/// The superscript characters of a power.
pub(crate) const SUPERSCRIPTS: &str = "⁰¹²³⁴⁵⁶⁷⁸⁹⁻ⁿ";

/// The digits and the signs of a run of superscript characters: `⁻³` is ("-", "3").
pub(crate) fn superscript_parts(run: &str) -> Option<(bool, String)> {
    let mut minus = false;
    let mut said = String::new();
    for c in run.chars() {
        match c {
            '⁻' if said.is_empty() && !minus => minus = true,
            'ⁿ' => said.push('n'),
            _ => {
                said.push(char::from_digit("⁰¹²³⁴⁵⁶⁷⁸⁹".chars().position(|d| d == c)? as u32, 10)?)
            }
        }
    }
    (!said.is_empty()).then_some((minus, said))
}

/// The token with each power after a character said as words: `x²` is "x squared".
fn superscripts<R: Rules>(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(start) = rest.find(|c| SUPERSCRIPTS.contains(c)) {
        let end =
            rest[start..].find(|c| !SUPERSCRIPTS.contains(c)).map_or(rest.len(), |e| start + e);
        out.push_str(&rest[..start]);
        match R::power(&rest[start..end]) {
            Some(words) if start > 0 || !out.is_empty() => {
                out.push(' ');
                out.push_str(&words);
                if end < rest.len() {
                    out.push(' ');
                }
            }
            // A power with nothing before it (`²` alone) is its number.
            _ => match superscript_parts(&rest[start..end]) {
                Some((minus, said)) if said != "n" => {
                    let sign = if minus { "-" } else { "" };
                    out.push_str(&R::number(&format!("{sign}{said}"), None));
                }
                _ => out.push_str(&rest[start..end]),
            },
        }
        rest = &rest[end..];
    }
    out.push_str(rest);
    out
}

/// A part of a token after its powers: a symbol of the table, or the token with its dotted names
/// and its numbers said as words.
pub(crate) fn say_part<R: Rules>(t: &str) -> String {
    match symbol::<R>(t) {
        Some(words) => words.to_string(),
        None => in_token::<R>(t),
    }
}

/// The token `t` with each dotted name said with the dot word (`a/package.json`) and each number
/// in it said as words (`v1.2`, `UTF-8`): a number is said apart from the letters next to it.
fn in_token<R: Rules>(t: &str) -> String {
    let mut out = String::with_capacity(t.len());
    let mut rest = t;
    while let Some(start) = rest.find(|c: char| c.is_alphanumeric()) {
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        let end = rest.find(|c: char| !(c.is_alphanumeric() || c == '.')).unwrap_or(rest.len());
        // A dot at the end is a full stop, not a part of the name.
        let run = rest[..end].trim_end_matches('.');
        let parts: Vec<&str> = run.split('.').collect();
        if let Some((money, n)) = joined_amount::<R>(&out, run) {
            // An amount joined to other text (`$5/month`, `~$5`, `R$5/mês`).
            out.truncate(out.len() - money.sign.len());
            if out.ends_with(char::is_alphanumeric) {
                out.push(' ');
            }
            out.push_str(&money_words::<R>(money, &run[..n]));
            out.push_str(&numbers_in::<R>(&run[n..]));
        } else if is_file_name(&parts) {
            let parts: Vec<String> = parts.iter().map(|p| numbers_in::<R>(p)).collect();
            out.push_str(&parts.join(&format!(" {} ", R::DOT)));
        } else {
            out.push_str(&number_and_unit::<R>(run).unwrap_or_else(|| numbers_in::<R>(run)));
        }
        rest = &rest[run.len()..];
    }
    out.push_str(rest);
    out
}

/// The money whose sign ends `before` and the length of the number that starts `run`, when `run`
/// starts with a number.
fn joined_amount<R: Rules>(before: &str, run: &str) -> Option<(&'static Money, usize)> {
    if !run.starts_with(|c: char| c.is_ascii_digit()) {
        return None;
    }
    let money = R::MONEY.iter().find(|m| before.ends_with(m.sign))?;
    let n = R::number_len(run);
    (n > 0).then_some((money, n))
}

/// A run of letters, digits and dots with each number in it said as words, apart from the letters
/// next to it.
fn numbers_in<R: Rules>(run: &str) -> String {
    if !run.contains(|c: char| c.is_ascii_digit()) {
        return run.to_string();
    }
    let dotted = run.chars().all(|c| c.is_ascii_digit() || c == '.')
        && run.matches('.').count() > 1
        && !is_number::<R>(run);
    if dotted && run.split('.').all(|p| !p.is_empty()) {
        let parts: Vec<String> = run.split('.').map(|p| R::number(p, None)).collect();
        return parts.join(&format!(" {} ", R::POINT));
    }
    if let Some((letter, digits)) = model_number(run) {
        let digits: Vec<String> = digits.chars().map(|d| R::number(&d.to_string(), None)).collect();
        return format!("{letter} {}", digits.join(" "));
    }
    let mut pieces: Vec<String> = Vec::new();
    let mut rest = run;
    while !rest.is_empty() {
        let n =
            if rest.starts_with(|c: char| c.is_ascii_digit()) { R::number_len(rest) } else { 0 };
        if n > 0 {
            pieces.push(R::number(&rest[..n], None));
            rest = &rest[n..];
        } else {
            let end = rest
                .char_indices()
                .skip(1)
                .find(|(_, c)| c.is_ascii_digit())
                .map_or(rest.len(), |(i, _)| i);
            pieces.push(rest[..end].to_string());
            rest = &rest[end..];
        }
    }
    pieces.join(" ")
}

/// A multiplier (`12x`): "twelve times".
fn multiplier<R: Rules>(t: &str) -> Option<String> {
    let num = t.strip_suffix(['x', '×']).filter(|n| is_number::<R>(n))?;
    Some(number_before::<R>(num, R::TIMES.gender, unit_words(&R::TIMES, num)))
}

/// True for a sign of maths alone (`=`, `+`): an `x` next to it is a variable (`3x = 6`).
fn is_maths_sign(t: &str) -> bool {
    !t.is_empty() && t.chars().all(|c| "=+-−*·×÷/<>≤≥≠±≈^".contains(c))
}

/// The letter and the three digits of the name of a model or a format (`H264`, `H.264`, `i386`):
/// the digits are said one by one. A version (`v120`) and a round number (`H100`) are not.
fn model_number(run: &str) -> Option<(char, &str)> {
    let letter =
        run.chars().next().filter(|c| c.is_ascii_alphabetic() && !matches!(c, 'v' | 'V'))?;
    let digits = run[1..].strip_prefix('.').unwrap_or(&run[1..]);
    let three = digits.len() == 3 && digits.chars().all(|c| c.is_ascii_digit());
    (three && !digits.ends_with("00")).then_some((letter, digits))
}

/// The rewrites of the forms of code and of the web: each gives the text with words in place of the
/// signs that are said, and a space in place of the signs that are not, or None.
fn rewrites<R: Rules>() -> [fn(&str) -> Option<String>; 5] {
    [web_address, flag::<R>, plus_plus::<R>, path, abbreviations]
}

/// A web address (`https://example.com/`) with no scheme, no last slash and no colon before its port.
fn web_address(t: &str) -> Option<String> {
    let (scheme, address) = t.split_once("://")?;
    let named = !scheme.is_empty() && scheme.chars().all(|c| c.is_ascii_alphabetic());
    (named && !address.is_empty()).then(|| address.trim_end_matches('/').replace(':', " "))
}

/// A flag of a command (`--watch`, `--port=8080`).
fn flag<R: Rules>(t: &str) -> Option<String> {
    let name = t.strip_prefix("--").filter(|n| n.starts_with(char::is_alphabetic))?;
    Some(format!("{0} {0} {1}", R::DASH, name.replace('=', " ")))
}

/// `++` after or before a name (`C++20`, `i++`).
fn plus_plus<R: Rules>(t: &str) -> Option<String> {
    t.contains("++").then(|| t.replace("++", &format!(" {0} {0} ", R::PLUS)))
}

/// A path of code (`Vec::new`), with the name of the standard library as an abbreviation.
fn path(t: &str) -> Option<String> {
    t.contains("::").then(|| t.replace("std::", "STD ").replace("::", " "))
}

/// Abbreviations with a slash between them (`TCP/IP`), and one with its number (`HTTP/2`).
fn abbreviations(t: &str) -> Option<String> {
    let (first, rest) = t.split_once('/')?;
    let capitals = |p: &str| !p.is_empty() && p.chars().all(char::is_uppercase);
    let number = first.len() > 1 && rest.starts_with(|c: char| c.is_ascii_digit());
    (capitals(first) && (number || rest.split('/').all(capitals))).then(|| t.replace('/', " "))
}

/// One token of the text, as words.
fn say<R: Rules>(t: &str) -> String {
    let (lead, core, trail) = marks(t);
    if let Some(words) = symbol::<R>(t) {
        return words.to_string();
    }
    if core.is_empty() {
        return t.to_string();
    }
    if let Some(rest) = trail.strip_prefix('!')
        && let Some(said) = R::factorial(core)
    {
        return format!("{lead}{said}{rest}");
    }
    if let Some(text) = rewrites::<R>().iter().find_map(|rewrite| rewrite(core)) {
        let said: Vec<String> = text.split_whitespace().map(say::<R>).collect();
        return format!("{lead}{}{trail}", said.join(" "));
    }
    let rules: [&dyn Fn(&str) -> Option<String>; 8] = [
        &|c| symbol::<R>(c).map(str::to_string),
        &|c| unit_alone::<R>(c).map(str::to_string),
        &number_and_unit::<R>,
        &R::letter_amount,
        &R::rule,
        &extension::<R>,
        &|c| is_file_name(&c.split('.').collect::<Vec<_>>()).then(|| say_part::<R>(c)),
        &|c| is_number::<R>(c).then(|| R::number(c, None)),
    ];
    if let Some(said) = rules.iter().find_map(|rule| rule(core)) {
        return format!("{lead}{said}{trail}");
    }
    let said = superscripts::<R>(core).split_whitespace().map(say_part::<R>).collect::<Vec<_>>();
    format!("{lead}{}{trail}", said.join(" "))
}

/// `t` with no "~" before its number or its amount (`~5ms`, `(~$5`), or None.
fn exact<R: Rules>(t: &str) -> Option<String> {
    let (lead, _, _) = marks(t);
    let rest = t[lead.len()..].strip_prefix('~')?;
    let number = rest.starts_with(|c: char| c.is_ascii_digit())
        || R::MONEY.iter().any(|money| rest.starts_with(money.sign));
    number.then(|| format!("{lead}{rest}"))
}

/// The words of each written word of a cue, with the rules of `R`.
fn say_all<R: Rules>(words: &[&str]) -> Vec<String> {
    let exact: Vec<Option<String>> = words.iter().map(|w| exact::<R>(w)).collect();
    let numbers: Vec<&str> =
        words.iter().zip(&exact).map(|(w, e)| e.as_deref().unwrap_or(w)).collect();
    let mut out = say_numbers::<R>(&numbers);
    for i in (0..words.len()).filter(|&i| exact[i].is_some()) {
        // The sign of an amount has no words (`~R$ 20`): they are at its number.
        if let Some(said) = out[i..].iter_mut().find(|w| !w.is_empty()) {
            let (lead, _, _) = marks(said);
            said.insert_str(lead.len(), &format!("{} ", R::ABOUT));
        }
    }
    out
}

/// The words of each written word of a cue with no "~" before its numbers.
fn say_numbers<R: Rules>(words: &[&str]) -> Vec<String> {
    let mut out: Vec<String> = words.iter().map(|w| w.to_string()).collect();
    let mut i = 0;
    while i < words.len() {
        let t = words[i];
        if has_inline_form(t) {
            i += 1;
            continue;
        }
        if let Some(taken) = amount::<R>(words, i, &mut out) {
            i += taken;
            continue;
        }
        let (lead, core, trail) = marks(t);
        // A number and its unit in the next word (`50 ms`, `1 h`): the number in the gender of
        // the unit, and the unit as words.
        let next = words.get(i + 1).filter(|n| !has_inline_form(n)).map(|n| marks(n));
        let unit = next
            .filter(|(nlead, _, _)| trail.is_empty() && nlead.is_empty() && is_number::<R>(core))
            .and_then(|(_, ncore, ntrail)| unit::<R>(ncore).map(|u| (u, ntrail)));
        if let Some((unit, ntrail)) = unit {
            let words = unit_words(unit, core);
            let said = number_before::<R>(core, unit.gender, words);
            let number = said.strip_suffix(words).unwrap_or(&said).trim_end();
            out[i] = format!("{lead}{number}");
            out[i + 1] = format!("{words}{ntrail}");
            i += 2;
            continue;
        }
        let maths = (i > 0 && is_maths_sign(words[i - 1]))
            || words.get(i + 1).is_some_and(|n| is_maths_sign(n));
        out[i] = match multiplier::<R>(core).filter(|_| !maths) {
            Some(said) => format!("{lead}{said}{trail}"),
            None => say::<R>(t),
        };
        i += 1;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::{Language, has_inline_form, marks, spoken};

    #[test]
    fn a_word_in_the_inline_form_stays_as_it_is() {
        for language in [Language::English, Language::Portuguese, Language::Spanish] {
            assert_eq!(spoken(&["[GB](/ɡˈɪɡə/)", "4"], language)[0], "[GB](/ɡˈɪɡə/)");
        }
        assert!(has_inline_form("([GB](/a b/)),"));
        assert!(!has_inline_form("[a] b"));
    }

    #[test]
    fn marks_are_around_the_middle() {
        assert_eq!(marks("(f(x))."), ("(", "f(x)", ")."));
        assert_eq!(marks("a[0],"), ("", "a[0]", ","));
        assert_eq!(marks("GB]…"), ("", "GB", "]…"));
        assert_eq!(marks("(9.5%!\""), ("(", "9.5%", "!\""));
        assert_eq!(marks("n!"), ("", "n", "!"));
    }

    #[test]
    fn the_forms_of_code_and_of_the_web_are_said_as_words() {
        let (en, pt, es) = (Language::English, Language::Portuguese, Language::Spanish);
        for (language, text, said) in [
            (en, "12x faster", "twelve times faster"),
            (en, "from 1x to 1.5x.", "from one time to one point five times."),
            (en, "3x = 6, y = 2x and f(2x)", "three x equals six, y equals two x and f of two x"),
            (pt, "2x mais", "duas vezes mais"),
            (es, "21x más", "veintiuna veces más"),
            (en, "https://example.com.", "example dot com."),
            (en, "(http://localhost:3000/)", "(localhost three thousand)"),
            (pt, "https://example.com/a", "example ponto com/a"),
            (es, "https://example.com", "example punto com"),
            (en, "H264, H.265 or i386", "H two six four, H two six five or i three eight six"),
            (en, "H100 and v120", "H one hundred and v one hundred twenty"),
            (pt, "H264", "H dois seis quatro"),
            (es, "H264", "H dos seis cuatro"),
            (en, "C++20, C++ and i++", "C plus plus twenty, C plus plus and i plus plus"),
            (pt, "C++20", "C mais mais vinte"),
            (es, "C++", "C más más"),
            (en, "~5ms", "about five milliseconds"),
            (en, "(~$5) or ~3 GB", "(about five dollars) or about three gigabytes"),
            (en, "~/src", "~/src"),
            (pt, "~R$ 20", "cerca de vinte reais"),
            (es, "~5ms", "cerca de cinco milisegundos"),
            (en, "5-10ms/frame", "five-ten milliseconds/frame"),
            (en, "TCP/IP, HTTP/2", "TCP IP, HTTP two"),
            (en, "src/main and N/2", "src/main and N/two"),
            (pt, "TCP/IP", "TCP IP"),
            (en, "--watch", "dash dash watch"),
            (en, "--dry-run --port=8080", "dash dash dry-run dash dash port eighty eighty"),
            (pt, "--watch", "traço traço watch"),
            (es, "--watch", "guion guion watch"),
            (en, "std::vec, Vec::new()", "STD vec, Vec new()"),
            (es, "std::vec", "STD vec"),
        ] {
            let words: Vec<&str> = text.split(' ').collect();
            let words: Vec<String> =
                spoken(&words, language).into_iter().filter(|w| !w.is_empty()).collect();
            assert_eq!(words.join(" "), said, "{text}");
        }
    }

    #[test]
    fn each_end_mark_gives_the_same_words() {
        let say = |text: &str, language| {
            let words: Vec<&str> = text.split(' ').collect();
            spoken(&words, language)
                .into_iter()
                .filter(|w| !w.is_empty())
                .collect::<Vec<_>>()
                .join(" ")
        };
        for (language, text, said) in [
            (Language::English, "$20", "twenty dollars"),
            (Language::English, "3.5 GB", "three point five gigabytes"),
            (Language::English, "5 s", "five seconds"),
            (Language::English, "9.5%", "nine point five percent"),
            (Language::English, "3:00", "three o'clock"),
            (Language::Portuguese, "R$ 20", "vinte reais"),
            (Language::Portuguese, "3,5 GB", "três vírgula cinco gigabytes"),
            (Language::Portuguese, "9,5%", "nove vírgula cinco por cento"),
            (Language::Portuguese, "3:00", "três horas"),
            (Language::Spanish, "US$ 20", "veinte dólares"),
            (Language::Spanish, "3,5 GB", "tres coma cinco gigabytes"),
            (Language::Spanish, "9,5%", "nueve coma cinco por ciento"),
            (Language::Spanish, "3:00", "tres horas"),
        ] {
            for end in [".", "?", "!", "…", "...", "?!", "!\"", ".)"] {
                assert_eq!(say(&format!("{text}{end}"), language), format!("{said}{end}"));
            }
        }
    }
}
