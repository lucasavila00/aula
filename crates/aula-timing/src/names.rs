//! The names that come from a line of a chapter.

/// The name of the line `line` of a chapter: `L0131`. The still of a move and the sound of a sentence have it.
pub fn line_name(line: u32) -> String {
    format!("L{line:04}")
}

/// The name of the `embed` at the line `line` of a chapter: `E0020`. Its still has it.
pub fn embed_name(line: u32) -> String {
    format!("E{line:04}")
}
