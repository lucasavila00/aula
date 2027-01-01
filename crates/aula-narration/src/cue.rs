//! The speech and the times of a cue from those of its sentences, with the pauses between them.

use aula_contract::SpeechSentence;
use aula_script::narration::ScriptOptions;
use aula_script::pace::{LEAD_MARGIN, TRAIL_MARGIN};
use aula_sound::loudness::{Levels, joined_levels};
use aula_timing::narration::Spoken;
use aula_timing::{Clock, FPS, SAMPLE_RATE};

use crate::script::ScriptCue;
use crate::speech::{MeasuredSentence, SentenceSpeech, SentenceTime};

impl ScriptCue {
    /// Its time from the time of each of its sentences. `None`: a sentence of it has nothing to say. A cue that nobody speaks has
    /// no samples: [`narration`](crate::script::narration) gives it its seconds.
    #[must_use]
    pub fn time(&self, times: Vec<SentenceTime>) -> Option<CueTime> {
        if !self.spoken {
            return Some(CueTime { samples: 0, words: vec![], sentences: vec![], spoken: Some(0) });
        }
        time(times, self.sentence_pause)
    }
}

/// The clock of a cue: that of its speech, or a predicted one, which is near it.
#[derive(Clone, Debug, PartialEq)]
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

/// The speech of a cue with no samples, from the measures of its sentences. No file keeps it: a file is of one sentence.
#[derive(Clone, Debug, PartialEq)]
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

/// The samples of silence between the speeches of two sentences, for `pause` seconds from the last sound of
/// one to the first sound of the next. The margins of the two speeches are a part of the pause: it is not
/// shorter than they are.
fn gap(pause: f64) -> u32 {
    let clock = Clock { rate: SAMPLE_RATE, fps: FPS };
    let margins = clock.samples(LEAD_MARGIN) + clock.samples(TRAIL_MARGIN);
    (clock.samples(pause) - margins).max(0) as u32
}

/// The samples of silence between two sentences of a text that has no theme: those of the default theme.
#[must_use]
pub fn default_gap() -> u32 {
    gap(ScriptOptions::DEFAULT.sentence_pause)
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

/// The samples of a cue from the speech of each of its sentences, with `pause` seconds between them. [`time`] gives the places.
#[must_use]
pub fn joined(sentences: Vec<SentenceSpeech>, pause: f64) -> Vec<f32> {
    let sounds: Vec<_> = sentences.into_iter().map(|one| one.samples).collect();
    sounds.join(&*vec![0.0; gap(pause) as usize])
}

/// The measured cue of its measured sentences, with `pause` seconds between them.
#[must_use]
pub fn measured(measures: Vec<MeasuredSentence>, pause: f64) -> MeasuredCue {
    let gap = gap(pause);
    let (mut speeches, mut powers, mut speech) = (vec![], vec![], vec![]);
    for MeasuredSentence { words, powers: own, speech: one } in measures {
        speeches.push((one.samples, words));
        powers.push(own);
        speech.push(one);
    }
    let Places { samples, words, sentences } = Places::of(&speeches, gap);
    let Levels { loudness, mids, highs } = joined_levels(sentences.iter().copied().zip(&powers));
    MeasuredCue { samples, words, sentences, gap, loudness, mids, highs, speech }
}

/// The time of a cue from the time of each of its sentences, with `pause` seconds between them. `None`: a
/// sentence has nothing to say.
#[must_use]
pub fn time(times: Vec<SentenceTime>, pause: f64) -> Option<CueTime> {
    if times.is_empty() {
        return None;
    }
    let (mut speeches, mut all) = (vec![], Some(0));
    for time in times {
        let SentenceTime::Spoken { samples, words, spoken } = time else {
            return None;
        };
        speeches.push((samples, words));
        all = all.zip(spoken).map(|(all, spoken)| all + spoken);
    }
    let Places { samples, words, sentences } = Places::of(&speeches, gap(pause));
    Some(CueTime { samples, words, sentences, spoken: all })
}
