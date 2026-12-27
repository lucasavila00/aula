//! The spans of the light of the camera in the timeline of a chapter: the music is quieter there.

use aula_mobject::anim::{animate, fade_in};
use aula_mobject::color::{BLACK, WHITE};
use aula_mobject::text::text;
use aula_mobject::{Mob, camera_light};
use aula_stage::narration::{Cue, Word};
use aula_stage::{Chapter, Header, Narration};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_stage::Place::new(file!(), line!(), column!())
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

#[test]
fn the_light_from_part_to_part_is_one_span_of_the_timeline() {
    let options = aula_stage::Options { lint: false };
    let mut s = Chapter::new(&narration(), 1, 3, BLACK, options, None);
    s.header(&here!(), Header { heading: "A heading", metaphor: "a sheet", ambient_motion: "off" });
    s.paragraph_with_lead(&here!(), vec![], 0.0, None).unwrap();
    let (one, two) = (label("one"), label("two"));
    let frame = s.camera_frame();
    let moves = [
        vec![fade_in(&one), fade_in(&two)],
        vec![animate(&frame, |frame| {
            frame.scale(0.8);
        })],
        vec![camera_light::auto(std::slice::from_ref(&one)).unwrap()],
        vec![camera_light::auto(std::slice::from_ref(&two)).unwrap()],
        vec![camera_light::restore()],
    ];
    for play in moves {
        s.say(&here!(), "It moves.").unwrap();
        s.show(&here!(), "a part changes", Some("25%")).unwrap();
        s.play(&here!(), play).unwrap();
    }
    s.finish().unwrap();
    let timeline = s.timeline();
    // From the start of the third move to the end of the fifth one, which is 25% of 4 s.
    let start = timeline.clock.sample(timeline.moves[2]);
    let end = timeline.clock.sample(timeline.moves[4]) + 24_000;
    assert_eq!(timeline.lights, [(start, end)]);
}
