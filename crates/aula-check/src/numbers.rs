//! Lengths of time, as the texts of the commands print them.

/// A length for a person: `12.4 s`, or `4 min 12 s` from a minute.
pub fn duration_text(seconds: f64) -> String {
    if seconds < 60.0 {
        return format!("{seconds:.1} s");
    }
    let whole = seconds.round() as u64;
    format!("{} min {} s", whole / 60, whole % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_length_from_a_minute_is_in_whole_seconds() {
        assert_eq!(duration_text(12.44), "12.4 s");
        assert_eq!(duration_text(252.0), "4 min 12 s");
        assert_eq!(duration_text(119.6), "2 min 0 s");
    }
}
