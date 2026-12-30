//! The narration of the tests, and the place of a call.

use aula_timing::Narration;
use aula_timing::narration::{Cue, Word};

/// The place of the call: this test file and line.
macro_rules! here {
    () => {
        aula_diagnostic::Location::new(file!(), line!(), column!())
    };
}

/// The narration of chapter 1 at 24 kHz, 10 s in all: a heading cue (2 s), and a paragraph cue of two
/// says. At 60 frames a second, the first word is frame 130 and the first word of the second say is
/// frame 355.
pub fn narration() -> Narration {
    let text = "A line ends there. It then restarts.";
    let cue = |text: &str, start_frame, speech_start_frame, end_frame, words| Cue {
        sentences: vec![],
        text: text.into(),
        spoken: None,
        start_frame,
        speech_start_frame,
        end_frame,
        words,
    };
    let starts = [52000, 62000, 82000, 102000, 142000, 152000, 172000];
    let words = aula_timing::words(text)
        .into_iter()
        .zip(starts)
        .map(|(text, start_frame)| Word { text: text.into(), start_frame })
        .collect();
    Narration {
        sample_rate: 24000.0,
        end_frame: 240000,
        cues: vec![
            cue("A heading.", 0, 2000, 42000, vec![]),
            cue(text, 48000, 52000, 232000, words),
        ],
    }
}
