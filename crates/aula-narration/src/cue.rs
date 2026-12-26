//! The speech and the times of a cue from those of its sentences, with the pauses between them.

use aula_contract::SpeechSentence;
use aula_script::pace::{self, SentenceClock};
use serde::{Deserialize, Serialize};
use ts_rs::TS;

use crate::speech::{RATE, SentenceTime, SpokenSpeech};
use crate::text::{UnclearKind, UnclearWord};

/// The predicted clock of a cue, near the clock of its speech.
#[derive(Clone, Debug, PartialEq, Serialize, TS)]
pub struct CueTime {
    /// The samples of the cue.
    pub samples: u32,
    /// The sample where each word starts.
    pub words: Vec<u32>,
    /// The sample where the samples of each sentence start.
    pub sentences: Vec<u32>,
    /// The number of words that the narrator speaks: a number is its words.
    pub spoken: u32,
    /// The words that the G2P guesses, for the notes of `aula check`.
    pub guesses: Vec<UnclearWord>,
}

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
    /// What the voice of the browser needs to speak each sentence.
    pub speech: Vec<SpeechSentence>,
}

/// The places of `clock`, as an answer has them.
fn places(clock: Option<Vec<i64>>) -> Vec<u32> {
    clock.into_iter().flatten().map(|at| at as u32).collect()
}

fn clock(samples: usize, words: &[u32]) -> SentenceClock {
    SentenceClock { samples: samples as i64, words: words.iter().map(|&w| i64::from(w)).collect() }
}

/// The measured cue of the speech of each of its sentences, with `pause` seconds between them.
#[must_use]
pub fn measured(sentences: Vec<SpokenSpeech>, pause: f64) -> MeasuredCue {
    let (mut clocks, mut sounds, mut speech) = (vec![], vec![], vec![]);
    for SpokenSpeech { speech: one, sound, tokens, frames } in sentences {
        speech.push(SpeechSentence { samples: one.samples.len() as u32, sound, tokens, frames });
        clocks.push(clock(one.samples.len(), &one.words));
        sounds.push(one.samples);
    }
    let clock = pace::pace_cue(&clocks, pause, RATE);
    let samples = pace::join_sentences(&sounds, pause, RATE);
    MeasuredCue {
        samples: clock.samples as u32,
        words: places(clock.words),
        sentences: places(clock.sentences),
        gap: pace::sentence_gap(pause, RATE) as u32,
        // JSON has no infinity: silence is the level of the gate.
        loudness: aula_stage::loudness::loudness(&samples).max(-70.0),
        speech,
    }
}

/// The predicted time of a cue from the time of each of its sentences, with `pause` seconds between them. `None`: a sentence
/// has nothing to say.
#[must_use]
pub fn time(sentences: Vec<SentenceTime>, pause: f64) -> Option<CueTime> {
    if sentences.is_empty() {
        return None;
    }
    let (mut clocks, mut all, mut guesses) = (vec![], 0, vec![]);
    for sentence in sentences {
        let SentenceTime::Spoken { samples, words, spoken, guesses: own } = sentence else {
            return None;
        };
        clocks.push(clock(samples as usize, &words));
        all += spoken;
        guesses.extend(own.into_iter().map(|guess| UnclearWord {
            word: guess.word,
            kind: if guess.unsure { UnclearKind::Unsure } else { UnclearKind::Unknown },
            reading: None,
        }));
    }
    let clock = pace::pace_cue(&clocks, pause, RATE);
    Some(CueTime {
        samples: clock.samples as u32,
        words: places(clock.words),
        sentences: places(clock.sentences),
        spoken: all,
        guesses,
    })
}
