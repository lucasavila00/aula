//! The camera modes in the Lottie file: `off` gives the file of a chapter with no camera, byte for
//! byte, and a mode puts the content (not the chrome) under one camera layer.

use std::cell::RefCell;
use std::rc::Rc;

use aula_core::Color;
use aula_core::anim::{animate, fade_in};
use aula_core::color::{BLACK, WHITE};
use aula_core::shapes::rectangle;
use aula_engine::narration::{Cue, Word};
use aula_engine::{Chapter, Header, Narration, Options};
use aula_lottie::{Recorder, Recording};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_engine::Place::new(file!(), line!(), column!())
    };
}

/// A chapter of 10 s at 24 kHz: a heading cue (2 s) and one paragraph cue of two says.
fn narration() -> Narration {
    let text = "A line ends there. It then restarts.";
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_engine::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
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

/// The Lottie file of the chapter, with the camera mode `camera`: a docked heading (the chrome, a
/// bar), a box and a label (a smaller bar) that fade in, and a move that shifts the box.
pub fn chapter_file(camera: &str) -> String {
    chapter_with(camera, false)
}

/// [`chapter_file`]; with `late`, the docked heading is a group, and the card adds a member to it
/// after it named the chrome (as the default card does with `become`).
fn chapter_with(camera: &str, late: bool) -> String {
    let recording = Rc::new(RefCell::new(Recording::new(true)));
    let sink = Box::new(Recorder(recording.clone()));
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, Options { lint: false }, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", camera });
    let heading = rectangle(3.0, 0.4).set_fill(WHITE, 1.0).shift([-5.0, 3.4]);
    let heading = if late { aula_core::Mob::group([heading]) } else { heading };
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
    recording.borrow().lottie("camera", [0.0, 0.0, 0.0])
}

#[test]
fn off_gives_the_file_of_a_chapter_with_no_camera() {
    let file = chapter_file("off");
    if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
        std::fs::write(concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/camera-off.json"), &file)
            .unwrap();
    }
    assert_eq!(file, include_str!("../fixtures/camera-off.json"));
}

#[test]
fn a_mode_puts_the_content_under_a_camera_layer_and_not_the_chrome() {
    let file: serde_json::Value = serde_json::from_str(&chapter_file("push-in")).unwrap();
    let layers = file["layers"].as_array().unwrap();
    // The first layer is the camera: a null layer whose scale has keys.
    assert_eq!(layers[0]["ty"], 3);
    assert_eq!(layers[0]["nm"], "camera");
    assert_eq!(layers[0]["ks"]["s"]["a"], 1);
    let parents: Vec<Option<i64>> =
        layers[1..layers.len() - 1].iter().map(|l| l["parent"].as_i64()).collect();
    // The bar of the chrome, the box and the label, from the top. Only the bar has no parent.
    assert_eq!(parents.iter().filter(|p| p.is_none()).count(), 1, "{parents:?}");
    assert!(parents.iter().flatten().all(|&p| p == 1));
    // The background is under all and does not move.
    assert!(layers[layers.len() - 1]["parent"].is_null());
}

#[test]
fn a_member_that_the_card_adds_to_its_chrome_late_does_not_move() {
    let file: serde_json::Value = serde_json::from_str(&chapter_with("push-in", true)).unwrap();
    let layers = file["layers"].as_array().unwrap();
    // The camera, the two bars of the chrome, the box, the label and the background.
    let free = layers.iter().filter(|l| l["ty"] == 4 && l["parent"].is_null()).count();
    assert_eq!(free, 3, "the two bars of the chrome and the background");
}
