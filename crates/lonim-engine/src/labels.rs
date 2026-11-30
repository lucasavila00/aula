//! Label rules shared with the storyboard check (`words`, `echoes`), and the number and
//! string formatting of audit messages.

/// Most words in a label.
pub const MAX_LABEL_WORDS: usize = 3;
/// Consecutive narration words that make a label an echo.
pub const ECHO_WORDS: usize = 3;

/// Lower-case tokens `[a-z0-9$%]+` (storyboard `words`).
pub fn words(text: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut current = String::new();
    for c in text.to_lowercase().chars() {
        if c.is_ascii_lowercase() || c.is_ascii_digit() || c == '$' || c == '%' {
            current.push(c);
        } else if !current.is_empty() {
            out.push(std::mem::take(&mut current));
        }
    }
    if !current.is_empty() {
        out.push(current);
    }
    out
}

/// True if the label repeats [`ECHO_WORDS`]+ consecutive words of the narration.
pub fn echoes(label: &str, narration: &str) -> bool {
    let tokens = words(label);
    let spoken = words(narration).join(" ");
    tokens.len() >= ECHO_WORDS
        && (0..=tokens.len() - ECHO_WORDS)
            .any(|i| spoken.contains(&tokens[i..i + ECHO_WORDS].join(" ")))
}

/// Python's `repr` of a string.
pub fn py_repr(s: &str) -> String {
    let quote = if s.contains('\'') && !s.contains('"') { '"' } else { '\'' };
    let mut out = String::new();
    out.push(quote);
    for c in s.chars() {
        match c {
            '\\' => out.push_str("\\\\"),
            '\n' => out.push_str("\\n"),
            '\t' => out.push_str("\\t"),
            c if c == quote => {
                out.push('\\');
                out.push(c);
            }
            c => out.push(c),
        }
    }
    out.push(quote);
    out
}

/// Python's `str` of a float (`0.7`, `1.0`, `1.25`).
pub fn py_float(x: f64) -> String {
    if x.fract() == 0.0 && x.abs() < 1e16 { format!("{x:.1}") } else { format!("{x}") }
}

/// Python's `round(x, digits)` (ties to even, as Python rounds).
pub fn py_round(x: f64, digits: i32) -> f64 {
    let k = 10f64.powi(digits);
    (x * k).round_ties_even() / k
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rules() {
        assert_eq!(words("Bank's $5 cash"), vec!["bank", "s", "$5", "cash"]);
        assert!(echoes("it owes deposits", "On the other side, it owes deposits."));
        assert!(!echoes("deposits", "it owes deposits"));
        assert_eq!(py_repr("it's"), "\"it's\"");
        assert_eq!(py_repr("loans"), "'loans'");
        assert_eq!(py_float(1.0), "1.0");
        assert_eq!(py_float(0.75), "0.75");
        assert_eq!(py_round(2.675, 1), 2.7);
    }
}
