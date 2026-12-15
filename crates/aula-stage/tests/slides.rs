//! The slide check of a paragraph (#1262): the last frame of a paragraph is its slide, so a
//! paragraph that ends with no object of the author on the stage (the chrome does not count)
//! is `slide-empty`. The theme's `page.slides` decides whether the finding shows; the engine
//! gives it and the caller drops it.

use aula_mobject::Mob;
use aula_mobject::anim::{fade_in, fade_out};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_stage::{Chapter, Header};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

/// The codes of the findings of a chapter of two paragraphs: the first shows `shown`, the
/// second fades it out when `clears` (else it holds the picture).
fn codes(shown: &[Mob], clears: bool) -> Vec<String> {
    let mut s = Chapter::order_pass(1, 2, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    let heading = label("A heading").move_to([-5.0, 3.5]);
    s.set_chrome(vec![heading.clone()]);
    s.play(&here!(), fade_in(&heading)).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A dot appears.").unwrap();
    s.show(&here!(), "the labels fade in", Some("25%")).unwrap();
    let fades: Vec<_> = shown.iter().map(fade_in).collect();
    s.play(&here!(), fades).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "The labels leave.").unwrap();
    s.show(&here!(), "the labels fade out", Some("25%")).unwrap();
    if clears {
        let fades: Vec<_> = shown.iter().map(fade_out).collect();
        s.play(&here!(), fades).unwrap();
    }
    s.finish().unwrap();
    s.report().iter().filter_map(|d| d.code.clone()).collect()
}

#[test]
fn a_paragraph_that_clears_its_picture_in_its_last_move_is_slide_empty() {
    let dot = label("dot");
    assert_eq!(codes(std::slice::from_ref(&dot), true), vec!["slide-empty".to_string()]);
    // The picture held to the end of the paragraph: no finding.
    assert!(codes(std::slice::from_ref(&dot), false).is_empty());
    // The chrome alone (the docked heading) is not a picture: with nothing shown, the
    // paragraph is empty.
    assert_eq!(codes(&[], false), vec!["slide-empty".to_string(), "slide-empty".to_string()]);
}
