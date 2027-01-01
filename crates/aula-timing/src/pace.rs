//! The pace of a chapter and of a video, on the narrator's clock (#811): how fast the narrator
//! speaks, how long its paragraphs and its silences are, and how often the picture changes.
//! `aula timeline` prints it. The density rules of a kit (`long-paragraph` and `fast-chapter`
//! of `@beff/aula-method`) use the same numbers.
//!
//! The clock is the clock of the picture: the narration with its pauses and its waits. The
//! words are the words that the narrator spoke ([`crate::narration::NarrationCue::spoken`]: a number is
//! its words). A narration that the narrator did not count (an estimate) has no pace.
//!
//! - **Speech** is the time from the first word of a cue to the end of its speech. **Silence**
//!   is the rest: the pauses between the cues and the waits of the narration for a move. The
//!   clip of an `embed` has its own sound: it is neither.
//! - A **still picture** is the time from one move start to the next (or to the chapter end).
//!   The chapter start (its card) counts as a change of the picture.
//! - A **shot** is the time between the starts of two moves that follow each other.

use aula_diagnostic::Location;
use serde::{Deserialize, Serialize};

/// The length of a stretch of a chapter, where it starts and its chapter line.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PaceStretch {
    /// Its length in seconds.
    pub seconds: f64,
    /// Where it starts: seconds from the start of its chapter, on the clock of the picture.
    pub at: f64,
    /// The item where it starts: for a silence, the heading or the paragraph before it, or the
    /// move that the narration waits for; for a still picture, the move that starts it (the
    /// heading of the chapter for the chapter start).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<Location>,
}

/// The paragraph that speaks the most words.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
pub struct PaceParagraph {
    /// The words that the narrator spoke.
    pub words: usize,
    /// The seconds of its speech.
    pub seconds: f64,
    /// Its `paragraph` item.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub place: Option<Location>,
}

/// The pace of one chapter, or of a video ([`Pace::video`]).
#[derive(Clone, Debug, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pace {
    /// The length in seconds: the speech, the pauses and the waits. A card that nobody speaks is not in it:
    /// it has no words, and its silence is no pause of the narration.
    pub seconds: f64,
    /// The words that the narrator spoke: those of the heading, when it is spoken, and of the paragraphs.
    pub words: usize,
    /// The words a minute over this length, pauses and waits included ([`words_a_minute`]).
    pub words_a_minute: f64,
    /// The seconds of silence: the pauses between the cues and the waits for the moves.
    pub silence: f64,
    /// The share of the length with no speech, from 0 to 1 ([`silence_share`]).
    pub silence_share: f64,
    /// The paragraph that speaks the most words (the first of equal ones).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub longest_paragraph: Option<PaceParagraph>,
    /// The longest silence (the first of equal ones).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub longest_silence: Option<PaceStretch>,
    /// The longest time with no move start (the first of equal ones).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub longest_still: Option<PaceStretch>,
    /// The number of shots: the gaps between the starts of two moves that follow each other.
    pub shots: usize,
    /// The seconds of all the shots.
    pub shot_seconds: f64,
    /// The mean seconds of a shot: none with fewer than two moves ([`mean_shot`]).
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub mean_shot: Option<f64>,
    /// The number of waits of the narration for a move.
    pub waits: usize,
    /// The seconds of these waits.
    pub wait_seconds: f64,
}

/// The words a minute of `words` words in `seconds` seconds (0 for no length).
pub fn words_a_minute(words: usize, seconds: f64) -> f64 {
    if seconds > 0.0 { words as f64 * 60.0 / seconds } else { 0.0 }
}

/// The share of `silence` seconds in `seconds` seconds, from 0 to 1 (0 for no length).
pub fn silence_share(silence: f64, seconds: f64) -> f64 {
    if seconds > 0.0 { silence / seconds } else { 0.0 }
}

/// The mean seconds of `shots` shots of `shot_seconds` seconds: the mean time between the starts
/// of two moves. None with no shot.
pub fn mean_shot(shots: usize, shot_seconds: f64) -> Option<f64> {
    (shots > 0).then(|| shot_seconds / shots as f64)
}

impl Pace {
    /// The pace of a video from the pace of its chapters: the sums, and the longest of each
    /// chapter (the first of equal ones). A stretch keeps the time and the line of its chapter.
    pub fn video(chapters: &[Pace]) -> Pace {
        let longest = |key: fn(&Pace) -> Option<&PaceStretch>| {
            chapters.iter().filter_map(key).fold(None::<&PaceStretch>, |best, s| match best {
                Some(b) if b.seconds >= s.seconds => Some(b),
                _ => Some(s),
            })
        };
        let seconds = chapters.iter().map(|c| c.seconds).sum();
        let words = chapters.iter().map(|c| c.words).sum();
        let silence = chapters.iter().map(|c| c.silence).sum();
        let shots = chapters.iter().map(|c| c.shots).sum();
        let shot_seconds = chapters.iter().map(|c| c.shot_seconds).sum();
        Pace {
            seconds,
            words,
            words_a_minute: words_a_minute(words, seconds),
            silence,
            silence_share: silence_share(silence, seconds),
            longest_paragraph: chapters
                .iter()
                .filter_map(|c| c.longest_paragraph.as_ref())
                .fold(None::<&PaceParagraph>, |best, p| match best {
                    Some(b) if b.words >= p.words => Some(b),
                    _ => Some(p),
                })
                .cloned(),
            longest_silence: longest(|c| c.longest_silence.as_ref()).cloned(),
            longest_still: longest(|c| c.longest_still.as_ref()).cloned(),
            shots,
            shot_seconds,
            mean_shot: mean_shot(shots, shot_seconds),
            waits: chapters.iter().map(|c| c.waits).sum(),
            wait_seconds: chapters.iter().map(|c| c.wait_seconds).sum(),
        }
    }
}
