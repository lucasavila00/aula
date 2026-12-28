//! The fade at the end of a chapter hides world space and leaves the objects in screen space.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::Color;
use aula_mobject::anim::fade_in;
use aula_mobject::shapes::rectangle;
use aula_render::Player;
use aula_scene::{Recorder, Recording};
use aula_stage::narration::{Cue, Word};
use aula_stage::{Chapter, Header, Narration, Options};

macro_rules! here {
    () => {
        aula_stage::Location::new(file!(), line!(), column!())
    };
}

/// The player of chapter 1 of `count` (10 s, with the title card in the count): a white logo in screen
/// space at the left, and a red box in world space in the middle, which has a higher `z_index`.
fn chapter(count: usize) -> Player {
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        text: text.into(),
        start_frame,
        speech_start_frame,
        end_frame,
        words,
        spoken: None,
        sentences: vec![],
    };
    let words = aula_stage::words("A box appears.")
        .into_iter()
        .zip([52000, 62000, 82000])
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    let narration = Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue("A box appears.", 48000, 52000, 192000, words),
        ],
    };
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording.clone()));
    let black = Color::hex("#000000");
    let mut s = Chapter::new(&narration, 1, count, black, Options { lint: false }, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "off" });
    let logo = rectangle(2.0, 1.0).set_fill(Color::hex("#FFFFFF"), 1.0).shift([-5.0, 0.0]);
    s.add_fixed_in_frame(&[logo]).unwrap();
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), "A box appears.").unwrap();
    s.show(&here!(), "a box fades in", Some("25%")).unwrap();
    let red = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0).set_z_index(1.0, true);
    s.play(&here!(), fade_in(&red)).unwrap();
    s.finish().unwrap();
    let scene = recording.borrow().scene([0.0, 0.0, 0.0]);
    Player::of(&scene).unwrap()
}

/// The red of the logo and of the box in frame `frame`.
fn reds(player: &mut Player, frame: u32) -> [u8; 2] {
    let pixels = player.frame(frame);
    [127, 427].map(|x| pixels[(240 * 854 + x) * 4])
}

#[test]
fn the_fade_at_the_end_hides_the_world_and_not_a_logo() {
    let mut fades = chapter(3);
    assert_eq!(fades.frames(), 600);
    // The full picture, the middle of the fade, and the last frame.
    assert_eq!([569, 584, 599].map(|k| reds(&mut fades, k)), [[255, 255], [255, 127], [255, 0]]);
    // The last chapter of a video keeps its picture.
    assert_eq!(reds(&mut chapter(2), 599), [255, 255]);
}
