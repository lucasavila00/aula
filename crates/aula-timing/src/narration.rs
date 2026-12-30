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
    pub start_frame: i64,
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

/// Where one sentence of a cue starts: its first word (word i of the cue's text) and the audio
/// sample where the samples of the sentence start. A voice keeps some of its audio before the
/// first sound of a sentence (a soft onset), so this is before the start of its first word.
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Sentence {
    /// The first word of the sentence.
    pub word: usize,
    /// Audio sample where the samples of the sentence start.
    pub start_frame: i64,
}

/// One narration cue: the title, a chapter heading or a paragraph.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Cue {
    /// The spoken text.
    pub text: String,
    /// First audio sample of the cue (any silence before its speech included).
    pub start_frame: i64,
    /// Where speech starts.
    pub speech_start_frame: i64,
    /// Where speech ends.
    pub end_frame: i64,
    /// Word timings, from the token durations of the narrator (aula-voice): one for each word of
    /// `text`, in order. None in an estimate.
    pub words: Vec<Word>,
    /// The number of words that the narrator speaks, after its text normalization: a number is
    /// its words ("1,024" is four), as the narrator reads it. None when the narrator did not
    /// count them (an estimate): then the words of `text` count.
    pub spoken: Option<usize>,
    /// Where each sentence starts, in order. An estimate has its first sentence only, at the
    /// start of its speech. None when it is not known: then a wait is at its word.
    pub sentences: Vec<Sentence>,
}

/// The narration of one chapter (the title card or a chapter), or its estimate from the script:
/// its cues, in audio samples from the chapter start.
#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Narration {
    /// Audio samples per second.
    pub sample_rate: f64,
    /// The length of the audio in samples: it ends after the pause of the last cue.
    pub end_frame: i64,
    /// The cues of the chapter: its heading (or the title), then its paragraphs.
    pub cues: Vec<Cue>,
}

impl Narration {
    /// The clock of the narration and of its picture.
    pub fn clock(&self) -> Clock {
        Clock { rate: self.sample_rate, fps: FPS }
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
pub fn sample_at(cue: &Cue, word: usize) -> i64 {
    if !cue.words.is_empty() {
        return cue.words.get(word).map_or(cue.end_frame, |w| w.start_frame);
    }
    let text = &cue.text;
    let weights = text_weights(text);
    let index = match word_spans(text).get(word) {
        Some((byte, _)) => text[..*byte].chars().count(),
        None => weights.len() - 1,
    };
    let start = cue.speech_start_frame;
    let estimate =
        start as f64 + weights[index] / weights[weights.len() - 1] * (cue.end_frame - start) as f64;
    estimate as i64
}

/// Audio sample where the narration waits for word number `word` of `cue`: the start of the
/// samples of its sentence when the word starts a sentence, so a wait never comes between the
/// start of a sentence (its soft onset) and its first word. Any other word: its own sample
/// ([`sample_at`]).
pub fn wait_sample(cue: &Cue, word: usize) -> i64 {
    cue.sentences
        .iter()
        .find(|s| s.word == word)
        .map_or_else(|| sample_at(cue, word), |s| s.start_frame)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn cue(words: bool) -> Cue {
        Cue {
            text: "A line ends there.".into(),
            spoken: None,
            sentences: vec![],
            start_frame: 0,
            speech_start_frame: 100,
            end_frame: 1900,
            words: if words {
                vec![
                    Word { text: "A".into(), start_frame: 100 },
                    Word { text: "line".into(), start_frame: 300 },
                    Word { text: "ends".into(), start_frame: 800 },
                    Word { text: "there.".into(), start_frame: 1200 },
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
    fn a_wait_is_at_the_start_of_a_sentence_or_at_its_word() {
        let mut c = cue(true);
        c.sentences =
            vec![Sentence { word: 0, start_frame: 40 }, Sentence { word: 2, start_frame: 700 }];
        assert_eq!(wait_sample(&c, 0), 40);
        assert_eq!(wait_sample(&c, 2), 700);
        // A word that does not start a sentence, and the end of the speech.
        assert_eq!(wait_sample(&c, 1), 300);
        assert_eq!(wait_sample(&c, 4), 1900);
        // With no sentences, each wait is at its word.
        assert_eq!(wait_sample(&cue(true), 0), 100);
    }

    #[test]
    fn estimate_without_words() {
        // 18 characters, the final "." weighs 8: "ends" (word 2) starts at weight 7 of 25.
        let at = sample_at(&cue(false), 2);
        assert_eq!(at, 100 + (7.0 / 25.0 * 1800.0) as i64);
        assert_eq!(sample_at(&cue(false), 4), 1900);
    }
}
