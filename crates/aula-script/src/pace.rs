//! The cut of the speech of a sentence (#1009, #1075), the same for each voice. A voice gives the audio of one
//! sentence, and [`speech_by_level`] finds where its sound is. [`cut_sentence`] makes the speech of the
//! sentence from the two: it keeps [`LEAD_MARGIN`] before the first sound and [`TRAIL_MARGIN`] after the
//! last, and fades the outer 10 ms of each margin. The speech of a sentence has no pause: a store keeps it as it is
//! ([ADR 59](../../docs/adr/59-speech-is-one-sentence.md)).

use aula_timing::{Clock, FPS};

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

/// Samples of one frame of the level scan: 10 ms.
fn scan(clock: &Clock) -> usize {
    clock.samples(0.01).max(1) as usize
}

/// The sound of a sentence starts at the first frame whose RMS level is above -40 dBFS.
const START: f64 = 0.01;
/// It ends after the last frame whose RMS level is above -50 dBFS. The last sound of a word fades: the
/// end of "each month" is below -40 dBFS 0.18 s before it is below -50 dBFS.
const END: f64 = 0.003_162;

/// The speech of the sentence `text` in `audio`, all the audio that a voice gave for it: its sound with its margins
/// ([`cut_sentence`]), and where that sound is in `audio`. The sound is found by its level. A sentence with no sound is an
/// error that names it.
pub fn speech_by_level(
    audio: &[f32],
    text: &str,
    sample_rate: f64,
) -> Result<(Vec<f32>, SentenceSound), String> {
    let sound = sound_by_level(audio, text, sample_rate)?;
    Ok((cut_sentence(audio, sound, sample_rate), sound))
}

/// The sound of `audio`, the audio of the sentence `text`: from the start of its first 10 ms frame above -40 dBFS
/// RMS to the end of its last one above -50 dBFS (a last frame that is shorter counts too). A sentence with no
/// sound is an error that names it.
fn sound_by_level(audio: &[f32], text: &str, sample_rate: f64) -> Result<SentenceSound, String> {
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
    fn a_speech_keeps_the_sound_of_its_sentence_and_fades_the_margins() {
        // The margin before the second sound is silence: its audio is shorter.
        for (audio, first, last) in [(tone(300, 200, 400), 300, 500), (tone(0, 100, 0), 0, 100)] {
            let (samples, sound) = speech_by_level(&audio, "One.", RATE).unwrap();
            assert_eq!(sound, SentenceSound { start: first, end: last });
            let length = (last - first) as usize;
            assert_eq!(samples.len(), 150 + length + 200);
            // No sample of a sound changes.
            assert_eq!(samples[150..150 + length], audio[first as usize..last as usize]);
            assert!(samples[..150].iter().all(|&s| s == 0.0));
        }
        // A sound in a margin fades.
        let noise = [1.0f32; 1000];
        let samples = cut_sentence(&noise, SentenceSound { start: 400, end: 500 }, RATE);
        assert_eq!((samples[0], samples[5], samples[10], samples[449]), (0.0, 0.5, 1.0, 0.0));
    }

    #[test]
    fn a_sentence_with_no_sound_is_an_error_that_names_it() {
        let error = sound_by_level(&[0.0; 100], "Two.", RATE).unwrap_err();
        assert!(error.contains("\"Two.\""), "{error}");
    }
}
