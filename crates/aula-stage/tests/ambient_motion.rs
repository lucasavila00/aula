//! The ambient motion of a chapter (#762): the header requires one, and the facts of the stage give
//! the safe area (#775), so it never changes them.

#[macro_use]
mod support;

use aula_mobject::Mob;
use aula_mobject::anim::fade_in;
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_stage::Chapter;
use aula_stage::ambient_motion::AmbientView;
use aula_timing::SayPart;
use support::narration;

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

#[test]
fn the_facts_of_the_stage_do_not_depend_on_the_ambient_motion() {
    let facts = |ambient_motion: &str| {
        let mut s = Chapter::order_pass(1, 3, BLACK);
        s.header(&here!(), vec![SayPart::plain("A heading")], "a sheet", Some(ambient_motion));
        s.paragraph(&here!(), vec![], 0.0, None).unwrap();
        s.say(&here!(), vec![SayPart::plain("A line ends there.")]).unwrap();
        s.show(&here!(), "a label fades in", Some("25%")).unwrap();
        s.play(&here!(), fade_in(&label("note").move_to([6.5, -2.5]))).unwrap();
        let f = s.stage_facts();
        (f.margin, f.safe_area, f.texts[0].object.bounds)
    };
    let off = facts("off");
    assert_eq!(off.0, aula_mobject::SAFE_AREA.margin);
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

/// The keys of the ambient motion of chapter `chapter` with `ambient_motion`, with two moves (the render
/// pass), and the number of frames of the chapter.
fn render(chapter: usize, ambient_motion: &str) -> (Vec<aula_stage::ambient_motion::Key>, i64) {
    let keys = std::rc::Rc::new(std::cell::RefCell::new(vec![]));
    let sink = Box::new(Keys(keys.clone()));
    let mut s = Chapter::new(&narration(), chapter, 3, aula_mobject::color::BLACK, Some(sink));
    s.header(&here!(), vec![SayPart::plain("A heading")], "a sheet", Some(ambient_motion));
    s.paragraph(&here!(), vec![], 0.5, None).unwrap();
    s.say(&here!(), vec![SayPart::plain("A line ends there.")]).unwrap();
    s.show(&here!(), "a label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("one"))).unwrap();
    s.say(&here!(), vec![SayPart::plain("It then restarts.")]).unwrap();
    s.show(&here!(), "a second label fades in", Some("25%")).unwrap();
    s.play(&here!(), fade_in(&label("two"))).unwrap();
    s.finish().unwrap();
    let frames = (s.chapter_seconds() * 60.0).round() as i64;
    (keys.take(), frames)
}

#[test]
fn the_ambient_motion_pulses_with_its_keys_for_the_whole_chapter() {
    // The first half of the motion is longer than the chapter: the moves add no key. The half of `breathe` is 24 s, and
    // `drift` goes to its first side in 128 / (2 √2) s.
    for (name, half) in [("breathe", 24.0), ("drift", 128.0 / 8.0_f64.sqrt())] {
        let (keys, frames) = render(1, name);
        let places: Vec<i64> = keys.iter().map(|key| key.frame).collect();
        let side = (half * 60.0_f64).round() as i64;
        assert_eq!(places, [0, side], "{name}");
        assert_eq!(keys[0].view, AmbientView::default(), "{name}");
        assert!(side >= frames, "{name}");
    }
    // Each chapter starts at rest with the same keys, and on each run.
    assert_eq!(render(1, "drift").0, render(2, "drift").0);
    assert!(render(1, "off").0.is_empty());
}
