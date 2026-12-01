//! A narration (from `aula render` or the web app, or its estimate) and the word clock: the audio
//! sample of a character position in a cue.

use serde::Deserialize;

/// One spoken word of a cue.
#[derive(Clone, Debug, Deserialize)]
pub struct Word {
    /// The word as written.
    pub text: String,
    /// Character index of the word in the cue text.
    pub char: usize,
    /// Audio sample where the word starts.
    pub start_frame: i64,
}

/// One narration cue (a heading or a paragraph).
#[derive(Clone, Debug, Deserialize)]
pub struct Cue {
    /// The spoken text.
    pub text: String,
    /// First audio sample of the cue (including its lead-in pause).
    pub start_frame: i64,
    /// Where speech starts, if after `start_frame`.
    pub speech_start_frame: Option<i64>,
    /// Where speech ends.
    pub end_frame: i64,
    /// Word timings, from Kokoro's phoneme durations.
    #[serde(default)]
    pub words: Option<Vec<Word>>,
}

/// One chapter (a `##` heading and its paragraphs). Chapters that are not narrated yet
/// (`aula web` streams) have only `first_cue`.
#[derive(Clone, Debug, Deserialize)]
pub struct ChapterMeta {
    /// Index of the chapter's first cue.
    pub(crate) first_cue: usize,
    /// First audio sample.
    pub(crate) start_frame: Option<i64>,
    /// Last audio sample (exclusive).
    pub(crate) end_frame: Option<i64>,
}

/// The narration metadata the engine needs.
#[derive(Clone, Debug, Deserialize)]
pub struct Meta {
    /// Audio samples per second.
    pub(crate) sample_rate: f64,
    /// All cues of the project.
    pub(crate) cues: Vec<Cue>,
    /// All chapters of the project.
    pub chapters: Vec<ChapterMeta>,
}

impl Meta {
    /// Parses the narration JSON.
    pub fn parse(json: &str) -> Result<Meta, serde_json::Error> {
        serde_json::from_str(json)
    }

    /// The cues of chapter `index`.
    pub(crate) fn chapter_cues(&self, index: usize) -> &[Cue] {
        let first = self.chapters[index].first_cue;
        let stop = self.chapters.get(index + 1).map_or(self.cues.len(), |s| s.first_cue);
        &self.cues[first..stop]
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
    if let Some(words) = cue.words.as_ref().filter(|w| !w.is_empty()) {
        for w in words {
            let len = w.text.chars().count();
            if (w.char <= index && index < w.char + len) || w.char >= index {
                return w.start_frame;
            }
        }
        return cue.end_frame;
    }
    let start = cue.speech_start_frame.unwrap_or(cue.start_frame);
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
            speech_start_frame: Some(100),
            end_frame: 1900,
            words: words.then(|| {
                vec![
                    Word { text: "A".into(), char: 0, start_frame: 100 },
                    Word { text: "line".into(), char: 2, start_frame: 300 },
                    Word { text: "ends".into(), char: 7, start_frame: 800 },
                    Word { text: "there".into(), char: 12, start_frame: 1200 },
                ]
            }),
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
