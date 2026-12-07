//! The hold mode of a chapter (#762): the header requires one, and the checks of the order pass
//! use the most zoomed frame of the mode.

use aula_core::Mob;
use aula_core::anim::fade_in;
use aula_core::color::WHITE;
use aula_core::text::text;
use aula_engine::{Chapter, Header, SayPart};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE, false)
}

/// The codes of the findings of the order pass of a chapter in mode `hold`, with a docked
/// heading at the top left and the objects `shown` in one move.
fn findings(hold: &str, shown: &[Mob]) -> Vec<String> {
    let mut s = Chapter::order_pass(1, 2);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", hold });
    let heading = label("A heading").move_to([-5.0, 3.5]);
    s.set_chrome(vec![heading.clone()]);
    s.play(&here!(), fade_in(&heading)).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "the labels fade in", Some("25%")).unwrap();
    let fades: Vec<_> = shown.iter().map(fade_in).collect();
    s.play(&here!(), fades).unwrap();
    s.finish().unwrap();
    s.report().iter().filter_map(|d| d.code.clone()).collect()
}

/// A label whose right edge is at x = 7.0: in the frame of the checks (7.05), and out of it
/// when the content is 4 % larger.
fn at_the_edge() -> Mob {
    let edge = label("edge");
    let width = edge.width();
    edge.move_to([7.0 - width / 2.0, 0.0])
}

/// A label just below the docked heading: clear of it, and under it when the content is 4 %
/// larger (the content grows from the centre of the frame, so a label at the top goes up).
fn under_the_heading() -> Mob {
    let heading = label("A heading").move_to([-5.0, 3.5]);
    let bottom = heading.get_bottom()[1];
    let below = label("below");
    let height = below.height();
    below.move_to([-5.0, bottom - 0.08 - height / 2.0])
}

#[test]
fn push_in_finds_content_that_it_pushes_out_of_the_frame_or_under_the_heading() {
    let codes = findings("push-in", &[at_the_edge(), under_the_heading()]);
    assert!(codes.contains(&"layout-hold-frame".to_string()), "{codes:?}");
    assert!(codes.contains(&"layout-hold-chrome".to_string()), "{codes:?}");
    // With no camera, the same picture has no finding.
    let codes = findings("off", &[at_the_edge(), under_the_heading()]);
    assert!(codes.is_empty(), "{codes:?}");
}

#[test]
fn content_in_the_middle_is_no_finding() {
    let middle = label("middle");
    for hold in ["push-in", "drift", "breathe", "off"] {
        assert!(findings(hold, std::slice::from_ref(&middle)).is_empty(), "{hold}");
    }
}

#[test]
fn drift_checks_both_sides() {
    let edge = label("edge");
    let width = edge.width();
    // The left edge at x = -7.0: the drift to the left pushes it out.
    let left = edge.move_to([-7.0 + width / 2.0, 0.0]);
    assert!(findings("drift", &[left]).contains(&"layout-hold-frame".to_string()));
}

/// The problems of the text pass of a chapter with hold mode `hold`.
fn problems(hold: Option<&str>) -> Vec<(String, String)> {
    let mut s = Chapter::text_pass(1, 2);
    s.header_parts(&here!(), &[SayPart::Text("A heading".into())], "a sheet", hold);
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.open(&here!(), "a line", Some("25%")).unwrap();
    s.finish().unwrap();
    s.problems()
        .iter()
        .map(|d| (d.code.clone().unwrap_or_default(), d.hint.clone().unwrap_or_default()))
        .collect()
}

#[test]
fn a_chapter_needs_a_hold_mode_and_the_error_lists_the_modes() {
    let none = problems(None);
    assert_eq!(none.len(), 1);
    assert_eq!(none[0].0, "chapter-no-hold");
    for name in ["push-in", "drift", "breathe", "off"] {
        assert!(none[0].1.contains(name), "{}", none[0].1);
    }
    let bad = problems(Some("zoom"));
    assert_eq!(bad[0].0, "chapter-bad-hold");
    assert!(problems(Some("breathe")).is_empty());
}

/// Keeps the keys of the camera that the chapter gives.
struct Keys(std::rc::Rc<std::cell::RefCell<Vec<aula_engine::camera::Key>>>);
impl aula_engine::FrameSink for Keys {
    fn frame(&mut self, _: &[Mob], _: Option<i64>, _: &std::collections::HashSet<usize>) {}
    fn camera(&mut self, keys: &[aula_engine::camera::Key]) {
        *self.0.borrow_mut() = keys.to_vec();
    }
}

/// A heading cue (2 s) and one paragraph cue of two says at 24 kHz, 10 s in all: the first
/// word is frame 130 and the first word of the second say is frame 355.
fn narration() -> aula_engine::Narration {
    use aula_engine::narration::{Cue, Word};
    let text = "A line ends there. It then restarts.";
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_engine::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        text: text.into(),
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    aula_engine::Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue(text, 48000, 52000, 232000, words),
        ],
    }
}

#[test]
fn a_hold_ends_where_the_next_move_really_starts_with_its_lead() {
    let keys = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let sink = Box::new(Keys(keys.clone()));
    let options = aula_engine::Options { lint: false };
    let mut s = Chapter::new(&narration(), 1, 2, aula_core::color::BLACK, options, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", hold: "push-in" });
    s.paragraph_with_lead(&here!(), vec![], 0.5).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("one"))).unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.show(&here!(), "a second label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("two"))).unwrap();
    s.finish().unwrap();
    let second = s.move_starts()[1];
    // The second move starts 30 frames (the lead) before its words.
    assert_eq!(second, 355 - 30);
    let keys = keys.borrow();
    // The camera pushes in up to the led start of the second move, and goes back from there.
    let at = keys.iter().position(|k| k.frame == second).expect("a key at the led start");
    assert!(keys[at].view.zoom > 0.0);
    assert_eq!(keys[at - 1].view.zoom, 0.0);
    assert_eq!(keys[at + 1].view.zoom, 0.0);
}
