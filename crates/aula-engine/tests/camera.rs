//! The camera mode of a chapter (#762): the header requires one, and the layout checks use the
//! safe area (#775), so the mode never changes them.

use aula_core::Mob;
use aula_core::anim::fade_in;
use aula_core::color::{BLACK, WHITE};
use aula_core::text::text;
use aula_engine::{Chapter, Header, SayPart};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

/// The codes of the findings of the order pass of chapter `chapter` in mode `camera`, with a
/// docked heading at the top left and the objects `shown` in one move.
fn findings_in(chapter: usize, camera: &str, shown: &[Mob]) -> Vec<String> {
    let mut s = Chapter::order_pass(chapter, 3, BLACK);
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

/// The edge of the safe area on the right (x) and at the top (y).
fn safe() -> [f64; 2] {
    aula_engine::camera::safe_area().half()
}

/// A label whose right edge is 0.02 units past the right edge of the safe area: in the frame,
/// out of the safe area.
fn past_the_edge() -> Mob {
    let edge = label("edge");
    let width = edge.width();
    edge.move_to([safe()[0] + 0.02 - width / 2.0, 0.0])
}

/// A label whose right edge is on the right edge of the safe area.
fn on_the_edge() -> Mob {
    let edge = label("edge");
    let width = edge.width();
    edge.move_to([safe()[0] - width / 2.0, 0.0])
}

/// A label below the docked heading, `gap` units under it.
fn under_the_heading(gap: f64) -> Mob {
    let heading = label("A heading").move_to([-5.0, 3.5]);
    let bottom = heading.get_bottom()[1];
    let below = label("below");
    let height = below.height();
    below.move_to([-5.0, bottom - gap - height / 2.0])
}

#[test]
fn content_out_of_the_safe_area_is_a_finding_with_every_mode() {
    let margin = aula_engine::camera::safe_area().margin[1];
    for camera in ["push-in", "drift", "breathe", "off"] {
        // In the frame, but past the edge of the safe area: `off` too.
        let codes = findings(camera, &[past_the_edge()]);
        assert_eq!(codes, vec!["layout-frame".to_string()], "{camera}");
        // Nearer to the docked heading than the margin.
        let codes = findings(camera, &[under_the_heading(margin - 0.02)]);
        assert_eq!(codes, vec!["layout-frame".to_string()], "{camera}");
        // In the safe area: no finding.
        let codes = findings(camera, &[on_the_edge(), under_the_heading(margin + 0.02)]);
        assert!(codes.is_empty(), "{camera}: {codes:?}");
    }
}

#[test]
fn content_in_the_notice_band_is_a_finding() {
    use aula_core::shapes::rectangle;
    let band = 0.4;
    let margin = aula_engine::camera::safe_area().margin[1];
    // The lowest place of the content: above the band by the margin.
    let lowest = band - aula_core::FRAME_HEIGHT / 2.0 + margin;
    let at = |bottom: f64| {
        let note = label("note");
        let height = note.height();
        note.move_to([0.0, bottom + height / 2.0])
    };
    // In the safe area of a video with no notice, but in the caption band: `caption-overlap` (#1356).
    assert_eq!(findings("off", &[at(lowest - 0.02)]), vec!["caption-overlap".to_string()]);
    aula_core::set_notice_band(band);
    for camera in ["push-in", "off"] {
        // In the notice band: only `notice-overlap`, not also `caption-overlap`.
        assert_eq!(findings(camera, &[at(lowest - 0.02)]), vec!["notice-overlap".to_string()]);
        // Above the notice band by the margin, but still in the caption band (y below −2).
        assert_eq!(
            findings(camera, &[at(lowest + 0.02)]),
            vec!["caption-overlap".to_string()],
            "{camera}"
        );
    }
    let low = rectangle(1.0, 1.0).move_to([0.0, lowest + 0.4]);
    assert_eq!(findings("off", &[low]), vec!["notice-overlap".to_string()]);
    // The notice of the video is chrome in the band: no finding.
    let mark = label("Confidential").move_to([-5.0, band / 2.0 - aula_core::FRAME_HEIGHT / 2.0]);
    let mut s = Chapter::order_pass(1, 3, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.set_chrome(vec![mark.clone()]);
    s.play(&here!(), fade_in(&mark)).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    // Above both bands: the chrome in the notice band is no finding, and neither is this content.
    s.play(&here!(), fade_in(&at(-1.9))).unwrap();
    s.finish().unwrap();
    aula_core::set_notice_band(0.0);
    assert!(s.report().is_empty(), "{:?}", s.report());
}

#[test]
fn content_in_the_caption_band_is_a_finding() {
    use aula_core::shapes::rectangle;
    // A text whose bottom is at `bottom`, in the middle of the frame.
    let at = |bottom: f64| {
        let note = label("note");
        let height = note.height();
        note.move_to([0.0, bottom + height / 2.0])
    };
    // Below y −2: `caption-overlap`, with the exact finding and hint (#1356).
    assert_eq!(findings("off", &[at(-2.02)]), vec!["caption-overlap".to_string()]);
    assert_eq!(findings("push-in", &[at(-2.02)]), vec!["caption-overlap".to_string()]);
    // Above y −2: no finding.
    assert!(findings("off", &[at(-1.98)]).is_empty());
    assert!(findings("off", &[at(-1.9)]).is_empty());
    // A shape in the band: no finding (a shape is no finding).
    let low = rectangle(1.0, 1.0).move_to([0.0, -2.4]);
    assert!(findings("off", &[low]).is_empty());
    // A text in the band but out of the safe area (past its right edge): only `layout-frame`.
    let edge = label("edge");
    let width = edge.width();
    let height = edge.height();
    let past = edge.move_to([safe()[0] + 0.02 - width / 2.0, -2.5 + height / 2.0]);
    assert_eq!(findings("off", &[past]), vec!["layout-frame".to_string()]);
    // The exact message and hint.
    let mut s = Chapter::order_pass(1, 3, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    let heading = label("A heading").move_to([-5.0, 3.5]);
    s.set_chrome(vec![heading.clone()]);
    s.play(&here!(), fade_in(&heading)).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "the labels fade in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&at(-2.02))).unwrap();
    s.finish().unwrap();
    let report = s.report();
    assert_eq!(report.len(), 1, "{report:?}");
    assert_eq!(report[0].code.as_deref(), Some("caption-overlap"));
    assert_eq!(report[0].severity, aula_engine::Severity::Warning);
    assert_eq!(report[0].message, "in the caption band: \"note\"");
    assert_eq!(
        report[0].hint.as_deref(),
        Some(
            "move it up: captions and the controls of a player cover the bottom quarter of the frame (y below −2), so a text stays above it"
        )
    );
    // Chrome text in the band: no `caption-overlap` (the chrome is not checked for the band).
    let mark = label("Confidential").move_to([-5.0, -3.5]);
    let mut s = Chapter::order_pass(1, 3, BLACK);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera: "off" });
    s.set_chrome(vec![mark.clone()]);
    s.play(&here!(), fade_in(&mark)).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&at(-1.9))).unwrap();
    s.finish().unwrap();
    assert!(s.report().is_empty(), "{:?}", s.report());
}

#[test]
fn a_shape_out_of_the_safe_area_is_a_finding() {
    use aula_core::shapes::rectangle;
    let x = safe()[0];
    // A box whose right edge is past the safe area, in the frame.
    let past = rectangle(1.0, 1.0).move_to([x - 0.4, 0.0]);
    assert_eq!(findings("off", &[past]), vec!["layout-frame".to_string()]);
    // A box out of the frame is not seen: no finding.
    let gone = rectangle(1.0, 1.0).move_to([9.0, 0.0]);
    assert!(findings("off", &[gone]).is_empty());
}

#[test]
fn the_choice_of_mode_never_changes_the_findings() {
    let middle = label("middle");
    let shown = [middle, past_the_edge(), on_the_edge(), under_the_heading(0.05)];
    for chapter in [1, 2] {
        let off = findings_in(chapter, "off", &shown);
        for camera in ["push-in", "drift", "breathe"] {
            assert_eq!(findings_in(chapter, camera, &shown), off, "{camera} in chapter {chapter}");
        }
    }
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
        sentences: vec![],
        text: text.into(),
        spoken: None,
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
