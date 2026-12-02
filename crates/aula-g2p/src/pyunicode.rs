//! The Unicode rules of Python 3.12's `str`, which misaki and spaCy use: the tables come from
//! Python itself (`tools/export_unicode.py`), so the port reads every character as Python does.

#[rustfmt::skip]
#[allow(clippy::all)]
mod tables {
    include!("pyunicode_tables.rs");
}

fn in_ranges(table: &[(u32, u32)], c: char) -> bool {
    let code = c as u32;
    table
        .binary_search_by(|&(start, end)| {
            if end < code {
                std::cmp::Ordering::Less
            } else if start > code {
                std::cmp::Ordering::Greater
            } else {
                std::cmp::Ordering::Equal
            }
        })
        .is_ok()
}

fn mapped(table: &'static [(u32, &'static str)], c: char) -> Option<&'static str> {
    table.binary_search_by_key(&(c as u32), |&(code, _)| code).ok().map(|i| table[i].1)
}

/// `c.isalpha()`.
pub fn char_is_alpha(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_alphabetic() } else { in_ranges(&tables::ALPHA, c) }
}
/// `c.isdigit()`.
pub fn char_is_digit(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_digit() } else { in_ranges(&tables::DIGIT, c) }
}
/// `c.isspace()`.
pub fn char_is_space(c: char) -> bool {
    in_ranges(&tables::SPACE, c)
}
/// `c.isupper()`.
pub fn char_is_upper(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_uppercase() } else { in_ranges(&tables::UPPER, c) }
}
/// `c.islower()`.
pub fn char_is_lower(c: char) -> bool {
    if c.is_ascii() { c.is_ascii_lowercase() } else { in_ranges(&tables::LOWER, c) }
}
fn char_is_title(c: char) -> bool {
    !c.is_ascii() && in_ranges(&tables::TITLE, c)
}

/// `s.isalpha()`.
pub fn is_alpha(s: &str) -> bool {
    !s.is_empty() && s.chars().all(char_is_alpha)
}
/// `s.isdigit()`.
pub fn is_digit(s: &str) -> bool {
    !s.is_empty() && s.chars().all(char_is_digit)
}
/// `s.isspace()`.
pub fn is_space(s: &str) -> bool {
    !s.is_empty() && s.chars().all(char_is_space)
}
/// `s.isupper()`: a cased character, and no lower or title case one.
pub fn is_upper(s: &str) -> bool {
    let mut cased = false;
    for c in s.chars() {
        if char_is_lower(c) || char_is_title(c) {
            return false;
        }
        cased |= char_is_upper(c);
    }
    cased
}
/// `s.islower()`.
pub fn is_lower(s: &str) -> bool {
    let mut cased = false;
    for c in s.chars() {
        if char_is_upper(c) || char_is_title(c) {
            return false;
        }
        cased |= char_is_lower(c);
    }
    cased
}

fn push_lower(out: &mut String, c: char) {
    if c.is_ascii() {
        out.push(c.to_ascii_lowercase());
    } else if let Some(m) = mapped(&tables::TO_LOWER, c) {
        out.push_str(m);
    } else {
        out.push(c);
    }
}
fn push_upper(out: &mut String, c: char) {
    if c.is_ascii() {
        out.push(c.to_ascii_uppercase());
    } else if let Some(m) = mapped(&tables::TO_UPPER, c) {
        out.push_str(m);
    } else {
        out.push(c);
    }
}

/// `s.lower()`.
pub fn lower(s: &str) -> String {
    if s.is_ascii() {
        return s.to_ascii_lowercase();
    }
    let chars: Vec<char> = s.chars().collect();
    let mut out = String::with_capacity(s.len());
    for (i, &c) in chars.iter().enumerate() {
        if c == '\u{3a3}' && final_sigma(&chars, i) {
            out.push('\u{3c2}');
        } else {
            push_lower(&mut out, c);
        }
    }
    out
}
/// Python's Final_Sigma: a cased letter before (case-ignorable ones skipped), and none after.
fn final_sigma(chars: &[char], i: usize) -> bool {
    let ignorable = |c: char| in_ranges(&tables::CASE_IGNORABLE, c);
    let cased = |c: char| in_ranges(&tables::CASED, c);
    let before = chars[..i].iter().rev().find(|&&c| !ignorable(c));
    if !before.is_some_and(|&c| cased(c)) {
        return false;
    }
    let after = chars[i + 1..].iter().find(|&&c| !ignorable(c));
    !after.is_some_and(|&c| cased(c))
}

/// `s.upper()`.
pub fn upper(s: &str) -> String {
    if s.is_ascii() {
        return s.to_ascii_uppercase();
    }
    let mut out = String::with_capacity(s.len());
    for c in s.chars() {
        push_upper(&mut out, c);
    }
    out
}
/// `s.capitalize()`: the first character in title case, the rest in lower case.
pub fn capitalize(s: &str) -> String {
    let mut chars = s.chars();
    let Some(first) = chars.next() else { return String::new() };
    let mut out = String::with_capacity(s.len());
    if let Some(m) = mapped(&tables::TO_TITLE, first) {
        out.push_str(m);
    } else {
        push_upper(&mut out, first);
    }
    out.push_str(&lower(chars.as_str()));
    out
}

/// The NFKC form of `c` when it is ASCII (`"ﬁ"` is `"fi"`), else none.
pub fn nfkc_ascii(c: char) -> Option<&'static str> {
    if c.is_ascii() { None } else { mapped(&tables::NFKC_ASCII, c) }
}
/// The value of a digit character (`c.isdigit()`), as a decimal string.
pub fn digit_value(c: char) -> Option<&'static str> {
    if c.is_ascii() { None } else { mapped(&tables::DIGIT_VALUE, c) }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_rules() {
        assert!(is_alpha("café") && !is_alpha("a1") && !is_alpha(""));
        assert!(is_digit("²3") && !is_digit("½"));
        assert!(is_upper("ABC1") && !is_upper("1") && !is_upper("Ab"));
        assert_eq!(lower("ÀB"), "àb");
        assert_eq!(lower("ΟΔΟΣ ΣΑ Σ"), "οδος σα σ");
        assert_eq!(lower("\u{10d64}Σ"), "\u{10d64}σ");
        assert_eq!(upper("straße"), "STRASSE");
        assert_eq!(capitalize("ǆemal"), "ǅemal");
        assert_eq!(nfkc_ascii('ﬁ'), Some("fi"));
        assert_eq!(digit_value('٣'), Some("3"));
    }
}
