//! The camera mode of a chapter (#762): the header requires one, and the checks of the order pass
//! use the last picture of the chapter, with the camera at its most.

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

/// The codes of the findings of the order pass of chapter `chapter` in mode `camera`, with a
/// docked heading at the top left and the objects `shown` in one move.
fn findings_in(chapter: usize, camera: &str, shown: &[Mob]) -> Vec<String> {
    let mut s = Chapter::order_pass(chapter, 3);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera });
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

/// [`findings_in`] chapter 1.
fn findings(camera: &str, shown: &[Mob]) -> Vec<String> {
    findings_in(1, camera, shown)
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
    assert!(codes.contains(&"layout-camera-frame".to_string()), "{codes:?}");
    assert!(codes.contains(&"layout-camera-chrome".to_string()), "{codes:?}");
    // With no camera, the same picture has no finding.
    let codes = findings("off", &[at_the_edge(), under_the_heading()]);
    assert!(codes.is_empty(), "{codes:?}");
}

#[test]
fn content_in_the_middle_is_no_finding() {
    let middle = label("middle");
    for camera in ["push-in", "drift", "breathe", "off"] {
        assert!(findings(camera, std::slice::from_ref(&middle)).is_empty(), "{camera}");
    }
}

#[test]
fn drift_checks_both_sides() {
    let edge = label("edge");
    let width = edge.width();
    // The left edge at x = -7.0: the sway to the left pushes it out.
    let left = edge.move_to([-7.0 + width / 2.0, 0.0]);
    assert!(findings_in(2, "drift", &[left]).contains(&"layout-camera-frame".to_string()));
}

#[test]
fn the_check_uses_the_last_picture_of_the_chapter() {
    // A label at the edge that a later move takes away is not on the last picture.
    let mut s = Chapter::order_pass(1, 2);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "push-in" });
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    let edge = at_the_edge();
    s.play(&here!(), fade_in(&edge)).unwrap();
    s.say(&here!(), "It goes.").unwrap();
    s.show(&here!(), "it goes", Some("25%")).unwrap();
    s.play(&here!(), aula_core::anim::fade_out(&edge)).unwrap();
    s.finish().unwrap();
    let codes: Vec<_> = s.report().iter().filter_map(|d| d.code.clone()).collect();
    assert!(!codes.contains(&"layout-camera-frame".to_string()), "{codes:?}");
}

/// The problems of the text pass of a chapter with camera mode `camera`.
fn problems(camera: Option<&str>) -> Vec<(String, String)> {
    let mut s = Chapter::text_pass(1, 2);
    s.header_parts(&here!(), &[SayPart::Text("A heading".into())], "a sheet", camera);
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
fn a_chapter_needs_a_camera_mode_and_the_error_lists_the_modes() {
    let none = problems(None);
    assert_eq!(none.len(), 1);
    assert_eq!(none[0].0, "chapter-no-camera");
    for name in ["push-in", "drift", "breathe", "off"] {
        assert!(none[0].1.contains(name), "{}", none[0].1);
    }
    let bad = problems(Some("zoom"));
    assert_eq!(bad[0].0, "chapter-bad-camera");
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

/// The keys of the camera of chapter `chapter` in mode `camera`, with two moves (the render
/// pass), and the number of frames of the chapter.
fn render(chapter: usize, camera: &str) -> (Vec<aula_engine::camera::Key>, i64) {
    let keys = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let sink = Box::new(Keys(keys.clone()));
    let options = aula_engine::Options { lint: false };
    let mut s =
        Chapter::new(&narration(), chapter, 3, aula_core::color::BLACK, options, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera });
    s.paragraph_with_lead(&here!(), vec![], 0.5).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("one"))).unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.show(&here!(), "a second label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("two"))).unwrap();
    s.finish().unwrap();
    let frames = (s.chapter_seconds() * 60.0).round() as i64;
    (keys.take(), frames)
}

#[test]
fn the_camera_pulses_with_the_keys_of_its_mode_for_the_whole_chapter() {
    use aula_engine::camera::{CameraMode, View, keys as mode_keys};
    for name in ["push-in", "drift", "breathe"] {
        let (keys, frames) = render(1, name);
        // The keys of the mode for the length of the chapter: the moves add no key.
        assert_eq!(keys, mode_keys(CameraMode::named(name).unwrap(), frames, 60.0), "{name}");
        assert_eq!((keys[0].frame, keys[0].view), (0, View::default()), "{name}");
        assert!(keys[keys.len() - 1].frame >= frames, "{name}");
    }
    // Each chapter starts at rest with the same keys, and on each run.
    assert_eq!(render(1, "drift").0, render(2, "drift").0);
    assert!(render(1, "off").0.is_empty());
}
