//! The speech and the times of a cue from those of its sentences, with the pauses between them.

use aula_contract::SpeechSentence;
use aula_script::pace::{LEAD_MARGIN, TRAIL_MARGIN};
use aula_sound::loudness::{Levels, levels};
use aula_timing::narration::Spoken;
use aula_timing::{Clock, FPS, SAMPLE_RATE};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::speech::{Call, SentenceSpeech, SentenceTime, SpokenSpeech};

/// The predicted clock of a cue, near the clock of its speech.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct CueTime {
    /// The samples of the cue.
    pub samples: u32,
    /// The sample where each word starts.
    pub words: Vec<u32>,
    /// The sample where the samples of each sentence start.
    pub sentences: Vec<u32>,
    /// The number of words that the narrator speaks: a number is its words. `None`: that of the words.
    pub spoken: Option<u32>,
}

impl From<CueTime> for Spoken {
    fn from(CueTime { samples, words, sentences, spoken }: CueTime) -> Self {
        let starts = |starts: Vec<u32>| Some(starts.into_iter().map(i64::from).collect());
        Spoken {
            samples: samples.into(),
            words: starts(words),
            sentences: starts(sentences),
            spoken: spoken.map(|count| count as usize),
        }
    }
}

/// What a [`MeasuredCue`] has of its speech: a part of the name of its file, so a file has all of them.
pub const MEASURES: [&str; 4] = ["loudness", "mids", "highs", "the sound at the rate of the video"];

/// The speech of a cue with no samples, measured in its audio.
#[derive(Clone, Debug, PartialEq, Serialize, Deserialize, TS)]
pub struct MeasuredCue {
    /// The samples of the cue.
    pub samples: u32,
    /// The sample where each word starts.
    pub words: Vec<u32>,
    /// The sample where the samples of each sentence start.
    pub sentences: Vec<u32>,
    /// The samples of silence between two sentences.
    pub gap: u32,
    /// Its loudness in LUFS: -70 for less.
    pub loudness: f64,
    /// The typical level of its mids over its loudness, in decibels: -60 for less.
    pub mids: f64,
    /// The typical level of its highs over its loudness, in decibels: -60 for less.
    pub highs: f64,
    /// What the voice of the browser needs to speak each sentence.
    pub speech: Vec<SpeechSentence>,
}

/// The speech of a cue.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct CueSpeech {
    /// Its samples.
    pub samples: Vec<f32>,
    /// The sample where each word starts.
    pub words: Vec<u32>,
    /// The sample where the samples of each sentence start.
    pub sentences: Vec<u32>,
}

/// The samples of silence between the speeches of two sentences, for `pause` seconds from the last sound of
/// one to the first sound of the next. The margins of the two speeches are a part of the pause: it is not
/// shorter than they are.
fn gap(pause: f64) -> u32 {
    let clock = Clock { rate: SAMPLE_RATE, fps: FPS };
    let margins = clock.samples(LEAD_MARGIN) + clock.samples(TRAIL_MARGIN);
    (clock.samples(pause) - margins).max(0) as u32
}

/// The places of the speeches of the sentences of a cue, one after the other.
struct Places {
    /// The samples of the cue.
    samples: u32,
    /// The sample where each word starts.
    words: Vec<u32>,
    /// The sample where the samples of each sentence start.
    sentences: Vec<u32>,
}

impl Places {
    /// Those of `speeches`, the samples and the word starts of each speech, with `gap` samples between two of them.
    fn of(speeches: &[(u32, Vec<u32>)], gap: u32) -> Self {
        let mut places = Self { samples: 0, words: vec![], sentences: vec![] };
        for (samples, words) in speeches {
            if !places.sentences.is_empty() {
                places.samples += gap;
            }
            let start = places.samples;
            places.sentences.push(start);
            places.words.extend(words.iter().map(|word| start + word));
            places.samples += samples;
        }
        places
    }
}

/// The samples of the speeches `sounds`, with `gap` samples of silence between two of them.
fn with_gaps(sounds: &[Vec<f32>], gap: u32) -> Vec<f32> {
    sounds.join(&*vec![0.0; gap as usize])
}

/// The speech of a cue from the speech of each of its sentences, with `pause` seconds between them.
#[must_use]
pub fn joined(sentences: Vec<SentenceSpeech>, pause: f64) -> CueSpeech {
    let gap = gap(pause);
    let parts = |SentenceSpeech { samples, words }| ((samples.len() as u32, words), samples);
    let (speeches, sounds): (Vec<_>, Vec<_>) = sentences.into_iter().map(parts).unzip();
    let Places { words, sentences, .. } = Places::of(&speeches, gap);
    CueSpeech { samples: with_gaps(&sounds, gap), words, sentences }
}

/// The measured cue of the speech of each of its sentences, with `pause` seconds between them.
#[must_use]
pub fn measured(sentences: Vec<SpokenSpeech>, pause: f64) -> MeasuredCue {
    let gap = gap(pause);
    let (mut speeches, mut sounds, mut speech) = (vec![], vec![], vec![]);
    for SpokenSpeech { speech: one, sound, call: Call { tokens, text, words }, frames } in sentences
    {
        let samples = one.samples.len() as u32;
        speech.push(SpeechSentence { samples, sound, tokens, frames, text, words });
        speeches.push((samples, one.words));
        sounds.push(one.samples);
    }
    let Places { samples, words, sentences } = Places::of(&speeches, gap);
    let Levels { loudness, mids, highs } = levels(&with_gaps(&sounds, gap));
    MeasuredCue { samples, words, sentences, gap, loudness, mids, highs, speech }
}

/// The predicted time of a cue from the time of each of its sentences, with `pause` seconds between them. `None`: a
/// sentence has nothing to say.
#[must_use]
pub fn time(times: Vec<SentenceTime>, pause: f64) -> Option<CueTime> {
    if times.is_empty() {
        return None;
    }
    let (mut speeches, mut all) = (vec![], 0);
    for time in times {
        let SentenceTime::Spoken { samples, words, spoken } = time else {
            return None;
        };
        speeches.push((samples, words));
        all += spoken;
    }
    let Places { samples, words, sentences } = Places::of(&speeches, gap(pause));
    Some(CueTime { samples, words, sentences, spoken: Some(all) })
}
