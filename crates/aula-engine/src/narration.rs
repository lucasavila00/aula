//! The narration of one chapter (or its estimate) and the word clock: the audio sample of a
//! character position in a cue. The WIT record `narration` has the same fields.

/// One spoken word of a cue.
#[derive(Clone, Debug)]
pub struct Word {
    /// The word as written.
    pub text: String,
    /// Index of the word in the cue text, in Unicode characters (code points, as `chars()`
    /// counts them), not bytes or UTF-16 units.
    pub char: usize,
    /// Audio sample where the word starts.
    pub start_frame: i64,
}

/// One narration cue: the title, a chapter heading or a paragraph.
#[derive(Clone, Debug)]
pub struct Cue {
    /// The spoken text.
    pub text: String,
    /// First audio sample of the cue (with its lead-in pause).
    pub start_frame: i64,
    /// Where speech starts.
    pub speech_start_frame: i64,
    /// Where speech ends.
    pub end_frame: i64,
    /// Word timings, from the token durations of the narrator (aula-voice). None in an estimate.
    pub words: Vec<Word>,
}

/// The narration of one chapter (the title card or a chapter), or its estimate from the script:
/// its cues, in audio samples from the chapter start.
#[derive(Clone, Debug)]
pub struct Narration {
    /// Audio samples per second.
    pub sample_rate: f64,
    /// The length of the audio in samples: it ends after the pause of the last cue.
    pub end_frame: i64,
    /// The cues of the chapter: its heading (or the title), then its paragraphs.
    pub cues: Vec<Cue>,
}

impl Narration {
    /// The length of the audio in seconds.
    pub fn seconds(&self) -> f64 {
        self.end_frame as f64 / self.sample_rate
    }

    /// The narration with silence in it: `waits` are `(sample, samples)`, each `samples` of
    /// silence before audio sample `sample`. Each time at or after a wait comes later by it.
    pub fn delayed(&self, waits: &[(i64, i64)]) -> Narration {
        let shift = |at: i64| at + waits.iter().filter(|w| w.0 <= at).map(|w| w.1).sum::<i64>();
        Narration {
            sample_rate: self.sample_rate,
            end_frame: shift(self.end_frame),
            cues: self
                .cues
                .iter()
                .map(|c| Cue {
                    text: c.text.clone(),
                    start_frame: shift(c.start_frame),
                    speech_start_frame: shift(c.speech_start_frame),
                    end_frame: shift(c.end_frame),
                    words: c
                        .words
                        .iter()
                        .map(|w| Word { start_frame: shift(w.start_frame), ..w.clone() })
                        .collect(),
                })
                .collect(),
        }
    }
}

const fn pause_weight(c: char) -> f64 {
    match c {
        ',' => 3.0,
        ';' | ':' => 5.0,
        '.' | '?' | '!' => 7.0,
        _ => 0.0,
    }
}

/// Cumulative speaking weight before each character (fallback estimate).
fn text_weights(text: &str) -> Vec<f64> {
    let mut totals = Vec::new();
    let mut running = 0.0;
    for c in text.chars() {
        totals.push(running);
        running += 1.0 + pause_weight(c);
    }
    totals.push(running);
    totals
}

/// The frame at `fps` nearest to audio sample `sample` at `rate` (ties to even): the frame
/// grid of a chapter.
pub fn frame_at(sample: i64, rate: f64, fps: f64) -> i64 {
    (sample as f64 / rate * fps).round_ties_even() as i64
}

/// Audio sample of character `index` of `cue`: the start of the word that holds it or
/// follows it, from the word timings, or a character estimate weighted by punctuation.
/// Past the last word it is the cue's speech end.
pub fn sample_at(cue: &Cue, index: usize) -> i64 {
    let text = &cue.text;
    if !cue.words.is_empty() {
        for w in &cue.words {
            let len = w.text.chars().count();
            if (w.char <= index && index < w.char + len) || w.char >= index {
                return w.start_frame;
            }
        }
        return cue.end_frame;
    }
    let start = cue.speech_start_frame;
    let weights = text_weights(text);
    let index = index.min(weights.len() - 1);
    let estimate =
        start as f64 + weights[index] / weights[weights.len() - 1] * (cue.end_frame - start) as f64;
    estimate as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cue(words: bool) -> Cue {
        Cue {
            text: "A line ends there.".into(),
            start_frame: 0,
            speech_start_frame: 100,
            end_frame: 1900,
            words: if words {
                vec![
                    Word { text: "A".into(), char: 0, start_frame: 100 },
                    Word { text: "line".into(), char: 2, start_frame: 300 },
                    Word { text: "ends".into(), char: 7, start_frame: 800 },
                    Word { text: "there".into(), char: 12, start_frame: 1200 },
                ]
            } else {
                vec![]
            },
        }
    }

    #[test]
    fn positions_start_on_their_word() {
        // "ends" starts at character 7; inside "line" (3) is on "line".
        assert_eq!(sample_at(&cue(true), 7), 800);
        assert_eq!(sample_at(&cue(true), 3), 300);
        assert_eq!(sample_at(&cue(true), 18), 1900);
    }

    #[test]
    fn estimate_without_words() {
        // 18 characters, the final "." weighs 8: "owns" starts at weight 7 of 25.
        let at = sample_at(&cue(false), 7);
        assert_eq!(at, 100 + (7.0 / 25.0 * 1800.0) as i64);
    }
}
