//! How the render pass measures the [`Pace`] of a chapter: from the narration, its waits and the starts of its moves.

use aula_diagnostic::Location;
use aula_timing::pace::{Pace, Paragraph, Stretch};

use crate::chapter::Chapter;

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
