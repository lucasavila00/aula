//! The spans of the light and the focus of the camera in the timeline of a chapter: the music is quieter there.

use aula_mobject::Mob;
use aula_mobject::anim::{animate, fade_in};
use aula_mobject::camera_effect::{self, CameraEffect};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_stage::{Chapter, Header};
use aula_timing::Narration;
use aula_timing::narration::{Cue, Word};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    };
}

fn label(content: &str) -> Mob {
    text(content, 24.0, WHITE).expect("the house font")
}

/// A heading of 2 s, and a paragraph of five sentences of 4 s from 3 s on, at 24 kHz.
fn narration() -> Narration {
    let words = (0..5).flat_map(|say| {
        let start = 72_000 + say * 96_000;
        [("It", start), ("moves.", start + 24_000)]
    });
    let words = words.map(|(text, start_frame)| Word { text: text.into(), start_frame }).collect();
    let cue = |text: &str, speech_start_frame, end_frame, words| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame: speech_start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    Narration {
        sample_rate: 24_000.0,
        end_frame: 576_000,
        cues: vec![
            cue("A heading.", 0, 48_000, vec![]),
            cue(&["It moves."; 5].join(" "), 72_000, 552_000, words),
        ],
    }
}

/// The light comes on a part in the third move, `second` is on another part in the fourth one, and the fifth one ends
/// it: one span, from the start of the third move to the end of the fifth one.
fn check_one_span(second: CameraEffect) {
    let options = aula_stage::Options { lint: false };
    let mut s = Chapter::new(&narration(), 1, 3, BLACK, options, None);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "off" });
    s.paragraph_with_lead(&here!(), vec![], 0.0, None).unwrap();
    let (one, two) = (label("one"), label("two"));
    let frame = s.camera_frame();
    let auto =
        |effect, part: &Mob| camera_effect::auto(effect, std::slice::from_ref(part)).unwrap();
    let mut next = vec![auto(second, &two)];
    if second != CameraEffect::Light {
        next.push(camera_effect::restore(CameraEffect::Light));
    }
    let moves = [
        vec![fade_in(&one), fade_in(&two)],
        vec![animate(&frame, |frame| {
            frame.scale(0.8);
        })],
        vec![auto(CameraEffect::Light, &one)],
        next,
        vec![camera_effect::restore(second)],
    ];
    for play in moves {
        s.say(&here!(), "It moves.").unwrap();
        s.show(&here!(), "a part changes", Some("25%")).unwrap();
        s.play(&here!(), play).unwrap();
    }
    s.finish().unwrap();
    let timeline = s.timeline();
    let start = timeline.clock.sample(timeline.moves[2]);
    // A move is 25% of 4 s.
    let end = timeline.clock.sample(timeline.moves[4]) + 24_000;
    assert_eq!(timeline.lights, [(start, end)]);
}

#[test]
fn the_light_from_part_to_part_is_one_span_of_the_timeline() {
    check_one_span(CameraEffect::Light);
}

#[test]
fn a_light_and_then_a_focus_are_one_span_of_the_timeline() {
    check_one_span(CameraEffect::Focus);
}
