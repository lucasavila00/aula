//! The zoomed camera in the scene (`s.zoomedCamera`, `s.zoomedDisplay`): the display shows a second time, larger,
//! the part of the world that the small frame is on.

use std::cell::RefCell;
use std::rc::Rc;

use aula_diagnostic::Diagnostic;
use aula_mobject::anim::{animate, fade_out};
use aula_mobject::color::BLACK;
use aula_mobject::shapes::rectangle;
use aula_mobject::{Color, Mob, SCALE};
use aula_scene::sample::op;
use aula_scene::scene::{Scene, ViewKind};
use aula_scene::{Behind, Recorder, Recording, Sampler};
use aula_stage::{Chapter, Header, Options};
use aula_timing::Narration;
use aula_timing::narration::Cue;

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    };
}

const RED: &str = "#FF0000";
const GREEN: &str = "#00FF00";

/// A chapter of 10 s with a red box at (-4, -2), 0.4 wide, in world space, and a green one in screen
/// space; one move of 6 s runs `play`.
fn chapter(
    mode: &str,
    play: impl FnOnce(&mut Chapter, &Mob) -> Result<(), Diagnostic>,
) -> Result<Scene, Diagnostic> {
    let cue = |text: &str, start_frame, end_frame| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame: start_frame,
        end_frame,
        words: vec![],
    };
    let cues =
        vec![cue("A heading.", 0, 42000), cue("The zoomed display shows it.", 48000, 238000)];
    let narration = Narration { sample_rate: 24000.0, end_frame: 240000, cues };
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording.clone()));
    let mut s = Chapter::new(&narration, 1, 2, BLACK, Options { lint: false }, Some(sink));
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion: mode });
    let part = rectangle(0.4, 0.2).set_fill(Color::hex(RED), 1.0).shift(PART);
    let logo = rectangle(1.0, 0.5).set_fill(Color::hex(GREEN), 1.0).shift(PART);
    s.add(&part);
    s.add_fixed_in_frame(&[logo]).unwrap();
    s.paragraph(&here!(), vec![])?;
    s.say(&here!(), "The zoomed display shows it.")?;
    s.show(&here!(), "a zoomed display shows the box larger", Some("6s"))?;
    play(&mut s, &part)?;
    s.finish()?;
    Ok(recording.borrow().scene([0.0; 3]))
}

const PART: [f64; 2] = [-4.0, -2.0];
/// The middle of the display: 3 units wide, 0.5 from the top and the right edges.
const DISPLAY: [f64; 2] = [64.0 / 9.0 - 2.0, 2.0];

/// The fills of one frame in their order, each with its colour, its opacity, its centre and its width in
/// pixels, and whether it is in the zoomed display.
struct Fill {
    colour: [f64; 3],
    opacity: f64,
    centre: [f64; 2],
    width: f64,
    clipped: bool,
}

fn fills(sampler: &mut Sampler, seconds: f64, ambient_seconds: f64) -> Vec<Fill> {
    let frame = sampler.frame(seconds, ambient_seconds, Behind::World);
    let (commands, geometry) = (frame.commands.to_vec(), frame.geometry.to_vec());
    let scene = sampler.scene();
    let number = |k: usize| f64::from(f32::from_bits(commands[k]));
    let (mut at, mut clipped, mut out) = (op::CLEAR_WORDS as usize, false, Vec::new());
    while at < commands.len() {
        match commands[at] {
            op::CLIP => clipped = true,
            op::UNCLIP => clipped = false,
            op::FILL => {
                let point = |k: u32| {
                    let [x, y] = [0, 1].map(|i| {
                        let word = commands[at + 2] + 3 + 6 * k + i;
                        let bits = match commands[at + 1] {
                            0 => geometry[word as usize],
                            _ => scene.word(word),
                        };
                        f64::from(f32::from_bits(bits))
                    });
                    let m: [f64; 6] = std::array::from_fn(|i| number(at + 3 + i));
                    [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]]
                };
                let (right, below) = (point(0), point(2));
                out.push(Fill {
                    colour: [9, 10, 11].map(|k| number(at + k)),
                    opacity: number(at + 12),
                    centre: [(right[0] + below[0]) / 2.0, (right[1] + below[1]) / 2.0],
                    width: right[0] - below[0],
                    clipped,
                });
            }
            _ => {}
        }
        at += op::layout(commands[at]).unwrap().0;
    }
    assert!(!clipped, "a clip has its end");
    out
}

/// The scale of each stroke in the zoomed display, in the last frame.
fn zoomed_lines(sampler: &Sampler) -> Vec<f64> {
    let commands = sampler.last().commands;
    let (mut at, mut clipped, mut out) = (op::CLEAR_WORDS as usize, false, Vec::new());
    while at < commands.len() {
        match commands[at] {
            op::CLIP => clipped = true,
            op::UNCLIP => clipped = false,
            op::STROKE if clipped => out.push(f64::from(f32::from_bits(commands[at + 3]))),
            _ => {}
        }
        at += op::layout(commands[at]).unwrap().0;
    }
    out
}

fn sampler(scene: &Scene) -> Sampler {
    Sampler::new(scene.to_bytes()).unwrap()
}

fn red(fill: &&Fill) -> bool {
    fill.colour == [1.0, 0.0, 0.0]
}

/// Puts the small frame on `part` and shows the zoomed display.
fn zoom(s: &mut Chapter, part: &Mob) -> [Mob; 2] {
    let zoomed = s.zoomed();
    let [frame, display] = [zoomed.frame.clone(), zoomed.display.clone()];
    frame.move_to(part.get_center());
    s.add_foreground(&[frame.clone(), display.clone()]);
    [frame, display]
}

fn near(a: [f64; 2], b: [f64; 2], most: f64) -> bool {
    (a[0] - b[0]).hypot(a[1] - b[1]) <= most
}

fn pixel(p: [f64; 2]) -> [f64; 2] {
    aula_mobject::declare::pixel(p)
}

/// The zoomed display draws the world again, with the line of the small frame: not the object in screen space,
/// and not the zoomed display.
#[test]
fn the_zoomed_display_shows_the_part_larger() {
    let scene = chapter("off", |s, part| {
        zoom(s, part);
        s.hold(&here!(), None)
    })
    .unwrap();
    let mut sampler = sampler(&scene);
    let seen = fills(&mut sampler, 5.0, 5.0);
    let in_display: Vec<&Fill> = seen.iter().filter(|f| f.clipped).collect();
    assert_eq!(in_display.len(), 1);
    assert!(red(&in_display[0]));
    assert!(near(in_display[0].centre, pixel(DISPLAY), 0.02), "{:?}", in_display[0].centre);
    // 0.45 units of the scene fill the 3 units of the display.
    let width = 0.4 * SCALE * 3.0 / 0.45;
    assert!((in_display[0].width - width).abs() < 0.05, "{}", in_display[0].width);
    // Two lines at the scale of the part: that of the box, and that of the small frame.
    let lines = zoomed_lines(&sampler);
    assert_eq!(lines.len(), 2, "{lines:?}");
    assert!(lines.iter().all(|l| (l - 3.0 / 0.45).abs() < 1e-3), "{lines:?}");
    // The box itself stays as it is.
    let own = seen.iter().find(|f| !f.clipped && red(f)).unwrap();
    assert!(near(own.centre, pixel(PART), 0.01));
}

/// A move of the small frame moves what the zoomed display shows, by the same share of its size, and the camera
/// moves the zoomed display with the world.
#[test]
fn the_zoomed_display_follows_the_small_frame_and_the_camera() {
    let scene = chapter("off", |s, part| {
        let [frame, _] = zoom(s, part);
        s.play(&here!(), animate(&frame, |f| drop(f.shift([0.15, 0.0]))))?;
        let camera = s.camera_frame();
        s.play(&here!(), animate(&camera, |f| drop(f.scale(2.0))))
    })
    .unwrap();
    // The first move is an animation: its view has a few keys, not one for each step.
    let keys: usize = scene
        .zoomed_frame
        .iter()
        .map(|s| match &s.kind {
            ViewKind::Keys { keys, .. } => keys.len(),
            _ => 1,
        })
        .sum();
    assert!(keys < 12, "{keys}");
    let mut s = sampler(&scene);
    let mut at = |seconds| {
        let seen = fills(&mut s, seconds, seconds);
        let fill = seen.into_iter().find(|f| f.clipped && red(&f)).unwrap();
        (fill.centre, fill.width)
    };
    let moved = pixel([DISPLAY[0] - 1.0, DISPLAY[1]]);
    let (centre, width) = at(4.98);
    assert!(near(centre, moved, 0.2), "{centre:?} {moved:?}");
    let half = pixel([(DISPLAY[0] - 1.0) / 2.0, DISPLAY[1] / 2.0]);
    let (far, half_width) = at(9.0);
    assert!(near(far, half, 0.1), "{far:?} {half:?}");
    assert!((half_width - width / 2.0).abs() < 0.1);
}

/// The content of the zoomed display fades with it, and after the fade nothing draws in a clip.
#[test]
fn the_zoomed_display_fades_out_with_what_it_shows() {
    let scene = chapter("breathe", |s, part| {
        let [frame, display] = zoom(s, part);
        s.play(&here!(), fade_out(&Mob::group([display.clone(), frame])))?;
        assert_eq!(s.mobjects(), std::slice::from_ref(part));
        // The zoomed display can show again.
        assert_eq!(display.fill_opacity(), 1.0);
        Ok(())
    })
    .unwrap();
    let mut s = sampler(&scene);
    let opacity = |s: &mut Sampler, seconds| {
        fills(s, seconds, seconds).iter().find(|f| f.clipped).map(|f| f.opacity)
    };
    assert!(opacity(&mut s, 2.05).unwrap() > 0.99);
    let halfway = opacity(&mut s, 5.0).unwrap();
    assert!((halfway - 0.5).abs() < 0.02, "{halfway}");
    assert_eq!(opacity(&mut s, 9.0), None);
}

#[test]
fn a_zoomed_display_in_screen_space_is_an_error() {
    chapter("off", |s, part| {
        let [frame, display] = zoom(s, part);
        for own in [frame, Mob::group([display])] {
            assert_eq!(s.add_fixed_in_frame(&[own]).unwrap_err().code, "zoomed-display-fixed");
        }
        s.hold(&here!(), None)
    })
    .unwrap();
}
