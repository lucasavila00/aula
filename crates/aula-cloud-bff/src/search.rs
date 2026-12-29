//! The search of a list that has pages. The SQL function `has_words` compares the words with the texts of a row.

/// The words of the text of a search: each group of letters and digits. No text has none, and then each row matches.
pub fn words_of(search: Option<&str>) -> Vec<String> {
    // A letter and its accent can be two characters.
    let of_word = |c: char| c.is_alphanumeric() || ('\u{300}'..='\u{36f}').contains(&c);
    let words = search.unwrap_or_default().split(|c| !of_word(c));
    words.filter(|word| !word.is_empty()).map(str::to_owned).collect()
}
