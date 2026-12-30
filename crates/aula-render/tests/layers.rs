//! The layers of a frame: the fade at the end of a chapter and a clip hide the world, and not the
//! objects in screen space.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::Color;
use aula_mobject::anim::fade_in;
use aula_mobject::shapes::rectangle;
use aula_render::{Behind, ClipPicture, Player};
use aula_scene::{Recorder, Recording};
use aula_stage::{Chapter, Header, Options};
use aula_timing::Narration;
use aula_timing::narration::{Cue, Word};

macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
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
    let words = aula_timing::words("A box appears.")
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

/// The colour of the pixel (`x`, `y`) of `pixels`, 854 pixels wide.
fn pixel(pixels: &[u8], x: usize, y: usize) -> [u8; 4] {
    let at = (y * 854 + x) * 4;
    pixels[at..at + 4].try_into().unwrap()
}

/// A PNG file of one blue, 16 by 9.
fn blue() -> Vec<u8> {
    let mut pixmap = vello_cpu::Pixmap::new(16, 9);
    for pixel in pixmap.data_as_u8_slice_mut().as_chunks_mut::<4>().0 {
        *pixel = [0, 0, 200, 255];
    }
    aula_render::png(pixmap)
}

#[test]
fn a_clip_takes_the_place_of_the_world_and_a_logo_stays_over_it() {
    let mut player = chapter(2);
    // The logo, the box of the world, the side of the picture, and the notice band.
    let places = [(127, 240), (427, 240), (2, 240), (427, 470)];
    let (white, black, box_) = ([255; 4], [0, 0, 0, 255], [255, 0, 0, 255]);

    let world = player.still(500, false, None).unwrap();
    let world = world.data_as_u8_slice();
    assert_eq!(places.map(|(x, y)| pixel(world, x, y)), [white, box_, black, black]);

    // The picture is 811 by 456 pixels, above the band: the sides have the background.
    let still = player.still(500, false, Some(&ClipPicture::Picture(&blue()))).unwrap();
    let still = still.data_as_u8_slice();
    assert_eq!(places.map(|(x, y)| pixel(still, x, y)), [white, [0, 0, 200, 255], black, black]);

    let card = ClipPicture::Card(&["a test pattern", "clips/demo.mp4"]);
    let card = player.still(500, false, Some(&card)).unwrap();
    let card = card.data_as_u8_slice();
    assert_eq!(pixel(card, 127, 240), white);
    let red = card.as_chunks::<4>().0.iter().filter(|p| p[0] > 200 && p[1] < 50).count();
    assert_eq!(red, 0, "the box of the world does not show");
    let lit = card.as_chunks::<4>().0.iter().filter(|p| p[0] > 200).count();
    assert!(lit > 122 * 61 + 500, "the text has pixels: {lit}");

    // The export gives ffmpeg a frame that is transparent where the clip shows.
    let frame = player.rgba(500, 854, 480, None, Behind::Clip);
    let none = [0; 4];
    assert_eq!(places.map(|(x, y)| pixel(frame, x, y)), [white, none, none, none]);
    // The edge of the logo has a part of its alpha, and all of its colour.
    let edges = frame.as_chunks::<4>().0.iter().filter(|p| ![0, 255].contains(&p[3]));
    assert!(edges.clone().count() > 0);
    assert!(edges.clone().all(|p| p[..3] == [255; 3]), "{:?}", edges.collect::<Vec<_>>());
}

#[test]
fn a_file_that_is_no_picture_is_an_error() {
    let clip = ClipPicture::Picture(b"not a picture");
    assert!(chapter(2).still(500, false, Some(&clip)).is_err());
}
