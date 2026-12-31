//! The timeline of a chapter that ran: the render pass knows its narration, its waits and its clips. How a wait moves the
//! speech is here only.

use aula_timing::Clock;
use aula_timing::narration::{Cue, Narration, Sentence, Word, sample_at};
use aula_timing::timeline::{ChapterTimeline, Clip, CuePlace, Piece};

use crate::chapter::Chapter;

impl Chapter {
    /// The timeline of the chapter (the render pass, after [`Chapter::finish`]).
    pub fn timeline(&self) -> ChapterTimeline {
        let waits = self.waits();
        let clock = self.clock;
        ChapterTimeline {
            clock,
            samples: whole(
                self.narration.end_frame + waits.iter().map(|w| w.1).sum::<i64>(),
                clock.rate,
            ),
            frames: self.frames_drawn() as i64,
            narration: delayed(&self.narration, &waits),
            cues: places(&self.narration, &waits),
            clips: self
                .played()
                .iter()
                .map(|p| Clip {
                    path: p.path.clone(),
                    image: p.image.clone(),
                    kind: p.kind,
                    at: p.start,
                    samples: clock.sample(p.frames),
                    frame: clock.frame(p.start),
                    frames: p.frames,
                    seconds: clock.frame_seconds(p.frames),
                })
                .collect(),
            moves: self.starts.clone(),
            lights: self
                .lights
                .iter()
                .map(|lit| (clock.sample(lit.start), clock.sample(lit.end)))
                .collect(),
        }
    }
}

/// `narration` with silence in it: `waits` are `(sample, samples)`, each `samples` of
/// silence before audio sample `sample`. Each time at or after a wait comes later by it.
pub(crate) fn delayed(narration: &Narration, waits: &[(i64, i64)]) -> Narration {
    let shift = |at: i64| at + waits.iter().filter(|w| w.0 <= at).map(|w| w.1).sum::<i64>();
    Narration {
        sample_rate: narration.sample_rate,
        end_frame: shift(narration.end_frame),
        cues: narration
            .cues
            .iter()
            .map(|c| Cue {
                text: c.text.clone(),
                spoken: c.spoken,
                start_frame: shift(c.start_frame),
                speech_start_frame: shift(c.speech_start_frame),
                end_frame: shift(c.end_frame),
                words: c
                    .words
                    .iter()
                    .map(|w| Word { start_frame: shift(w.start_frame), ..w.clone() })
                    .collect(),
                sentences: c
                    .sentences
                    .iter()
                    .map(|s| Sentence { word: s.word, start_frame: shift(s.start_frame) })
                    .collect(),
            })
            .collect(),
    }
}

/// Audio sample where the narration waits for word number `word` of `cue`: the start of the
/// samples of its sentence when the word starts a sentence, so a wait never comes between the
/// start of a sentence (its soft onset) and its first word. Any other word: its own sample
/// ([`sample_at`]).
pub(crate) fn wait_sample(cue: &Cue, word: usize) -> i64 {
    cue.sentences
        .iter()
        .find(|s| s.word == word)
        .map_or_else(|| sample_at(cue, word), |s| s.start_frame)
}

/// The place of each cue of `narration` (before the waits) with the waits `waits` (`(sample,
/// samples)`). A wait at the first sample of a speech is before it; a wait at or after its end is
/// after it.
fn places(narration: &Narration, waits: &[(i64, i64)]) -> Vec<CuePlace> {
    let mut waits = waits.to_vec();
    waits.sort_by_key(|w| w.0);
    narration
        .cues
        .iter()
        .map(|cue| {
            let (start, end) = (cue.speech_start_frame, cue.end_frame);
            let before: i64 = waits.iter().filter(|w| w.0 <= start).map(|w| w.1).sum();
            let at = start + before;
            let mut pieces = vec![];
            let (mut from, mut to) = (0, at);
            for &(sample, samples) in waits.iter().filter(|w| w.0 > start && w.0 < end) {
                let cut = sample - start;
                pieces.push(Piece { from, at: to, samples: cut - from });
                to += cut - from + samples;
                from = cut;
            }
            pieces.push(Piece { from, at: to, samples: end - start - from });
            let last = pieces.last().map_or(at, |p| p.at + p.samples);
            CuePlace { at, samples: last - at, pieces }
        })
        .collect()
}

/// The least frame rate of `aula export`: a frame of 30 fps is two frames of 60 fps.
const LEAST_FPS: f64 = 30.0;

/// `samples` rounded up to a whole frame of each frame rate of the export. Each chapter of a video
/// then starts on a frame, so the length of a chapter does not change the frames of the next one.
fn whole(samples: i64, rate: f64) -> i64 {
    let clock = Clock { rate, fps: LEAST_FPS };
    clock.sample(clock.cover(clock.seconds(samples)))
}

#[cfg(test)]
mod tests {
    use aula_timing::FPS;
    use aula_timing::timeline::video;

    use super::*;

    fn cue(start: i64, end: i64) -> Cue {
        Cue {
            text: "A b.".into(),
            start_frame: start,
            speech_start_frame: start,
            end_frame: end,
            words: vec![],
            spoken: None,
            sentences: vec![],
        }
    }

    /// The samples of a mix of speeches by their pieces, in silence of `length`.
    fn mixed(places: &[CuePlace], speeches: &[Vec<f32>], length: i64) -> Vec<f32> {
        let mut out = vec![0.0; length as usize];
        for (place, speech) in places.iter().zip(speeches) {
            for p in &place.pieces {
                let from = p.from as usize;
                out[p.at as usize..(p.at + p.samples) as usize]
                    .copy_from_slice(&speech[from..from + p.samples as usize]);
            }
        }
        out
    }

    #[test]
    fn a_wait_is_before_in_or_after_a_speech() {
        let cues = vec![cue(10, 50), cue(60, 90)];
        let n = Narration { sample_rate: 1000.0, end_frame: 100, cues };
        // Before the first speech, at its start, inside it, at its end, and after the last.
        let waits = [(5, 1), (10, 2), (30, 4), (50, 8), (95, 16)];
        let places = places(&n, &waits);
        assert_eq!(places[0].at, 13);
        assert_eq!(
            places[0].pieces,
            [Piece { from: 0, at: 13, samples: 20 }, Piece { from: 20, at: 37, samples: 20 }]
        );
        assert_eq!(places[0].samples, 44);
        assert_eq!(places[1].at, 60 + 1 + 2 + 4 + 8);
        for (place, c) in places.iter().zip(&n.cues) {
            let total: i64 = place.pieces.iter().map(|p| p.samples).sum();
            assert_eq!(total, c.end_frame - c.speech_start_frame);
        }
        // The mix of the speeches by their pieces is the narration with the waits.
        let speech = |c: &Cue| (c.speech_start_frame..c.end_frame).map(|s| s as f32).collect();
        let speeches: Vec<Vec<f32>> = n.cues.iter().map(speech).collect();
        let length = 100 + 31;
        let out = mixed(&places, &speeches, length);
        let delayed = delayed(&n, &waits);
        assert_eq!(out[delayed.cues[1].speech_start_frame as usize], 60.0);
        assert_eq!(out[37], 30.0);
        assert_eq!(out[36], 0.0);
    }

    #[test]
    fn a_wait_is_at_the_start_of_a_sentence_or_at_its_word() {
        let word = |text: &str, start_frame| Word { text: text.into(), start_frame };
        let words =
            vec![word("A", 100), word("line", 300), word("ends", 800), word("there.", 1200)];
        let worded = Cue { text: "A line ends there.".into(), words, ..cue(100, 1900) };
        let mut c = worded.clone();
        c.sentences =
            vec![Sentence { word: 0, start_frame: 40 }, Sentence { word: 2, start_frame: 700 }];
        assert_eq!(wait_sample(&c, 0), 40);
        assert_eq!(wait_sample(&c, 2), 700);
        // A word that does not start a sentence, and the end of the speech.
        assert_eq!(wait_sample(&c, 1), 300);
        assert_eq!(wait_sample(&c, 4), 1900);
        // With no sentences, each wait is at its word.
        assert_eq!(wait_sample(&worded, 0), 100);
    }

    #[test]
    fn a_chapter_is_a_whole_number_of_frames_so_the_next_one_keeps_its_frames() {
        assert_eq!([0, 1, 800, 801].map(|n| whole(n, 24_000.0)), [0, 800, 800, 1600]);
        for fps in [30.0, 60.0] {
            let frames = |before: i64| {
                let before = drawn(24_000.0, whole(before, 24_000.0), 60);
                let chapter = drawn(24_000.0, whole(23_700, 24_000.0), 59);
                video(&[before, chapter], fps).chapters[1].frames.clone()
            };
            for before in [1, 24_399, 24_600, 25_001] {
                assert_eq!(frames(before), frames(0));
            }
        }
    }

    fn drawn(rate: f64, samples: i64, frames: i64) -> ChapterTimeline {
        ChapterTimeline {
            clock: Clock { rate, fps: FPS },
            samples,
            frames,
            narration: Narration { sample_rate: rate, end_frame: samples, cues: vec![] },
            cues: vec![],
            clips: vec![],
            moves: vec![],
            lights: vec![],
        }
    }
}
