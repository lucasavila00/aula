//! Numbers and lengths of time, as the texts of the commands print them.

use aula_mobject::geometry::js_number;

/// `x` with `digits` decimals, as JavaScript's `toFixed` writes it: a tie goes away from zero.
pub fn fixed(x: f64, digits: usize) -> String {
    if !x.is_finite() || x.abs() >= 1e21 {
        return js_number(x);
    }
    let a = x.abs();
    let sign = if x < 0.0 { "-" } else { "" };
    let long = format!("{:.*}", digits + 40, a);
    let dot = long.find('.').unwrap_or(long.len());
    let tail = &long[dot + 1 + digits..];
    let tie = tail.starts_with('5') && tail[1..].bytes().all(|b| b == b'0');
    if !tie {
        return format!("{sign}{a:.digits$}");
    }
    // A tie: the decimals up to `digits`, plus one in the last place.
    let mut kept: Vec<u8> = long[..dot + 1 + digits].bytes().filter(|&b| b != b'.').collect();
    let mut i = kept.len();
    loop {
        if i == 0 {
            kept.insert(0, b'1');
            break;
        }
        i -= 1;
        if kept[i] == b'9' {
            kept[i] = b'0';
        } else {
            kept[i] += 1;
            break;
        }
    }
    let digits_text = String::from_utf8(kept).unwrap_or_default();
    let whole = digits_text.len() - digits;
    if digits == 0 {
        format!("{sign}{digits_text}")
    } else {
        format!("{sign}{}.{}", &digits_text[..whole], &digits_text[whole..])
    }
}

/// A length for a person: `12.4 s`, or `4 min 12 s` from a minute.
pub fn duration_text(seconds: f64) -> String {
    if seconds < 60.0 {
        return format!("{} s", fixed(seconds, 1));
    }
    let whole = (seconds + 0.5).floor() as u64;
    format!("{} min {} s", whole / 60, whole % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn numbers_are_written_as_javascript_writes_them() {
        assert_eq!(fixed(0.25, 1), "0.3");
        assert_eq!(fixed(0.35, 1), "0.3");
        assert_eq!(fixed(12.25, 1), "12.3");
        assert_eq!(fixed(9.95, 1), "9.9");
        assert_eq!(fixed(99.5, 0), "100");
        assert_eq!(fixed(-0.04, 1), "-0.0");
        assert_eq!(duration_text(12.44), "12.4 s");
        assert_eq!(duration_text(252.0), "4 min 12 s");
        assert_eq!(duration_text(119.6), "2 min 0 s");
    }
}
