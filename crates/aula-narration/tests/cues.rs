//! The cues of a script.

use aula_diagnostic::Location;
use aula_narration::script::Cue;
use aula_script::narration::Kind;

#[test]
fn a_cue_with_no_spoken_words_is_an_error_at_its_line() {
    let cue = |place: Option<Location>| Cue {
        text: "— !".into(),
        words: vec![],
        kind: Kind::Paragraph,
        place,
        pause: 0.0,
        plain: vec![],
        ipa: vec![],
        sentences: vec![],
        sentence_pause: 0.0,
        says: vec![],
    };
    let d = cue(Some(Location::new("videos/one.ts", 12, 5))).no_spoken(2);
    assert_eq!(d.message, "cannot narrate paragraph in chapter 2: \"— !\" has no spoken words");
    assert_eq!(d.code.as_deref(), Some("cue-no-spoken"));
    assert_eq!(d.hint.as_deref(), Some("give the paragraph words that the narrator can say"));
    assert_eq!(d.location, Some(Location::new("videos/one.ts", 12, 5)));
    assert!(cue(None).no_spoken(2).location.is_none());
}
