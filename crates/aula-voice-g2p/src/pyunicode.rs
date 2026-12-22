//! The Unicode rules of Python 3.12's `str`, which spaCy uses: the tables come from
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

/// `s.isspace()`.
pub fn is_space(s: &str) -> bool {
    !s.is_empty() && s.chars().all(char_is_space)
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

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn python_rules() {
        assert!(char_is_alpha('é') && !char_is_alpha('1'));
        assert!(char_is_digit('²') && !char_is_digit('½'));
        assert_eq!(lower("ÀB"), "àb");
        assert_eq!(lower("ΟΔΟΣ ΣΑ Σ"), "οδος σα σ");
        assert_eq!(lower("\u{10d64}Σ"), "\u{10d64}σ");
    }
}
