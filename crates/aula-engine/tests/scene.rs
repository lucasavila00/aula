//! A scene runs like a Manim construct: from t = 0, with no narration.

use std::cell::RefCell;
use std::collections::HashSet;
use std::rc::Rc;

use aula_core::anim::fade_in;
use aula_core::color::Color;
use aula_core::shapes::circle;
use aula_core::Mob;
use aula_engine::{Chapter, FrameSink, Play, Trace};

macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

struct Keep(Rc<RefCell<Trace>>);

impl FrameSink for Keep {
    fn frame(&mut self, mobjects: &[Mob], at: Option<i64>, held: &HashSet<usize>) {
        FrameSink::frame(&mut *self.0.borrow_mut(), mobjects, at, held);
    }
}

#[test]
fn a_circle_fades_in_from_the_start() {
    let kept = Rc::new(RefCell::new(Trace::default()));
    let mut scene = Chapter::scene(Some(Box::new(Keep(kept.clone()))));
    scene
        .play(&here!(), Play { anims: vec![fade_in(&circle(1.0))], run_time: Some(1.0) })
        .unwrap();
    scene.finish().unwrap();
    assert_eq!(scene.background(), Color::hex("#000000"));
    assert!((scene.chapter_seconds() - 1.0).abs() < 1e-9);
    assert_eq!(scene.frames_drawn(), 15);
    let frames = &kept.borrow().frames;
    assert_eq!(frames.len(), 15);
    let first = &frames[0][0];
    let last = &frames[14][0];
    assert_eq!(frames[0].len(), 1);
    assert!(first.closed);
    assert!(!first.points.is_empty());
    assert!(first.stroke_opacity < last.stroke_opacity);
    assert!((last.stroke_opacity - 1.0).abs() < 1e-9);
}
