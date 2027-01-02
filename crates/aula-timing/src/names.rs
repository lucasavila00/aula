//! The texts that name a line of a chapter and a length of time.

/// The name of the line `line` of a chapter: `L0131`. The still of a move and the sound of a sentence have it.
pub fn line_name(line: u32) -> String {
    format!("L{line:04}")
}

/// The name of the `embed` at the line `line` of a chapter: `E0020`. Its still has it.
pub fn embed_name(line: u32) -> String {
    format!("E{line:04}")
}

/// A length for a person: `12.4 s` with `digits` digits after the point, or `4 min 12 s` from a minute.
pub fn duration_text(seconds: f64, digits: usize) -> String {
    if seconds < 60.0 {
        return format!("{seconds:.digits$} s");
    }
    let whole = seconds.round() as u64;
    format!("{} min {} s", whole / 60, whole % 60)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_length_from_a_minute_is_in_whole_seconds() {
        assert_eq!(duration_text(12.44, 1), "12.4 s");
        assert_eq!(duration_text(45.0, 0), "45 s");
        assert_eq!(duration_text(252.0, 1), "4 min 12 s");
        assert_eq!(duration_text(119.6, 1), "2 min 0 s");
    }
}
