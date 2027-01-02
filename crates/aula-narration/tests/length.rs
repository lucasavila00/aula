//! The limit of the length of a narration.

use aula_contract::NarrationLanguage;
use aula_narration::script::VideoText;
use serde_json::{Value, json};

/// A video with two chapters, each a paragraph with `count` times the `say` `text`, and pauses of 1 second.
fn video(text: &str, count: usize) -> VideoText {
    let place = json!({ "file": "a.ts", "line": 1, "col": 1 });
    let parts = |text: &str| json!([{ "text": text }]);
    let says: Vec<Value> = vec![json!({ "place": place, "parts": parts(text) }); count];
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
    // A short sentence is 1 second, and the pause after it is 1 second.
    let check = |count| video("It is.", count).check_length(NarrationLanguage::En);
    assert_eq!(check(870), Ok(()));
    let error = check(880).expect_err("it is too long");
    assert_eq!(error.code.as_deref(), Some("narration-too-long"));
    assert_eq!(
        error.message,
        "the narration of this video is about 1 h 0 min 24 s; the limit is 1 h 0 min 0 s"
    );
    assert!(error.hint.is_none() && error.location.is_none());
    let error = check(10_000).expect_err("it is too long");
    assert_eq!(
        error.message,
        "the narration of this video is about 11 h 25 min 40 s; the limit is 1 h 0 min 0 s"
    );
}
