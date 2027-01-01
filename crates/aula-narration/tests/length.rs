//! The limit of the length of a narration.

use aula_contract::NarrationLanguage;
use aula_narration::script::VideoText;
use serde_json::{Value, json};

/// A video with two chapters, each a paragraph with `count` times the text `text`, and pauses of 1 second. `apart` is one `say` for
/// each of them.
fn video(text: &str, count: usize, apart: bool) -> VideoText {
    let place = json!({ "file": "a.ts", "line": 1, "col": 1 });
    let parts = |text: &str| json!([{ "text": text }]);
    let says: Vec<String> =
        if apart { vec![text.to_owned(); count] } else { vec![vec![text; count].join(" ")] };
    let says: Vec<Value> =
        says.iter().map(|text| json!({ "place": place, "parts": parts(text) })).collect();
    let chapter = json!({ "headingParts": parts("One"), "paragraphs": [{ "says": says }] });
    // The last chapter did not load.
    let empty = json!({ "headingParts": [], "paragraphs": [] });
    let text = json!({
        "title": { "place": place, "parts": parts("Long") },
        "lexicon": { "place": place, "entries": [] },
        "speakTitle": true,
        "speakHeadings": true,
        "paragraphPauseSeconds": 1.0,
        "sentencePauseSeconds": 1.0,
        "chapters": [chapter, chapter, empty],
    });
    serde_json::from_value(text).expect("a text")
}

#[test]
fn a_narration_is_at_most_1_hour() {
    for apart in [true, false] {
        // A short sentence is 1 second, and the pause after it is 1 second.
        let check = |count| video("It is.", count, apart).check_length(NarrationLanguage::En);
        assert_eq!(check(870), Ok(()));
        let error = check(880).expect_err("it is too long");
        assert_eq!(error.code.as_deref(), Some("narration-too-long"));
        assert_eq!(
            error.message,
            "the narration of this video is about 1 h 1 min; the limit is 1 hour"
        );
        assert!(error.hint.is_none() && error.location.is_none());
        let error = check(10_000).expect_err("it is too long");
        assert_eq!(
            error.message,
            "the narration of this video is about 11 h 26 min; the limit is 1 hour"
        );
    }
}
