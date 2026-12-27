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

use serde::Deserialize;

use crate::chapter::Chapter;
use aula_diagnostic::Location;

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

/// The longer of `best` and `next`: `best` on a tie.
fn longer(best: Option<Stretch>, next: Stretch) -> Option<Stretch> {
    match best {
        Some(b) if b.seconds >= next.seconds => Some(b),
        _ => Some(next),
    }
}

impl Chapter {
    /// The render pass: for each paragraph that the narrator counted, the words that it spoke,
    /// the seconds of its speech and its `paragraph` item.
    pub(crate) fn paragraph_words(&self) -> Vec<(usize, f64, Option<Location>)> {
        self.written
            .paragraphs
            .iter()
            .enumerate()
            .filter_map(|(i, p)| {
                let cue = self.cues.get(i + 1)?;
                let words = cue.spoken?;
                let seconds = self.clock.seconds(cue.end_frame - cue.speech_start_frame);
                Some((words, seconds, p.place.clone()))
            })
            .collect()
    }

    /// The render pass, at the end of the chapter: its pace. None for the title card and for
    /// a narration that the narrator did not count.
    pub(crate) fn measure_pace(&self) -> Option<Pace> {
        if self.chapter == 0 {
            return None;
        }
        let words = self.cues.iter().map(|c| c.spoken).sum::<Option<usize>>()?;
        let seconds = |frames: i64| self.clock.frame_seconds(frames);
        let total = self.chapter_frames + self.delay;
        // The frames of the waits before audio sample `sample` (and of a clip at it: its
        // silence comes after the clip).
        let before = |sample: i64| -> i64 {
            self.waits
                .iter()
                .filter(|w| w.at < sample || (w.clip && w.at == sample))
                .map(|w| w.frames)
                .sum()
        };
        // The item of cue `k`: the heading of the chapter, or its paragraph.
        let item = |k: usize| -> Option<Location> {
            match k {
                0 => self.written.place.clone(),
                _ => self.written.paragraphs.get(k - 1).and_then(|p| p.place.clone()),
            }
        };
        let speech_start = |k: usize| {
            self.cues[k].words.first().map_or(self.cues[k].speech_start_frame, |w| w.start_frame)
        };
        // The silences between the speech of the cues, in audio samples, with their items.
        let mut gaps: Vec<(i64, i64, Option<Location>)> = vec![];
        if !self.cues.is_empty() {
            gaps.push((0, speech_start(0), item(0)));
        }
        for k in 0..self.cues.len() {
            let end = self.cues[k].end_frame;
            let next = if k + 1 < self.cues.len() {
                speech_start(k + 1)
            } else {
                self.narration.end_frame
            };
            gaps.push((end, next.max(end), item(k)));
        }
        let mut silence = 0;
        let mut longest = None;
        let mut used = vec![false; self.waits.len()];
        for (a, b, place) in gaps {
            let mut frames = self.frame_of(b) - self.frame_of(a);
            for (w, u) in self.waits.iter().zip(used.iter_mut()) {
                if !w.clip && !*u && a <= w.at && w.at <= b {
                    frames += w.frames;
                    *u = true;
                }
            }
            if frames <= 0 {
                continue;
            }
            silence += frames;
            let at = seconds(self.frame_of(a) + before(a));
            longest = longer(longest, Stretch { seconds: seconds(frames), at, place });
        }
        // A wait in the speech of a cue (at the first word of a say) is a silence of its own.
        for (w, _) in self.waits.iter().zip(&used).filter(|(w, u)| !w.clip && !**u) {
            silence += w.frames;
            let at = seconds(self.frame_of(w.at) + before(w.at));
            longest =
                longer(longest, Stretch { seconds: seconds(w.frames), at, place: w.place.clone() });
        }
        // The picture changes at the chapter start (the card) and at each move start.
        let changes: Vec<(i64, Option<Location>)> =
            std::iter::once((0, self.written.place.clone()))
                .chain(self.starts.iter().copied().zip(self.start_places.iter().cloned().map(Some)))
                .collect();
        let mut still = None;
        for (i, (start, place)) in changes.iter().enumerate() {
            let end = changes.get(i + 1).map_or(total, |c| c.0);
            still = longer(
                still,
                Stretch {
                    seconds: seconds(end - start),
                    at: seconds(*start),
                    place: place.clone(),
                },
            );
        }
        let moves = self.starts.len();
        let waits: Vec<i64> = self.waits.iter().filter(|w| !w.clip).map(|w| w.frames).collect();
        Some(Pace {
            seconds: seconds(total),
            words,
            silence: seconds(silence),
            longest_paragraph: self.paragraph_words().into_iter().fold(
                None,
                |best, (words, s, place)| match best {
                    Some(Paragraph { words: w, .. }) if w >= words => best,
                    _ => Some(Paragraph { words, seconds: s, place }),
                },
            ),
            longest_silence: longest,
            longest_still: still,
            shots: moves.saturating_sub(1),
            shot_seconds: match (self.starts.first(), self.starts.last()) {
                (Some(first), Some(last)) => seconds(last - first),
                _ => 0.0,
            },
            waits: waits.len(),
            wait_seconds: seconds(waits.iter().sum()),
        })
    }
}
