//! The ambient motions in the scene: `off` gives the scene of a chapter with no ambient motion, and each other one
//! moves the content (not the chrome) with the ambient motion keys. The last picture of a chapter fades
//! out, but not that of the last chapter.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::Color;
use aula_mobject::anim::{animate, fade_in};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::shapes::rectangle;
use aula_scene::scene::Scene;
use aula_scene::{Recorder, Recording};
use aula_stage::narration::{Cue, Word};
use aula_stage::{Chapter, Header, Narration, Options};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

/// A chapter of 10 s at 24 kHz: a heading cue (2 s) and one paragraph cue of two says.
fn narration() -> Narration {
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
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue(text, 48000, 52000, 232000, words),
        ],
    }
}

/// The scene of the chapter, with the ambient motion `ambient_motion`: a docked heading (the chrome, a bar), a
/// box and a label (a smaller bar) that fade in, and a move that shifts the box.
pub fn chapter_scene(ambient_motion: &str) -> Scene {
    chapter_with(ambient_motion, false, 2)
}

/// [`chapter_file`]; with `late`, the docked heading is a group, and the card adds a member to it
/// after it named the chrome (as the default card does with `become`). It is chapter 1 of `count`,
/// with the title card.
fn chapter_with(ambient_motion: &str, late: bool, count: usize) -> Scene {
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording.clone()));
    let mut s = Chapter::new(&narration(), 1, count, BLACK, Options { lint: false }, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion });
    let heading = rectangle(3.0, 0.4).set_fill(WHITE, 1.0).shift([-5.0, 3.4]);
    let heading = if late { aula_mobject::Mob::group([heading]) } else { heading };
    s.set_chrome(vec![heading.clone()]);
    if late {
        heading.add(&rectangle(0.6, 0.3).set_fill(WHITE, 1.0).shift([-2.8, 3.4]));
    }
    s.play(&here!(), fade_in(&heading)).unwrap();
    let box_ = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
    let label = rectangle(1.0, 0.3).set_fill(WHITE, 1.0).shift([0.0, -1.0]);
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A line ends there.").unwrap();
    s.show(&here!(), "a box and its label fade in", Some("25%")).unwrap();
    s.play(&here!(), vec![fade_in(&box_), fade_in(&label)]).unwrap();
    s.say(&here!(), "It then restarts.").unwrap();
    s.show(&here!(), "the box moves right", Some("25%")).unwrap();
    s.play(
        &here!(),
        animate(&box_, |b| {
            b.shift([1.0, 0.0]);
        }),
    )
    .unwrap();
    s.finish().unwrap();
    recording.borrow().scene([0.0, 0.0, 0.0])
}

#[test]
fn off_gives_the_scene_of_a_chapter_with_no_ambient_motion() {
    let off = chapter_scene("off");
    assert!(off.ambient_motion.is_empty());
    let moving = chapter_scene("breathe");
    assert!(moving.ambient_motion.len() > 1);
    assert_eq!(off.layers, moving.layers, "the ambient motion changes no layer");
}

#[test]
fn an_ambient_motion_moves_the_content_and_not_the_chrome() {
    let scene = chapter_scene("breathe");
    let chrome: Vec<bool> = scene.layers.iter().map(|l| l.chrome).collect();
    // The bar of the chrome, the box and the label: only the bar is chrome.
    assert_eq!(chrome.iter().filter(|&&c| c).count(), 1, "{chrome:?}");
    assert_eq!(chrome.len(), 3);
}

#[test]
fn a_member_that_the_card_adds_to_its_chrome_late_does_not_move() {
    let scene = chapter_with("breathe", true, 2);
    // The two bars of the chrome, the box and the label.
    assert_eq!(scene.layers.iter().filter(|l| l.chrome).count(), 2);
}

#[test]
fn the_last_picture_fades_under_a_sheet_but_not_in_the_last_chapter() {
    let last = chapter_scene("breathe");
    let fades = chapter_with("breathe", false, 3);
    // The fade is in the time that the chapter has: it is not longer.
    assert_eq!((last.seconds, fades.seconds), (10.0, 10.0));
    assert_eq!(fades.layers.len(), last.layers.len() + 1);
    // The sheet is over the content and the docked heading, for the last 0.5 s. The ambient motion does
    // not move it.
    let sheet = fades.layers.last().expect("the sheet");
    assert_eq!((sheet.start, sheet.stop, sheet.chrome), (9.5, 10.0, true));
    // The other layers do not change: the full picture is on the frame before the fade.
    assert_eq!(fades.layers[..last.layers.len()], last.layers[..]);
}
