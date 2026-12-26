//! The cues of a script.

use aula_narration::script::{Cue, CueKind};

#[test]
fn a_cue_with_no_spoken_words_is_an_error_at_its_line() {
    let cue = |place: Option<&str>| Cue {
        text: "— !".into(),
        words: vec![],
        kind: CueKind::Paragraph,
        place: place.map(Into::into),
        pause: 0.0,
        plain: vec![],
        sentences: vec![],
        sentence_pause: 0.0,
    };
    let d = cue(Some("videos/one.ts:12")).no_spoken(2);
    assert_eq!(d.message, "cannot narrate paragraph in chapter 2: \"— !\" has no spoken words");
    assert_eq!(d.code.as_deref(), Some("cue-no-spoken"));
    assert_eq!(d.hint.as_deref(), Some("give the paragraph words that the narrator can say"));
    assert_eq!(
        d.location.as_ref().map(|l| (l.file.as_str(), l.line, l.col)),
        Some(("videos/one.ts", 12, 0))
    );
    assert!(cue(Some("12")).no_spoken(2).location.is_none());
    assert!(cue(None).no_spoken(2).location.is_none());
}
