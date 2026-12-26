//! The pace of the narration (#1009, #1075), the same for each voice. A voice gives the audio of one
//! sentence, and [`sound_by_level`] finds where its sound is. [`cut_sentence`] makes the speech of the
//! sentence from the two: it keeps [`LEAD_MARGIN`] before the first sound and [`TRAIL_MARGIN`] after the
//! last, and fades the outer 10 ms of each margin. The speech of a sentence has no pause: a store keeps it as it is
//! ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)).
//!
//! [`join_sentences`] puts the sentences of a cue one after the other, with the pause of the cue from the
//! last sound of a sentence to the first sound of the next. [`pace_cue`] gives the same places with no
//! audio: the predicted clock of `aula check`.

use aula_stage::Clock;
use aula_stage::chapter::FPS;

use crate::narration::Spoken;

/// Seconds of the voice's audio that each sentence keeps before its first sound, so that a soft
/// onset (/h/, /f/, /s/, a breath) is not cut (#1075). Where the audio is shorter, silence fills
/// it. So each speech starts with exactly this before its first sound.
pub const LEAD_MARGIN: f64 = 0.15;
/// Seconds of the voice's audio that each sentence keeps after its last sound, so that the decay
/// of the last sound is not cut (#1075). Each speech ends with exactly this after its last sound.
pub const TRAIL_MARGIN: f64 = 0.2;

/// The sound of one sentence: samples `start..end` of its audio.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct SentenceSound {
    /// The first sample of its sound.
    pub start: i64,
    /// The sample after the last sample of its sound.
    pub end: i64,
}

/// The clock of the speech of one sentence, in samples from the start of the speech.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SentenceClock {
    /// Its length, with its margins.
    pub samples: i64,
    /// The start of each of its words.
    pub words: Vec<i64>,
}

impl SentenceSound {
    /// The clock of the speech that [`cut_sentence`] makes of this sound. `words` is the sample of the audio
    /// where each word starts: a word stays in the sound.
    pub fn clock(&self, words: &[i64], sample_rate: f64) -> SentenceClock {
        let clock = Clock { rate: sample_rate, fps: FPS };
        let lead = clock.samples(LEAD_MARGIN);
        SentenceClock {
            samples: lead + self.end - self.start + clock.samples(TRAIL_MARGIN),
            words: words
                .iter()
                .map(|w| lead + (*w).clamp(self.start, self.end) - self.start)
                .collect(),
        }
    }
}

/// Samples of one frame of the level scan: 10 ms.
fn scan(clock: &Clock) -> usize {
    clock.samples(0.01).max(1) as usize
}

/// The sound of a sentence starts at the first frame whose RMS level is above -40 dBFS.
const START: f64 = 0.01;
/// It ends after the last frame whose RMS level is above -50 dBFS. The last sound of a word fades: the
/// end of "each month" is below -40 dBFS 0.18 s before it is below -50 dBFS.
const END: f64 = 0.003_162;

/// The speech of the sentence `text` in `audio`, all the audio that a voice gave for it: its sound ([`sound_by_level`])
/// with its margins ([`cut_sentence`]), after `equalize`, and where that sound is in `audio`.
pub fn speech_by_level(
    audio: &[f32],
    text: &str,
    sample_rate: f64,
    equalize: impl FnOnce(&mut [f32]),
) -> Result<(Vec<f32>, SentenceSound), String> {
    let sound = sound_by_level(audio, text, sample_rate)?;
    let mut samples = cut_sentence(audio, sound, sample_rate);
    equalize(&mut samples);
    Ok((samples, sound))
}

/// The sound of `audio`, the audio of the sentence `text`: from the start of its first 10 ms frame above -40 dBFS
/// RMS to the end of its last one above -50 dBFS (a last frame that is shorter counts too). A sentence with no
/// sound is an error that names it.
pub fn sound_by_level(
    audio: &[f32],
    text: &str,
    sample_rate: f64,
) -> Result<SentenceSound, String> {
    let frame = scan(&Clock { rate: sample_rate, fps: FPS });
    let (mut start, mut end) = (None, 0);
    for (k, chunk) in audio.chunks(frame).enumerate() {
        let power: f64 = chunk.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        let level = (power / chunk.len() as f64).sqrt();
        if level > START {
            start = start.or(Some((k * frame) as i64));
        }
        if level > END {
            end = (k * frame + chunk.len()) as i64;
        }
    }
    start
        .map(|start| SentenceSound { start, end })
        .ok_or_else(|| format!("the voice gave no sound for the sentence {text:?}"))
}

/// The speech of a sentence: `sound` of its `audio` at `sample_rate`, with its margins, and silence where the
/// audio is shorter. The outer 10 ms of each margin fade in or out, so the cut does not click, and no sample of
/// the sound changes.
pub fn cut_sentence(audio: &[f32], sound: SentenceSound, sample_rate: f64) -> Vec<f32> {
    let clock = Clock { rate: sample_rate, fps: FPS };
    let (lead, trail) = (clock.samples(LEAD_MARGIN), clock.samples(TRAIL_MARGIN));
    let mut samples = vec![0.0f32; (lead + sound.end - sound.start + trail) as usize];
    let from = (sound.start - lead).max(0);
    let to = (sound.end + trail).min(audio.len() as i64);
    let place = (from - (sound.start - lead)) as usize;
    samples[place..place + (to - from) as usize]
        .copy_from_slice(&audio[from as usize..to as usize]);
    let (fade, end) = (scan(&clock), samples.len());
    // The gain and the product in f64, rounded once to f32: one rounding of each sample.
    for i in 0..fade {
        let gain = i as f64 / fade as f64;
        samples[i] = (f64::from(samples[i]) * gain) as f32;
        samples[end - 1 - i] = (f64::from(samples[end - 1 - i]) * gain) as f32;
    }
    samples
}

/// The samples of silence between the speeches of two sentences, for `pause` seconds from the last sound of
/// one to the first sound of the next. The margins of the two speeches are a part of the pause: it is not
/// shorter than they are.
pub fn sentence_gap(pause: f64, sample_rate: f64) -> i64 {
    let clock = Clock { rate: sample_rate, fps: FPS };
    (clock.samples(pause) - clock.samples(LEAD_MARGIN) - clock.samples(TRAIL_MARGIN)).max(0)
}

/// The clock of a cue from the clocks of the speeches of its sentences, with `pause` seconds between two
/// sentences ([`sentence_gap`]). `spoken` is none: the voice counts its words.
pub fn pace_cue(sentences: &[SentenceClock], pause: f64, sample_rate: f64) -> Spoken {
    let gap = sentence_gap(pause, sample_rate);
    let (mut starts, mut words) = (vec![], vec![]);
    let mut length = 0;
    for (k, sentence) in sentences.iter().enumerate() {
        if k > 0 {
            length += gap;
        }
        starts.push(length);
        words.extend(sentence.words.iter().map(|w| length + w));
        length += sentence.samples;
    }
    Spoken { samples: length, words: Some(words), sentences: Some(starts), spoken: None }
}

/// The samples of a cue from the speeches of its sentences, at the places of [`pace_cue`].
pub fn join_sentences(sentences: &[Vec<f32>], pause: f64, sample_rate: f64) -> Vec<f32> {
    sentences.join(&*vec![0.0; sentence_gap(pause, sample_rate) as usize])
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: f64 = 1000.0;

    /// `silence` samples of silence, `sound` of a tone, then `after` of silence.
    fn tone(silence: usize, sound: usize, after: usize) -> Vec<f32> {
        let mut out = vec![0.0; silence];
        out.extend((0..sound).map(|i| if i % 2 == 0 { 0.5 } else { -0.5 }));
        out.extend(vec![0.0; after]);
        out
    }

    #[test]
    fn the_sound_is_from_the_first_loud_frame_to_the_end_of_its_fade() {
        let sound = |start, end| Ok(SentenceSound { start, end });
        assert_eq!(sound_by_level(&tone(25, 30, 25), "One.", RATE), sound(20, 60));
        // A last frame that is shorter counts.
        assert_eq!(sound_by_level(&tone(0, 25, 0), "One.", RATE), sound(0, 25));
        // A quiet sound (-46 dBFS) is a part of the end, and not of the start.
        let quiet = [0.005f32; 20];
        let faded = [&quiet[..], &tone(0, 30, 0), &quiet, &[0.0; 20]].concat();
        assert_eq!(sound_by_level(&faded, "One.", RATE), sound(20, 70));
    }

    #[test]
    fn each_sentence_keeps_its_margins_and_the_pause_is_between_the_sounds() {
        let sentences = [
            SentenceSound { start: 100, end: 300 }.clock(&[100, 250, 400], RATE),
            SentenceSound { start: 0, end: 100 }.clock(&[0], RATE),
        ];
        // 150 lead, 200 sound, 200 trail. A word stays in the sound of its sentence.
        assert_eq!(sentences[0], SentenceClock { samples: 550, words: vec![150, 300, 350] });
        let spoken = pace_cue(&sentences, 1.0, RATE);
        // Then 1000 - 350 of silence.
        assert_eq!(spoken.sentences, Some(vec![0, 1200]));
        assert_eq!(spoken.samples, 1350 + 100 + 200);
        assert_eq!(spoken.words, Some(vec![150, 300, 350, 1350]));
        // A pause shorter than the two margins is the two margins.
        assert_eq!(pace_cue(&sentences, 0.1, RATE).sentences, Some(vec![0, 550]));
    }

    #[test]
    fn the_pause_of_a_sentence_has_the_samples_of_the_pause_of_a_cue() {
        let clock = Clock { rate: 24_000.0, fps: FPS };
        let margins = clock.samples(LEAD_MARGIN) + clock.samples(TRAIL_MARGIN);
        assert_eq!(sentence_gap(2.3, clock.rate) + margins, clock.samples(2.3));
        assert_eq!(clock.samples(2.3), 55_200);
    }

    #[test]
    fn a_cue_keeps_the_sound_of_each_sentence_and_fades_the_margins() {
        let audio = [tone(300, 200, 400), tone(0, 100, 0)];
        let (speeches, clocks): (Vec<_>, Vec<_>) = audio
            .iter()
            .map(|audio| {
                let sound = sound_by_level(audio, "One.", RATE).unwrap();
                (cut_sentence(audio, sound, RATE), sound.clock(&[sound.start], RATE))
            })
            .unzip();
        let samples = join_sentences(&speeches, 1.0, RATE);
        let spoken = pace_cue(&clocks, 1.0, RATE);
        assert_eq!(samples.len() as i64, spoken.samples);
        // No sample of a sound changes.
        assert_eq!(samples[150..350], audio[0][300..500]);
        let second = spoken.words.unwrap()[1] as usize;
        assert_eq!(samples[second..second + 100], audio[1][..]);
        // The margin of the second sentence is silence where its audio is shorter.
        assert!(samples[second - 150..second].iter().all(|&s| s == 0.0));
    }

    #[test]
    fn a_sentence_with_no_sound_is_an_error_that_names_it() {
        let error = sound_by_level(&[0.0; 100], "Two.", RATE).unwrap_err();
        assert!(error.contains("\"Two.\""), "{error}");
    }
}
