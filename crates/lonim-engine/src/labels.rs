//! The number and string formatting of audit messages.

/// Python's `repr` of a string.
pub(crate) fn py_repr(s: &str) -> String {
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
pub(crate) fn py_float(x: f64) -> String {
    if x.fract() == 0.0 && x.abs() < 1e16 { format!("{x:.1}") } else { format!("{x}") }
}

/// Python's `round(x, digits)` (ties to even, as Python rounds).
pub(crate) fn py_round(x: f64, digits: i32) -> f64 {
    let k = 10f64.powi(digits);
    (x * k).round_ties_even() / k
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formatting() {
        assert_eq!(py_repr("it's"), "\"it's\"");
        assert_eq!(py_repr("label"), "'label'");
        assert_eq!(py_float(1.0), "1.0");
        assert_eq!(py_float(0.75), "0.75");
        assert_eq!(py_round(2.675, 1), 2.7);
    }
}
