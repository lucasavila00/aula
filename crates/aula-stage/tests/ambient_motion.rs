//! The ambient motion of a chapter (#762): the header requires one, and the facts of the stage give
//! the safe area (#775), so it never changes them.

use aula_mobject::Mob;
use aula_mobject::anim::fade_in;
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_stage::{Chapter, Header};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Location::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

#[test]
fn the_facts_of_the_stage_do_not_depend_on_the_ambient_motion() {
    let facts = |ambient_motion: &str| {
        let mut s = Chapter::order_pass(1, 3, BLACK);
        s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion });
        s.paragraph(&here!(), vec![]).unwrap();
        s.say(&here!(), "A line ends there.").unwrap();
        s.show(&here!(), "a label fades in", Some("25%")).unwrap();
        s.play(&here!(), fade_in(&label("note").move_to([6.5, -2.5]))).unwrap();
        let f = s.stage_facts();
        (f.margin, f.safe_area, f.texts[0].object.bounds)
    };
    let off = facts("off");
    assert_eq!(off.0, aula_stage::ambient_motion::SAFE_AREA.margin);
    for ambient_motion in ["breathe", "drift"] {
        assert_eq!(facts(ambient_motion), off, "{ambient_motion}");
    }
}

/// Keeps the keys of the ambient motion that the chapter gives.
struct Keys(std::rc::Rc<std::cell::RefCell<Vec<aula_stage::ambient_motion::Key>>>);
impl aula_stage::FrameSink for Keys {
    fn frame(&mut self, _: &[Mob], _: Option<f64>) {}
    fn ambient_motion(&mut self, keys: &[aula_stage::ambient_motion::Key]) {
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

/// The keys of the ambient motion of chapter `chapter` with `ambient_motion`, with two moves (the render
/// pass), and the number of frames of the chapter.
fn render(chapter: usize, ambient_motion: &str) -> (Vec<aula_stage::ambient_motion::Key>, i64) {
    let keys = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let sink = Box::new(Keys(keys.clone()));
    let options = aula_stage::Options { lint: false };
    let mut s =
        Chapter::new(&narration(), chapter, 3, aula_mobject::color::BLACK, options, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion });
    s.paragraph_with_lead(&here!(), vec![], 0.5, None).unwrap();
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
fn the_ambient_motion_pulses_with_its_keys_for_the_whole_chapter() {
    use aula_stage::ambient_motion::{AmbientMotion, View, keys as keys_of};
    for name in ["breathe", "drift"] {
        let (keys, frames) = render(1, name);
        // The keys of the ambient motion for the length of the chapter: the moves add no key.
        assert_eq!(keys, keys_of(AmbientMotion::named(name).unwrap(), frames, 60.0), "{name}");
        assert_eq!((keys[0].frame, keys[0].view), (0, View::default()), "{name}");
        assert!(keys[keys.len() - 1].frame >= frames, "{name}");
    }
    // Each chapter starts at rest with the same keys, and on each run.
    assert_eq!(render(1, "drift").0, render(2, "drift").0);
    assert!(render(1, "off").0.is_empty());
}
