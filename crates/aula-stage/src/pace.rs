//! How the render pass measures the [`Pace`] of a chapter: from the narration, its waits and the starts of its moves.

use aula_diagnostic::Location;
use aula_timing::pace::{
    Pace, PaceParagraph, PaceStretch, mean_shot, silence_share, words_a_minute,
};

use crate::chapter::Chapter;

/// The longer of `best` and `next`: `best` on a tie.
fn longer(best: Option<PaceStretch>, next: PaceStretch) -> Option<PaceStretch> {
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
                let seconds = self.clock.seconds(cue.end - cue.speech_start);
                Some((words, seconds, p.place.clone()))
            })
            .collect()
    }

    /// The render pass, at the end of the chapter: its pace. None for a chapter with no paragraph (an intro that is only the
    /// title) and for a narration that the narrator did not count. A card that nobody speaks is not in it, and the title of the video is
    /// not in it: the pace starts at the first word after them.
    pub(crate) fn measure_pace(&self) -> Option<Pace> {
        if self.written.paragraphs.is_empty() {
            return None;
        }
        let title = usize::from(self.is_intro());
        let words = self.cues.iter().skip(title).map(|c| c.spoken).sum::<Option<usize>>()?;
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
        let speech_start =
            |k: usize| self.cues[k].words.first().map_or(self.cues[k].speech_start, |w| w.start);
        // The silences between the speech of the cues, in audio samples, with their items. The first one is before the first
        // word.
        let mut gaps: Vec<(i64, i64, Option<Location>)> = vec![];
        let (mut end, mut last) = (0, 0);
        for k in (title..self.cues.len()).filter(|&k| self.cues[k].has_speech()) {
            gaps.push((end, speech_start(k).max(end), item(last)));
            (end, last) = (self.cues[k].end, k);
        }
        if !self.cues.is_empty() {
            gaps.push((end, self.narration.end.max(end), item(last)));
        }
        let mut silence = 0;
        let mut longest = None;
        let mut used = vec![false; self.waits.len()];
        // The frames to the first word after the title, or after a card that nobody speaks: they are no part of its pace.
        let no_card = self.is_intro() || self.cues.first().is_some_and(|cue| !cue.has_speech());
        let mut card = 0;
        for (n, (a, b, place)) in gaps.into_iter().enumerate() {
            let mut frames = self.frame_of(b) - self.frame_of(a);
            for (w, u) in self.waits.iter().zip(used.iter_mut()) {
                if !w.clip && !*u && a <= w.at && w.at <= b {
                    frames += w.frames;
                    *u = true;
                }
            }
            if no_card && n == 0 {
                card = frames;
                continue;
            }
            if frames <= 0 {
                continue;
            }
            silence += frames;
            let at = seconds(self.frame_of(a) + before(a));
            longest = longer(longest, PaceStretch { seconds: seconds(frames), at, place });
        }
        // A wait in the speech of a cue (at the first word of a say) is a silence of its own.
        for (w, _) in self.waits.iter().zip(&used).filter(|(w, u)| !w.clip && !**u) {
            silence += w.frames;
            let at = seconds(self.frame_of(w.at) + before(w.at));
            longest = longer(
                longest,
                PaceStretch { seconds: seconds(w.frames), at, place: w.place.clone() },
            );
        }
        // The picture changes at the chapter start (the card) and at each move start. The title is not in the pace.
        let first = if self.is_intro() { (card, item(1)) } else { (0, item(0)) };
        let changes: Vec<(i64, Option<Location>)> = std::iter::once(first)
            .chain(self.starts.iter().copied().zip(self.start_places.iter().cloned().map(Some)))
            .collect();
        let mut still = None;
        for (i, (start, place)) in changes.iter().enumerate() {
            let end = changes.get(i + 1).map_or(total, |c| c.0);
            still = longer(
                still,
                PaceStretch {
                    seconds: seconds(end - start),
                    at: seconds(*start),
                    place: place.clone(),
                },
            );
        }
        let moves = self.starts.len();
        let waits: Vec<i64> = self.waits.iter().filter(|w| !w.clip).map(|w| w.frames).collect();
        let length = seconds(total - card);
        let silence = seconds(silence);
        let shots = moves.saturating_sub(1);
        let shot_seconds = match (self.starts.first(), self.starts.last()) {
            (Some(first), Some(last)) => seconds(last - first),
            _ => 0.0,
        };
        Some(Pace {
            seconds: length,
            words,
            words_a_minute: words_a_minute(words, length),
            silence,
            silence_share: silence_share(silence, length),
            longest_paragraph: self.paragraph_words().into_iter().fold(
                None,
                |best, (words, s, place)| match best {
                    Some(PaceParagraph { words: w, .. }) if w >= words => best,
                    _ => Some(PaceParagraph { words, seconds: s, place }),
                },
            ),
            longest_silence: longest,
            longest_still: still,
            shots,
            shot_seconds,
            mean_shot: mean_shot(shots, shot_seconds),
            waits: waits.len(),
            wait_seconds: seconds(waits.iter().sum()),
        })
    }
}
