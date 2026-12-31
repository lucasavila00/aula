//! The hash of a scene. `aula build-cloud` keeps hashes of the scenes of a video, and a review page compares them to say which
//! chapter changed. So these values change only when the content of the hash must change: then each video looks
//! changed one time.

use std::cell::RefCell;
use std::f64::consts::TAU;
use std::fmt::Write;
use std::rc::Rc;

use aula_diagnostic::Diagnostic;
use aula_mobject::anim::{animate, create, replacement_transform};
use aula_mobject::color::BLACK;
use aula_mobject::effects::draw_border_then_fill;
use aula_mobject::motion::{Pivot, move_along_path, rotating};
use aula_mobject::shapes::{circle, image, line, rectangle};
use aula_mobject::{Color, ImageFile, Mob};
use aula_scene::hash::{Hashed, hash_scene};
use aula_scene::{Recorder, Recording, looped};
use aula_stage::{Chapter, Header, Options};
use aula_timing::narration::{Cue, Narration};
use sha2::{Digest, Sha256};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    };
}

const HASHES: &str = "\
loop, picture, all layers: 54c9e1cba08d296a9585c36d15d24e11f5b7facbabc8175e84150122859da202
loop, picture, from 3 s: db7eb41dc8af044e7b2caa6b2fb357ce1ba29ae3bdb367284c5de6de81366df8
loop, all, all layers: 649162c8e58aba6b22fc68b0cfdda7cedcd8b5fb6b3b6fdce8461a202ec8305c
loop, all, from 3 s: ba6621fb18efa772629cab5ecfe7dcd0ce5d0ca89ec97c75145de96ddd2bc01a
camera, picture, all layers: 7ea3cf588b5abee011af1295e314e11680e022baad43eb9cd0e1ebb5e967ef67
camera, picture, from 3 s: 258486341feb7479b6bac819300f4cd348a59d400266a9b51d484772ff92f60b
camera, all, all layers: 261f4701c10ddb737e8ce800dbe063ebd9a115423ee0ef51052ac9eb0fd1c30d
camera, all, from 3 s: b4e1b4563e08fd23f4c65a4c6a82d3baaf4dab241fcd36a00401cf14f60a64d0
picture, picture, all layers: 9005e0ff37ad028c79cbe863e1a141bbf29fa3208c55ee23182d486acdb811d5
picture, picture, from 3 s: dc354ce3d0ef27ca932387b4d973451d216b2264da023b3c6fb5522592e38cf1
picture, all, all layers: a7a0d836c4da95669369e7b490d6119b921a90acf2cdf94e3d8db154cca6f336
picture, all, from 3 s: 11e6735708bebbdf561265d1454feff95d14735b2977f81678961c734763cdab
no scene: b24929272026349815545eb056abf62d2218111722723e53a53a8f7e983cdba9
";

/// The scene file of a chapter of 10 s: a heading (2 s), then the moves of `play` from 2 s to 8 s. A mark in screen space
/// is there from the start.
fn chapter(play: impl FnOnce(&mut Chapter) -> Result<(), Diagnostic>) -> Vec<u8> {
    let cue = |text: &str, speech_start, end| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        speech_start,
        end,
        words: vec![],
    };
    let narration = Narration {
        sample_rate: 24000.0,
        end: 240_000,
        cues: vec![cue("A heading.", 2000, 42_000), cue("The shapes move.", 48_000, 238_000)],
    };
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording.clone()));
    let mut s = Chapter::new(&narration, 1, 2, BLACK, Options { lint: false }, Some(sink));
    let header = Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "drift" };
    s.header(&here!(), header);
    s.add_fixed_in_frame(&[filled(1.0, 0.5, "#00FF00").shift([-5.0, 3.0])]).unwrap();
    let run = |s: &mut Chapter| {
        s.paragraph(&here!(), vec![])?;
        s.say(&here!(), "The shapes move.")?;
        s.show(&here!(), "the shapes move", Some("6s"))?;
        play(s)?;
        s.finish()
    };
    run(&mut s).unwrap();
    let recording = recording.borrow();
    recording.scene([0.1, 0.2, 0.3]).to_bytes()
}

fn filled(width: f64, height: f64, colour: &str) -> Mob {
    rectangle(width, height).set_fill(Color::hex(colour), 1.0)
}

/// A square that goes around again and again, and a shape of each animation that the engine describes.
fn a_loop() -> Vec<u8> {
    chapter(|s| {
        let mark = filled(0.2, 0.2, "#FF0000").shift([2.0, 0.0]);
        let turn = rotating(&mark, TAU, Pivot::Point([0.0, 0.0])).with_run_time(0.5);
        s.add(&looped(turn, 0.0).unwrap());
        let (first, second) = (filled(2.0, 1.0, "#0000FF"), circle(0.5).shift([1.0, 0.5]));
        s.play(&here!(), create(&first))?;
        s.play(&here!(), replacement_transform(&first, &second))?;
        s.play(&here!(), draw_border_then_fill(&filled(1.0, 1.0, "#FFFF00"), None, None))
    })
}

/// The camera goes close to a box, then code keeps it on the box while the box moves.
fn a_camera() -> Vec<u8> {
    chapter(|s| {
        let part = filled(2.0, 1.0, "#FF0000").shift([3.0, 1.0]);
        s.add(&part);
        let frame = s.camera_frame();
        s.play(&here!(), animate(&frame, |f| drop(f.move_to(part.get_center()).scale(0.25))))?;
        let followed = part.clone();
        frame.add_updater(move |f| drop(f.move_to(followed.get_center())));
        let tail = filled(0.5, 0.5, "#00FFFF");
        let head = part.clone();
        tail.add_updater(move |t| drop(t.move_to(head.get_center())));
        s.add(&tail);
        s.play(&here!(), move_along_path(&part, &line([3.0, 1.0], [-3.0, -1.0])))?;
        frame.clear_updaters_of(false);
        tail.clear_updaters_of(false);
        Ok(())
    })
}

/// A picture that moves.
fn a_picture() -> Vec<u8> {
    chapter(|s| {
        let file = ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width: 200,
            height: 100,
            bytes: vec![1, 2, 3],
        };
        let picture = image(file);
        s.add(&picture);
        s.play(&here!(), animate(&picture, |p| drop(p.shift([1.0, 0.0]).scale(2.0))))
    })
}

#[test]
fn the_hash_of_a_scene_stays() {
    let mut text = String::new();
    for (name, scene) in [("loop", a_loop()), ("camera", a_camera()), ("picture", a_picture())] {
        for (part, what) in [("picture", Hashed::Picture), ("all", Hashed::All)] {
            for (layers, from) in [("all layers", None), ("from 3 s", Some(3.0))] {
                let mut hash = Sha256::new();
                hash_scene(&mut hash, &scene, what, from);
                writeln!(text, "{name}, {part}, {layers}: {:x}", hash.finalize()).unwrap();
            }
        }
    }
    let mut hash = Sha256::new();
    hash_scene(&mut hash, b"no scene", Hashed::Picture, None);
    writeln!(text, "no scene: {:x}", hash.finalize()).unwrap();
    assert_eq!(text, HASHES);
}
