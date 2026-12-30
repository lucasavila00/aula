//! A chapter that does what the chapters of the videos do, on the engine's own API: a
//! heading, then paragraphs that say a few sentences, with moves that fade text in, morph
//! it, move it, draw shapes and fade it out.
//!
//! The chapters of the projects are TypeScript, and they call the engine through its
//! component, so a native run cannot load them. This is the same mix of calls in Rust, with
//! text (many glyph paths), `Transform` of text, `animate`, `create` and `fade_out`.

use std::cell::{Cell, RefCell};
use std::rc::Rc;

use aula_mobject::anim::{animate, create, fade_in, fade_out, transform};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::motion::{ValueTracker, always_redraw};
use aula_mobject::shapes::{ArrowOpts, arrow, brace, circle, line, rectangle};
use aula_mobject::text::text;
use aula_mobject::{Color, Mob};
use aula_scene::{Recorder, Recording};
use aula_stage::chapter::Timed;
use aula_stage::{Chapter, FrameSink, Header, Options};
use aula_timing::Narration;
use aula_timing::narration::{Cue, Word};

/// Audio samples a second of the workload's narration.
const RATE: f64 = 24000.0;
/// Seconds of one spoken word.
const WORD: f64 = 0.35;

/// The place of a call: this file and line.
macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    };
}

const SENTENCES: [&str; 3] = [
    "Each request reaches the server as a stream of bytes, and the server reads it one line at a time.",
    "The first line names the method, the path and the version, so the server knows what to do next.",
    "Then the headers follow, each one a name and a value, until an empty line ends them.",
];

/// The narration of a chapter with `paragraphs` paragraphs of three sentences each, its
/// spoken seconds stretched by `stretch`.
fn narration(paragraphs: usize, stretch: f64) -> Narration {
    let sample = |seconds: f64| (seconds * stretch * RATE) as i64;
    let heading = Cue {
        sentences: vec![],
        text: "A request reaches the server.".into(),
        spoken: None,
        start_frame: 0,
        speech_start_frame: sample(0.2),
        end_frame: sample(2.0),
        words: vec![],
    };
    let mut cues = vec![heading];
    let mut at = 2.5;
    for _ in 0..paragraphs {
        let text = SENTENCES.join(" ");
        let words: Vec<Word> = aula_timing::words(&text)
            .into_iter()
            .enumerate()
            .map(|(k, w)| Word { text: w.into(), start_frame: sample(at + 0.3 + k as f64 * WORD) })
            .collect();
        let end = at + 0.3 + words.len() as f64 * WORD;
        cues.push(Cue {
            sentences: vec![],
            text,
            spoken: None,
            start_frame: sample(at),
            speech_start_frame: sample(at + 0.3),
            end_frame: sample(end),
            words,
        });
        at = end + 1.0;
    }
    Narration { sample_rate: RATE, end_frame: sample(at), cues }
}

fn label(content: &str, size: f64, y: f64) -> Mob {
    text(content, size, WHITE).expect("the house font").move_to([0.0, y])
}

/// The moves of one paragraph.
fn paragraph(s: &mut Chapter) {
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), SENTENCES[0]).unwrap();
    s.show(&here!(), "a title and a box appear", Some("30%")).unwrap();
    let title = label("The request line", 32.0, 2.4);
    let boxed =
        rectangle(3.0, 1.2).set_stroke(Color::hex("#EBB24C"), 4.0, 1.0).move_to([-3.0, 0.4]);
    s.play(&here!(), vec![fade_in(&title), create(&boxed)]).unwrap();
    let method = label("GET /index.html HTTP/1.1", 24.0, 0.4);
    s.play(&here!(), fade_in(&method)).unwrap();

    s.say(&here!(), SENTENCES[1]).unwrap();
    s.show(&here!(), "the line becomes its parts", Some("40%")).unwrap();
    let parts = label("method path version", 24.0, 0.4);
    s.play(&here!(), transform(&method, &parts)).unwrap();
    s.play(
        &here!(),
        animate(&boxed, |m| {
            m.shift([5.5, -0.4]);
        }),
    )
    .unwrap();
    s.hold(&here!(), Some(1.0)).unwrap();

    s.say(&here!(), SENTENCES[2]).unwrap();
    s.show(&here!(), "the headers and a ring", Some("30%")).unwrap();
    let ring = circle(0.7).set_stroke(Color::hex("#58C4DD"), 4.0, 1.0).move_to([-3.0, -1.6]);
    let rule = line([-5.0, -2.8], [5.0, -2.8]).set_stroke(WHITE, 3.0, 1.0);
    s.play(&here!(), vec![create(&ring), create(&rule)]).unwrap();
    let headers = label("Host: example.com", 24.0, -1.6).shift([2.5, 0.0]);
    s.play(&here!(), fade_in(&headers)).unwrap();
    s.play(
        &here!(),
        vec![
            fade_out(&title),
            fade_out(&parts),
            fade_out(&boxed),
            fade_out(&ring),
            fade_out(&rule),
            fade_out(&headers),
        ],
    )
    .unwrap();
}

/// The chapter, on `sink`.
fn run(paragraphs: usize, stretch: f64, sink: Box<dyn FrameSink>) {
    let mut s = Chapter::new(
        &narration(paragraphs, stretch),
        1,
        2,
        BLACK,
        Options { lint: false },
        Some(sink),
    );
    s.header(
        &here!(),
        Header {
            heading: "A request reaches the server.",
            metaphor: "a letter",
            ambient_motion: "off",
        },
    );
    for _ in 0..paragraphs {
        paragraph(&mut s);
    }
    s.finish().unwrap();
}

/// A sink that draws nothing: the cost of the moves alone.
struct Nothing;
impl FrameSink for Nothing {
    fn frame(&mut self, _: &[Mob], _: Option<f64>) {}
}

/// Runs the moves of the workload and records no frame.
pub fn moves(paragraphs: usize, stretch: f64) {
    run(paragraphs, stretch, Box::new(Nothing));
}

/// Runs the moves of the workload and records their frames.
pub fn recorded(paragraphs: usize, stretch: f64) -> Recording {
    let recording = Rc::new(RefCell::new(Recording::default()));
    run(paragraphs, stretch, Box::new(Recorder(recording.clone())));
    Rc::try_unwrap(recording).ok().expect("one owner").into_inner()
}

/// A shape that code draws again: from a box that moves and a number that rises from 0 to 1.
type Draw = fn(&Mob, f64) -> Mob;

/// The shapes of [`redraw`], by their names: an arrow, a label and a brace at the box, and a curve of 121 points.
pub const REDRAWS: [(&str, Draw); 4] = [
    ("arrow", |m, _| arrow([-3.0, -2.0], m.get_left(), ArrowOpts::default())),
    ("label", |m, _| {
        text("label", 24.0, WHITE).expect("the house font").next_to(m, [0.0, 1.0], 0.25)
    }),
    ("brace", |m, _| brace(m, [0.0, -1.0], 0.2, 2.0).expect("a brace").0),
    ("curve", |_, k| {
        let at = |i: u32| f64::from(i) * 0.05;
        let points: Vec<_> =
            (0..=120).map(|i| [at(i) - 3.0, (at(i) * (1.0 + 2.0 * k)).sin()]).collect();
        let curve = Mob::group([]);
        curve.set_points_smoothly(&points);
        curve
    }),
];

/// A chapter with one play, in which `draw` draws a shape again on each step (none: nothing is drawn again), with its
/// frames recorded: the number of times that `draw` ran.
pub fn redraw(draw: Option<Draw>) -> usize {
    let steps = Rc::new(Cell::new(0));
    let recording = Rc::new(RefCell::new(Recording::default()));
    let sink = Box::new(Recorder(recording));
    let mut s = Chapter::new(&narration(1, 1.0), 1, 2, BLACK, Options { lint: false }, Some(sink));
    s.header(
        &here!(),
        Header {
            heading: "A request reaches the server.",
            metaphor: "a letter",
            ambient_motion: "off",
        },
    );
    s.paragraph(&here!(), vec![]).unwrap();
    s.say(&here!(), SENTENCES[0]).unwrap();
    s.show(&here!(), "a box moves", Some("4s")).unwrap();
    let boxed = rectangle(1.0, 1.0).move_to([-1.0, 0.0]);
    let progress = ValueTracker::new(0.0);
    s.add(&boxed);
    if let Some(draw) = draw {
        let (steps, boxed, progress) = (steps.clone(), boxed.clone(), progress.clone());
        s.add(&always_redraw(move || {
            steps.set(steps.get() + 1);
            draw(&boxed, progress.get_value())
        }));
    }
    let shifted = animate(&boxed, |m| {
        m.shift([4.0, 1.0]);
    });
    s.play(&here!(), vec![shifted, progress.animate_to(1.0)].run_time(4.0)).unwrap();
    for sentence in &SENTENCES[1..] {
        s.say(&here!(), sentence).unwrap();
    }
    s.finish().unwrap();
    steps.get()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_chapter_records_frames_and_makes_a_scene() {
        let r = recorded(1, 1.0);
        assert!(r.frames() > 100);
        let scene = r.scene([0.0, 0.0, 0.0]);
        assert_eq!(scene.seconds, r.frames() as f64 / aula_timing::FPS);
        assert!(scene.layers.len() > 10);
    }

    #[test]
    fn a_longer_narration_gives_more_frames() {
        assert!(recorded(1, 4.0).frames() > recorded(1, 1.0).frames() * 3);
    }
}
