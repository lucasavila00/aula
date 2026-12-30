//! The pace of a chapter and of a video, on the narrator's clock (#811): how fast the narrator
//! speaks, how long its paragraphs and its silences are, and how often the picture changes.
//! `aula timeline` prints it. The density rules of a kit (`long-paragraph` and `fast-chapter`
//! of `@beff/aula-method`) use the same numbers.
//!
//! The clock is the clock of the picture: the narration with its pauses and its waits. The
//! words are the words that the narrator spoke ([`crate::narration::Cue::spoken`]: a number is
//! its words). A narration that the narrator did not count (an estimate) has no pace.
//!
//! - **Speech** is the time from the first word of a cue to the end of its speech. **Silence**
//!   is the rest: the pauses between the cues and the waits of the narration for a move. The
//!   clip of an `embed` has its own sound: it is neither.
//! - A **still picture** is the time from one move start to the next (or to the chapter end).
//!   The chapter start (its card) counts as a change of the picture.
//! - A **shot** is the time between the starts of two moves that follow each other.

use aula_diagnostic::Location;
use serde::Deserialize;

/// The length of a stretch of a chapter, where it starts and its chapter line.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Stretch {
    /// Its length in seconds.
    pub seconds: f64,
    /// Where it starts: seconds from the start of its chapter, on the clock of the picture.
    pub at: f64,
    /// The item where it starts: for a silence, the heading or the paragraph before it, or the
    /// move that the narration waits for; for a still picture, the move that starts it (the
    /// heading of the chapter for the chapter start).
    pub place: Option<Location>,
}

/// The paragraph that speaks the most words.
#[derive(Clone, Debug, PartialEq, Deserialize)]
pub struct Paragraph {
    /// The words that the narrator spoke.
    pub words: usize,
    /// The seconds of its speech.
    pub seconds: f64,
    /// Its `paragraph` item.
    pub place: Option<Location>,
}

/// The pace of one chapter, or of a video ([`Pace::video`]).
#[derive(Clone, Debug, PartialEq, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Pace {
    /// The length in seconds: the speech, the pauses and the waits.
    pub seconds: f64,
    /// The words that the narrator spoke: the heading and the paragraphs.
    pub words: usize,
    /// The seconds of silence: the pauses between the cues and the waits for the moves.
    pub silence: f64,
    /// The paragraph that speaks the most words (the first of equal ones).
    pub longest_paragraph: Option<Paragraph>,
    /// The longest silence (the first of equal ones).
    pub longest_silence: Option<Stretch>,
    /// The longest time with no move start (the first of equal ones).
    pub longest_still: Option<Stretch>,
    /// The number of shots: the gaps between the starts of two moves that follow each other.
    pub shots: usize,
    /// The seconds of all the shots.
    pub shot_seconds: f64,
    /// The number of waits of the narration for a move.
    pub waits: usize,
    /// The seconds of these waits.
    pub wait_seconds: f64,
}

impl Pace {
    /// The words a minute over the full length, pauses and waits included (0 for no length).
    pub fn words_a_minute(&self) -> f64 {
        if self.seconds > 0.0 { self.words as f64 * 60.0 / self.seconds } else { 0.0 }
    }

    /// The share of the length with no speech, from 0 to 1 (0 for no length).
    pub fn silence_share(&self) -> f64 {
        if self.seconds > 0.0 { self.silence / self.seconds } else { 0.0 }
    }

    /// The mean seconds of a shot: the mean time between the starts of two moves. None with
    /// fewer than two moves.
    pub fn mean_shot(&self) -> Option<f64> {
        (self.shots > 0).then(|| self.shot_seconds / self.shots as f64)
    }

    /// The pace of a video from the pace of its chapters: the sums, and the longest of each
    /// chapter (the first of equal ones). A stretch keeps the time and the line of its chapter.
    pub fn video(chapters: &[Pace]) -> Pace {
        let longest = |key: fn(&Pace) -> Option<&Stretch>| {
            chapters.iter().filter_map(key).fold(None::<&Stretch>, |best, s| match best {
                Some(b) if b.seconds >= s.seconds => Some(b),
                _ => Some(s),
            })
        };
        Pace {
            seconds: chapters.iter().map(|c| c.seconds).sum(),
            words: chapters.iter().map(|c| c.words).sum(),
            silence: chapters.iter().map(|c| c.silence).sum(),
            longest_paragraph: chapters
                .iter()
                .filter_map(|c| c.longest_paragraph.as_ref())
                .fold(None::<&Paragraph>, |best, p| match best {
                    Some(b) if b.words >= p.words => Some(b),
                    _ => Some(p),
                })
                .cloned(),
            longest_silence: longest(|c| c.longest_silence.as_ref()).cloned(),
            longest_still: longest(|c| c.longest_still.as_ref()).cloned(),
            shots: chapters.iter().map(|c| c.shots).sum(),
            shot_seconds: chapters.iter().map(|c| c.shot_seconds).sum(),
            waits: chapters.iter().map(|c| c.waits).sum(),
            wait_seconds: chapters.iter().map(|c| c.wait_seconds).sum(),
        }
    }
}
