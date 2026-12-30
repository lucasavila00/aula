//! The speech and the times of a cue from those of its sentences, with the pauses between them.

use aula_contract::SpeechSentence;
use aula_script::pace::{self, SentenceClock};
use aula_sound::loudness::{Levels, levels};
use aula_timing::SAMPLE_RATE;
use aula_timing::narration::Spoken;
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

/// The places of `clock`, as an answer has them.
fn places(clock: Option<Vec<i64>>) -> Vec<u32> {
    clock.into_iter().flatten().map(|at| at as u32).collect()
}

fn clock(samples: usize, words: &[u32]) -> SentenceClock {
    SentenceClock { samples: samples as i64, words: words.iter().map(|&w| i64::from(w)).collect() }
}

/// The speech of a cue from the speech of each of its sentences, with `pause` seconds between them.
#[must_use]
pub fn joined(sentences: Vec<SentenceSpeech>, pause: f64) -> CueSpeech {
    let clocks: Vec<_> = sentences.iter().map(|s| clock(s.samples.len(), &s.words)).collect();
    let sounds: Vec<_> = sentences.into_iter().map(|s| s.samples).collect();
    let clock = pace::pace_cue(&clocks, pause, SAMPLE_RATE);
    CueSpeech {
        samples: pace::join_sentences(&sounds, pause, SAMPLE_RATE),
        words: places(clock.words),
        sentences: places(clock.sentences),
    }
}

/// The measured cue of the speech of each of its sentences, with `pause` seconds between them.
#[must_use]
pub fn measured(sentences: Vec<SpokenSpeech>, pause: f64) -> MeasuredCue {
    let (mut clocks, mut sounds, mut speech) = (vec![], vec![], vec![]);
    for SpokenSpeech { speech: one, sound, call: Call { tokens, text, words }, frames } in sentences
    {
        let samples = one.samples.len() as u32;
        speech.push(SpeechSentence { samples, sound, tokens, frames, text, words });
        clocks.push(clock(one.samples.len(), &one.words));
        sounds.push(one.samples);
    }
    let clock = pace::pace_cue(&clocks, pause, SAMPLE_RATE);
    let samples = pace::join_sentences(&sounds, pause, SAMPLE_RATE);
    let Levels { loudness, mids, highs } = levels(&samples);
    MeasuredCue {
        samples: clock.samples as u32,
        words: places(clock.words),
        sentences: places(clock.sentences),
        gap: pace::sentence_gap(pause, SAMPLE_RATE) as u32,
        loudness,
        mids,
        highs,
        speech,
    }
}

/// The predicted time of a cue from the time of each of its sentences, with `pause` seconds between them. `None`: a
/// sentence has nothing to say.
#[must_use]
pub fn time(times: Vec<SentenceTime>, pause: f64) -> Option<CueTime> {
    if times.is_empty() {
        return None;
    }
    let (mut clocks, mut all) = (vec![], 0);
    for time in times {
        let SentenceTime::Spoken { samples, words, spoken } = time else {
            return None;
        };
        clocks.push(clock(samples as usize, &words));
        all += spoken;
    }
    let clock = pace::pace_cue(&clocks, pause, SAMPLE_RATE);
    Some(CueTime {
        samples: clock.samples as u32,
        words: places(clock.words),
        sentences: places(clock.sentences),
        spoken: Some(all),
    })
}
