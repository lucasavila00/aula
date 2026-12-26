//! The camera frame in the scene (`s.camera.frame`): the screen shows the part of world space that
//! the frame is on, a thing in screen space stays, and the ambient motion goes on over it.

use std::cell::RefCell;
use std::rc::Rc;

use aula_mobject::anim::{animate, restore};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::motion::{move_along_path, rotate};
use aula_mobject::shapes::{line, rectangle};
use aula_mobject::{Color, FRAME_WIDTH, Mob, SCALE};
use aula_scene::sample::op;
use aula_scene::scene::{CameraFrameKind, Scene};
use aula_scene::{Recorder, Recording, Sampler};
use aula_stage::Diagnostic;
use aula_stage::narration::Cue;
use aula_stage::{Chapter, Header, Narration, Options};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
    };
}

/// A chapter of 10 s: a heading cue (2 s) and one paragraph cue with one say.
fn narration() -> Narration {
    let cue = |text: &str, start_frame, speech_start_frame, end_frame| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame,
        end_frame,
        words: vec![],
    };
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000),
            cue("The camera goes close.", 48000, 48000, 238000),
        ],
    }
}

const RED: &str = "#FF0000";
const GREEN: &str = "#00FF00";

/// The chapter with a red box at (3, 1), 2 wide, in world space, and a green one at (-5, 3) in screen
/// space; one move of 6 s runs `play`.
fn chapter(
    mode: &str,
    play: impl FnOnce(&mut Chapter, &Mob) -> Result<(), Diagnostic>,
) -> Result<Scene, Diagnostic> {
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording.clone()));
    let mut s = Chapter::new(&narration(), 1, 2, BLACK, Options { lint: false }, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion: mode });
    let part = rectangle(2.0, 1.0).set_fill(Color::hex(RED), 1.0).shift([3.0, 1.0]);
    let logo = rectangle(1.0, 0.5).set_fill(Color::hex(GREEN), 1.0).shift([-5.0, 3.0]);
    s.add(&part);
    s.add_fixed_in_frame(&[logo]);
    s.paragraph(&here!(), vec![])?;
    s.say(&here!(), "The camera goes close.")?;
    s.show(&here!(), "the camera goes close to the box", Some("6s"))?;
    play(&mut s, &part)?;
    s.finish()?;
    Ok(recording.borrow().scene([0.0; 3]))
}

/// The centre and the width on the screen, in pixels, of the filled rectangle of colour `colour` at
/// `scene_seconds`, with the ambient motion at its second `ambient_seconds`.
fn on_screen(
    sampler: &mut Sampler,
    scene_seconds: f64,
    ambient_seconds: f64,
    colour: &str,
) -> ([f64; 2], f64) {
    let frame = sampler.frame(scene_seconds, ambient_seconds);
    let (commands, geometry) = (frame.commands.to_vec(), frame.geometry.to_vec());
    let scene = sampler.scene();
    let colour = Color::hex(colour);
    let number = |k: usize| f64::from(f32::from_bits(commands[k]));
    let mut at = op::CLEAR_WORDS as usize;
    while at < commands.len() {
        let [r, g, b] = [9, 10, 11].map(|k| number(at + k));
        if commands[at] == op::FILL && [r, g, b] == [colour.r, colour.g, colour.b] {
            let point = |k: u32| {
                let of = |i: u32| {
                    let word = commands[at + 2] + 3 + 6 * k + i;
                    let bits = if commands[at + 1] == 0 {
                        geometry[word as usize]
                    } else {
                        scene.word(word)
                    };
                    f64::from(f32::from_bits(bits))
                };
                let (x, y) = (of(0), of(1));
                let m: [f64; 6] = std::array::from_fn(|i| number(at + 3 + i));
                [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
            };
            let (right, below) = (point(0), point(2));
            let centre = [(right[0] + below[0]) / 2.0, (right[1] + below[1]) / 2.0];
            return (centre, right[0] - below[0]);
        }
        at += match commands[at] {
            op::FILL => op::FILL_WORDS,
            op::STROKE => op::STROKE_WORDS,
            _ => op::PICTURE_WORDS,
        } as usize;
    }
    panic!("no fill of that colour at {scene_seconds} s");
}

fn sampler(scene: &Scene) -> Sampler {
    Sampler::new(scene.to_bytes()).unwrap()
}

fn near(a: [f64; 2], b: [f64; 2], most: f64) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) <= most
}

/// The pixel of a point of the full picture.
fn pixel(p: [f64; 2]) -> [f64; 2] {
    aula_mobject::declare::pixel(p)
}

#[test]
fn a_move_of_the_frame_shows_its_part_on_the_full_screen_and_restore_goes_back() {
    let scene = chapter("off", |s, part| {
        let frame = s.camera_frame();
        s.play(&here!(), animate(&frame, |f| drop(f.move_to(part.get_center()).scale(0.25))))?;
        s.play(&here!(), restore(&frame).unwrap())
    })
    .unwrap();
    // Two moves of the engine, each with its start and its end only.
    let moves: Vec<_> = scene.camera_frame.iter().map(|s| &s.kind).collect();
    assert!(
        matches!(
            moves[..],
            [
                CameraFrameKind::Hold(_),
                CameraFrameKind::Move { .. },
                ..,
                CameraFrameKind::Move { .. },
                CameraFrameKind::Hold(_)
            ]
        ),
        "{moves:?}"
    );
    let mut s = sampler(&scene);
    let start = (pixel([3.0, 1.0]), 2.0 * SCALE);
    let logo = on_screen(&mut s, 0.0, 0.0, GREEN);
    for (seconds, (centre, width)) in
        [(1.0, start), (4.98, (pixel([0.0, 0.0]), 8.0 * SCALE)), (9.0, start)]
    {
        let seen = on_screen(&mut s, seconds, seconds, RED);
        assert!(near(seen.0, centre, 0.02) && (seen.1 - width).abs() < 0.02, "{seconds}: {seen:?}");
        assert_eq!(on_screen(&mut s, seconds, seconds, GREEN), logo, "{seconds}");
    }
    // The width of the frame, and not the scale of the picture, changes evenly: halfway in the first
    // move the frame has 0.625 of its width.
    let halfway = on_screen(&mut s, 3.5 - 0.5 / 60.0, 0.0, RED);
    assert!((halfway.1 - 2.0 * SCALE / 0.625).abs() < 3.0, "{halfway:?}");
}

#[test]
fn a_frame_that_stays_at_the_full_picture_leaves_the_scene_as_it_is() {
    let still = |uses: bool| {
        chapter("breathe", |s, _| {
            if uses {
                let frame = s.camera_frame();
                assert!(!s.mobjects().contains(&frame));
                s.add(&frame);
                assert!(!s.mobjects().contains(&frame));
            }
            s.hold(&here!(), None)
        })
        .unwrap()
        .to_bytes()
    };
    assert!(still(true) == still(false));
}

#[test]
fn a_frame_that_code_moves_follows_its_object() {
    let scene = chapter("off", |s, part| {
        let frame = s.camera_frame();
        frame.scale(0.2);
        let followed = part.clone();
        frame.add_updater(move |f| drop(f.move_to(followed.get_center())));
        let route = line([3.0, 1.0], [-3.0, -1.0]);
        s.play(&here!(), vec![move_along_path(part, &route)])?;
        frame.clear_updaters_of(false);
        Ok(())
    })
    .unwrap();
    let mut s = sampler(&scene);
    // The frame was another one before its first use.
    assert!(near(on_screen(&mut s, 1.9, 1.9, RED).0, pixel([3.0, 1.0]), 0.02));
    for k in 0..=350 {
        let seconds = 2.05 + f64::from(k) / 60.0;
        let (centre, width) = on_screen(&mut s, seconds, seconds, RED);
        assert!(near(centre, pixel([0.0, 0.0]), 0.2), "{seconds}: {centre:?}");
        assert!((width - 10.0 * SCALE).abs() < 0.2, "{seconds}: {width}");
    }
}

#[test]
fn the_ambient_motion_moves_the_screen_by_the_same_pixels_close_and_far() {
    let scene = |close: bool| {
        chapter("drift", |s, part| {
            let frame = s.camera_frame();
            if close {
                let go = animate(&frame, |f| drop(f.move_to(part.get_center()).scale(0.25)));
                return s.play(&here!(), go);
            }
            s.hold(&here!(), None)
        })
        .unwrap()
    };
    let (mut close, mut full) = (sampler(&scene(true)), sampler(&scene(false)));
    let moved = |s: &mut Sampler, ambient: f64| {
        let (at, rest) = (on_screen(s, 9.0, ambient, RED).0, on_screen(s, 9.0, 0.0, RED).0);
        [at[0] - rest[0], at[1] - rest[1]]
    };
    // At speed 2, the second 9 of the scene is the second 4.5 of the ambient motion.
    for ambient in [4.5, 9.0] {
        let (near_part, full_picture) = (moved(&mut close, ambient), moved(&mut full, ambient));
        assert!(near_part[0] > 0.1, "{near_part:?}");
        assert!(near(near_part, full_picture, 0.01), "{near_part:?} {full_picture:?}");
    }
}

#[test]
fn a_frame_that_turns_or_stretches_is_an_error() {
    type Play = fn(&mut Chapter, &Mob) -> Result<(), Diagnostic>;
    let turned: Play = |s, _| {
        let frame = s.camera_frame();
        // At its end, the frame has its shape again.
        s.play(&here!(), rotate(&frame, std::f64::consts::TAU, [0.0, 0.0]))
    };
    let stretched: Play = |s, _| {
        s.camera_frame().stretch(0.5, 0, [0.0, 0.0]);
        s.hold(&here!(), None)
    };
    let group: Play = |s, part| {
        s.camera_frame().become_copy_of(&Mob::group([part.copy()]));
        s.hold(&here!(), None)
    };
    for play in [turned, stretched, group] {
        let error = chapter("off", play).unwrap_err();
        assert_eq!(error.code.as_deref(), Some("camera-frame-shape"));
    }
    // A shape that is right again when the frame draws is no error.
    let back: Play = |s, _| {
        s.camera_frame()
            .stretch(0.5, 0, [0.0, 0.0])
            .stretch(0.5, 1, [0.0, 0.0])
            .set_fill(WHITE, 1.0);
        s.hold(&here!(), None)
    };
    let scene = chapter("off", back).unwrap();
    let CameraFrameKind::Hold(view) = &scene.camera_frame.last().unwrap().kind else { panic!() };
    assert!((f64::from(view.width) - 0.5 * FRAME_WIDTH * SCALE).abs() < 0.01);
}
