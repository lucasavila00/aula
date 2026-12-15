//! The camera mode of a chapter (#762): the header requires one, and the facts of the stage give
//! the safe area (#775), so the mode never changes them.

use aula_mobject::Mob;
use aula_mobject::anim::fade_in;
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_stage::{Chapter, Header, SayPart};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

#[test]
fn the_facts_of_the_stage_do_not_depend_on_the_mode() {
    let facts = |camera: &str| {
        let mut s = Chapter::order_pass(1, 3, BLACK);
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.show(&here!(), "a label fades in", Some("25%")).unwrap();
        s.play(&here!(), fade_in(&label("note").move_to([6.5, -2.5]))).unwrap();
        let f = s.stage_facts();
        (f.margin, f.safe_area, f.texts[0].object.bounds)
    };
    let off = facts("off");
    assert_eq!(off.0, aula_stage::camera::safe_area().margin);
    for camera in ["push-in", "drift", "breathe"] {
        assert_eq!(facts(camera), off, "{camera}");
    }
}

#[test]
fn the_notice_band_is_a_fact_of_a_video_with_a_notice() {
    let band = |height: f64| {
        aula_mobject::set_notice_band(height);
        let mut s = Chapter::order_pass(1, 3, BLACK);
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
        s.play(&here!(), fade_in(&label("note"))).unwrap();
        let notice = s.stage_facts().notice_band;
        aula_mobject::set_notice_band(0.0);
        notice
    };
    assert_eq!(band(0.0), None);
    let notice = band(0.4).expect("a notice band");
    assert_eq!(notice.high[1], 0.4 - aula_mobject::FRAME_HEIGHT / 2.0);
    assert_eq!(notice.low[1], -aula_mobject::FRAME_HEIGHT / 2.0);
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
struct Keys(std::rc::Rc<std::cell::RefCell<Vec<aula_stage::camera::Key>>>);
impl aula_stage::FrameSink for Keys {
    fn frame(&mut self, _: &[Mob], _: Option<i64>, _: &std::collections::HashSet<usize>) {}
    fn camera(&mut self, keys: &[aula_stage::camera::Key]) {
        *self.0.borrow_mut() = keys.to_vec();
    }
}

/// A heading cue (2 s) and one paragraph cue of two says at 24 kHz, 10 s in all: the first
/// word is frame 130 and the first word of the second say is frame 355.
fn narration() -> aula_stage::Narration {
    use aula_stage::narration::{Cue, Word};
    let text = "A line ends there. It then restarts.";
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_stage::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    aula_stage::Narration {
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
fn render(chapter: usize, camera: &str) -> (Vec<aula_stage::camera::Key>, i64) {
    let keys = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let sink = Box::new(Keys(keys.clone()));
    let options = aula_stage::Options { lint: false };
    let mut s =
        Chapter::new(&narration(), chapter, 3, aula_mobject::color::BLACK, options, Some(sink));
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
    use aula_stage::camera::{CameraMode, View, keys as mode_keys};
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
