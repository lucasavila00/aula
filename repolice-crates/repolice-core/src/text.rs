//! Quotes in texts. White space does not count.

/// The text of a file of the package, by its path from the folder of the package.
pub type ReadFile<'a> = &'a dyn Fn(&str) -> Result<String, String>;

pub(crate) fn check_filled(name: &str, text: &str) -> Result<(), String> {
    if text.trim().is_empty() { Err(format!("{name} is empty.")) } else { Ok(()) }
}

/// The line of `text` where the first `quote` starts.
pub(crate) fn line_of(name: &str, quote: &str, text: &str) -> Result<usize, String> {
    check_filled(name, quote)?;
    let start = squeeze(text)
        .find(&squeeze(quote))
        .ok_or(format!("{name} is not in its file. Copy the text exactly. You sent: {quote}"))?;
    let mut length = 0;
    let before = text.lines().take_while(|line| {
        length += squeeze(line).len();
        length <= start
    });
    Ok(before.count() + 1)
}

/// `text` with no white space.
pub(crate) fn squeeze(text: &str) -> String {
    text.split_whitespace().collect()
}
