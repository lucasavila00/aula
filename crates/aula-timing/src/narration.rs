//! The narration of one chapter (or its estimate) and the word clock: the audio sample of a
//! word of a cue, by its number. The WIT record `narration` has the same fields.

use serde::{Deserialize, Serialize};

use crate::clock::{Clock, FPS};
use crate::text::word_spans;

/// One spoken word of a cue. Word i of a cue is word i of its text ([`crate::words`]).
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Word {
    /// The word as written.
    pub text: String,
    /// Audio sample where the word starts.
    pub start: i64,
}

/// The speech of one cue: its length and the start of each word, in samples from the start of the speech. The narration of a
/// chapter ([`Narration`]) puts it at its place in the chapter.
#[derive(Clone, Debug, PartialEq, Eq, Deserialize)]
pub struct Spoken {
    /// Audio samples of the speech. A voice has a margin before its first sound and one after its last sound.
    pub samples: i64,
    /// The start of each word of the cue ([`crate::words`]), in order. None in an estimate: it has
    /// no word times.
    pub words: Option<Vec<i64>>,
    /// The start of the samples of each sentence of the cue, in order: before the first sound of the sentence, with its
    /// margin. None in an estimate: its first sentence starts with its speech, and it has no margins.
    pub sentences: Option<Vec<i64>>,
    /// The number of words that the narrator spoke, after its text normalization (a number is
    /// its words: "1,024" is four). None when the narrator did not count them (an estimate).
    pub spoken: Option<usize>,
}

impl Spoken {
    /// The time of a cue that nobody speaks: `samples` of silence.
    #[must_use]
    pub const fn silence(samples: i64) -> Self {
        Self { samples, words: None, sentences: None, spoken: Some(0) }
    }
}

/// Where one sentence of a cue starts: its first word (word i of the cue's text) and the audio
/// sample where the samples of the sentence start. A voice keeps some of its audio before the
/// first sound of a sentence (a soft onset), so this is before the start of its first word.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sentence {
    /// The first word of the sentence.
    pub word: usize,
    /// Audio sample where the samples of the sentence start.
    pub start: i64,
}

/// One narration cue: the title, a chapter heading or a paragraph.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NarrationCue {
    /// The text.
    pub text: String,
    /// The audio sample where it starts: that of its speech.
    pub speech_start: i64,
    /// The audio sample where it ends.
    pub end: i64,
    /// Word timings, from the token durations of the narrator (aula-voice): one for each word of
    /// `text`, in order. None in an estimate, and with no speech.
    pub words: Vec<Word>,
    /// The number of words that the narrator speaks, after its text normalization: a number is
    /// its words ("1,024" is four), as the narrator reads it. 0: nobody speaks it ([`NarrationCue::has_speech`]). None when the narrator did not
    /// count them (an estimate): then the words of `text` count.
    pub spoken: Option<usize>,
    /// Where each sentence starts, in order. An estimate has its first sentence only, at the
    /// start of its speech. None with no speech, and when it is not known: then a wait is at its word.
    pub sentences: Vec<Sentence>,
}

impl NarrationCue {
    /// Whether the narrator speaks it. A cue with no speech has a time and a text, and no caption.
    #[must_use]
    pub fn has_speech(&self) -> bool {
        self.spoken != Some(0)
    }
}

/// The narration of one chapter (the intro is one too), or its estimate from the script:
/// its cues, in audio samples from the chapter start.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Narration {
    /// Audio samples per second.
    pub sample_rate: f64,
    /// The length of the audio in samples: it ends after the pause of the last cue.
    pub end: i64,
    /// The cues of the chapter: its heading (or the title), then its paragraphs.
    pub cues: Vec<NarrationCue>,
}

impl Narration {
    /// The clock of the narration and of its picture.
    pub fn clock(&self) -> Clock {
        Clock { rate: self.sample_rate, fps: FPS }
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

/// Audio sample where word number `word` of `cue` starts ([`crate::words`] of its text). Past
/// the last word it is the cue's speech end. With no word timings (an estimate), it is a
/// character estimate weighted by punctuation.
pub fn sample_at(cue: &NarrationCue, word: usize) -> i64 {
    if !cue.words.is_empty() {
        return cue.words.get(word).map_or(cue.end, |w| w.start);
    }
    let text = &cue.text;
    let weights = text_weights(text);
    let index = match word_spans(text).get(word) {
        Some((byte, _)) => text[..*byte].chars().count(),
        None => weights.len() - 1,
    };
    let start = cue.speech_start;
    let estimate =
        start as f64 + weights[index] / weights[weights.len() - 1] * (cue.end - start) as f64;
    estimate as i64
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cue(words: bool) -> NarrationCue {
        NarrationCue {
            text: "A line ends there.".into(),
            spoken: None,
            sentences: vec![],
            speech_start: 100,
            end: 1900,
            words: if words {
                vec![
                    Word { text: "A".into(), start: 100 },
                    Word { text: "line".into(), start: 300 },
                    Word { text: "ends".into(), start: 800 },
                    Word { text: "there.".into(), start: 1200 },
                ]
            } else {
                vec![]
            },
        }
    }

    #[test]
    fn a_word_number_starts_on_its_word() {
        assert_eq!(sample_at(&cue(true), 2), 800);
        assert_eq!(sample_at(&cue(true), 1), 300);
        // Past the last word: the end of the speech.
        assert_eq!(sample_at(&cue(true), 4), 1900);
    }

    #[test]
    fn estimate_without_words() {
        // 18 characters, the final "." weighs 8: "ends" (word 2) starts at weight 7 of 25.
        let at = sample_at(&cue(false), 2);
        assert_eq!(at, 100 + (7.0 / 25.0 * 1800.0) as i64);
        assert_eq!(sample_at(&cue(false), 4), 1900);
    }
}
