//! The form of a name.

/// `text` as one line: a line end becomes a space. The name of an organization, a project or a draft is one line, and so is each
/// value in the message of a version.
#[must_use]
pub fn one_line(text: &str) -> String {
    text.split(['\r', '\n'])
        .map(str::trim)
        .filter(|line| !line.is_empty())
        .collect::<Vec<_>>()
        .join(" ")
}
