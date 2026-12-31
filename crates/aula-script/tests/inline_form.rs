//! aula-timing cuts the text of a chapter into words, and aula-spoken reads each word. The two find the inline form
//! (`[word](/sounds/)`) with code of their own, and this crate is the lowest one that has both.

#[test]
fn the_words_and_the_voices_find_the_same_inline_form() {
    for text in [
        "[aula](/ˈaʊlə/)",
        "[aula](/ˈaʊlə/)'s end",
        "[C++](/siː plʌs ˈplʌs/), and more",
        "[](//)",
        "[a](/b/)[c](/d e/) f",
        "[a b](/c/)",
        "[a](/b/",
        "[a](/b/ )",
        "[a](b)",
        "[a]",
        "[[a](/b/)",
        "[a[b](/c d/) e",
        "é[a](/b c/)",
        "a/b (c/d)",
        "",
    ] {
        assert_eq!(
            aula_spoken::has_inline_form(text),
            aula_timing::has_inline_form(text),
            "{text:?}"
        );
        // The first word of a text that starts with the form has all of it, and its spaces.
        if let Some((_, _, length)) = aula_spoken::inline_form(text) {
            assert!(aula_timing::words(text)[0].starts_with(&text[..length]), "{text:?}");
        }
    }
}
