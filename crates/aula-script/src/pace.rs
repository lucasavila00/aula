//! The pace of a cue (#1009, #1075), the same for each voice. A voice makes the audio of each
//! sentence of a cue; [`pace_speech`] finds its sound ([`sound_span`]: from the first to the last
//! 10 ms frame above -40 dBFS), keeps [`LEAD_MARGIN`] before the first sound and
//! [`TRAIL_MARGIN`] after the last, fades the outer 10 ms of each margin, and puts the pause of
//! the cue from the last sound of a sentence to the first sound of the next. [`pace_cue`] gives
//! the same places with no audio: the predicted clock of `aula check`.

use aula_stage::Clock;
use aula_stage::chapter::FPS;

use crate::narration::{Line, Spoken};

/// Seconds of the voice's audio that each sentence keeps before its first sound, so that a soft
/// onset (/h/, /f/, /s/, a breath) is not cut (#1075). Where the audio is shorter, silence fills
/// it. So each speech starts with exactly this before its first sound.
pub const LEAD_MARGIN: f64 = 0.15;
/// Seconds of the voice's audio that each sentence keeps after its last sound, so that the decay
/// of the last sound is not cut (#1075). Each speech ends with exactly this after its last sound.
pub const TRAIL_MARGIN: f64 = 0.2;

/// The sound of one sentence: samples `start..end` of its audio, and the start of each of its
/// words in its audio, when the voice gave them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct SentenceSound {
    /// The first sample of its sound.
    pub start: i64,
    /// The sample after the last sample of its sound.
    pub end: i64,
    /// The sample of its audio where each of its words starts.
    pub words: Option<Vec<i64>>,
}

/// Samples of one frame of the level scan: 10 ms.
fn scan(clock: &Clock) -> usize {
    clock.samples(0.01).max(1) as usize
}

/// A frame is sound when its RMS level is above -40 dBFS.
const SOUND: f64 = 0.01;

/// The span of sound of `audio`: from the start of its first 10 ms frame above -40 dBFS RMS to the
/// end of its last one (a last frame that is shorter counts too). None when no frame is sound.
pub fn sound_span(audio: &[f32], clock: &Clock) -> Option<(i64, i64)> {
    let frame = scan(clock);
    let mut span: Option<(i64, i64)> = None;
    for (k, chunk) in audio.chunks(frame).enumerate() {
        let power: f64 = chunk.iter().map(|&s| f64::from(s) * f64::from(s)).sum();
        if (power / chunk.len() as f64).sqrt() > SOUND {
            let (at, end) = ((k * frame) as i64, (k * frame + chunk.len()) as i64);
            span = Some((span.map_or(at, |s| s.0), end));
        }
    }
    span
}

/// The places of a cue whose sentences have the sounds `sentences` at the rate of `clock`: each
/// sentence takes [`LEAD_MARGIN`] before its first sound and [`TRAIL_MARGIN`] after its last
/// sound, and the sentences go one after the other with `pause` seconds from the last sound of
/// one to the first sound of the next (at least the two margins). A word stays in the sound of its
/// sentence. `spoken` is none: the voice counts its words.
pub fn pace_sounds(sentences: &[SentenceSound], pause: f64, clock: &Clock) -> Spoken {
    let lead = clock.samples(LEAD_MARGIN);
    let trail = clock.samples(TRAIL_MARGIN);
    let gap = (clock.samples(pause) - lead - trail).max(0);
    let mut sounds = vec![];
    let mut length = 0;
    for (k, s) in sentences.iter().enumerate() {
        if k > 0 {
            length += gap;
        }
        sounds.push(length + lead);
        length += lead + s.end - s.start + trail;
    }
    let words = sentences.iter().all(|s| s.words.is_some()).then(|| {
        sentences
            .iter()
            .zip(&sounds)
            .flat_map(|(s, &at)| {
                s.words.iter().flatten().map(move |&w| at + w.clamp(s.start, s.end) - s.start)
            })
            .collect()
    });
    Spoken {
        samples: length,
        words,
        sentences: Some(sounds.iter().map(|s| s - lead).collect()),
        sounds: Some(sounds),
        spoken: None,
    }
}

/// The words of each sentence of `line`: `(first, end)`.
fn ranges(line: &Line) -> Vec<(usize, usize)> {
    let count = line.words.len();
    line.sentences
        .iter()
        .enumerate()
        .map(|(k, &first)| (first, line.sentences.get(k + 1).copied().unwrap_or(count)))
        .collect()
}

/// The predicted clock of `line` from the sound of each of its sentences, at `sample_rate`.
pub fn pace_cue(line: &Line, sentences: &[SentenceSound], sample_rate: f64) -> Spoken {
    pace_sounds(sentences, line.sentence_pause, &Clock { rate: sample_rate, fps: FPS })
}

/// The speech of `line` from the audio of each of its sentences (`audio[k]`, at `sample_rate`),
/// and the start of each word of sentence k in its audio (`words[k]`), when the voice gave them:
/// its samples and its clock ([`pace_sounds`]). Each sound keeps its margins, with silence where
/// the audio is shorter; the outer 10 ms of each margin fade in or out, so the cut does not click,
/// and no sample of a sound changes. A sentence with no sound is an error that names it.
pub fn pace_speech(
    line: &Line,
    audio: &[Vec<f32>],
    words: Option<&[Vec<i64>]>,
    sample_rate: f64,
) -> Result<(Vec<f32>, Spoken), String> {
    let clock = Clock { rate: sample_rate, fps: FPS };
    let ranges = ranges(line);
    let sentences = audio
        .iter()
        .enumerate()
        .map(|(k, a)| {
            let (start, end) = sound_span(a, &clock).ok_or_else(|| {
                let (first, end) = ranges.get(k).copied().unwrap_or((0, 0));
                let text = line.words.get(first..end).unwrap_or_default().join(" ");
                format!("the voice gave no sound for the sentence {text:?}")
            })?;
            Ok(SentenceSound { start, end, words: words.and_then(|w| w.get(k).cloned()) })
        })
        .collect::<Result<Vec<_>, String>>()?;
    let spoken = pace_sounds(&sentences, line.sentence_pause, &clock);
    let lead = clock.samples(LEAD_MARGIN);
    let trail = clock.samples(TRAIL_MARGIN);
    let mut samples = vec![0.0f32; spoken.samples as usize];
    let fade = scan(&clock);
    for ((s, a), &sound) in sentences.iter().zip(audio).zip(spoken.sounds.iter().flatten()) {
        let at = sound - lead;
        let from = (s.start - lead).max(0);
        let to = (s.end + trail).min(a.len() as i64);
        let place = (at + from - (s.start - lead)) as usize;
        samples[place..place + (to - from) as usize]
            .copy_from_slice(&a[from as usize..to as usize]);
        let end = (at + lead + s.end - s.start + trail) as usize;
        let at = at as usize;
        for i in 0..fade {
            let gain = i as f32 / fade as f32;
            samples[at + i] *= gain;
            samples[end - 1 - i] *= gain;
        }
    }
    Ok((samples, spoken))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::narration::Kind;

    const RATE: f64 = 1000.0;
    const CLOCK: Clock = Clock { rate: RATE, fps: FPS };

    /// `silence` samples of silence, `sound` of a tone, then `after` of silence.
    fn tone(silence: usize, sound: usize, after: usize) -> Vec<f32> {
        let mut out = vec![0.0; silence];
        out.extend((0..sound).map(|i| if i % 2 == 0 { 0.5 } else { -0.5 }));
        out.extend(vec![0.0; after]);
        out
    }

    fn line(sentences: Vec<usize>, pause: f64) -> Line {
        Line {
            text: "One. Two.".into(),
            words: vec!["One.".into(), "Two.".into()],
            kind: Kind::Paragraph,
            place: None,
            pause: 0.0,
            sentences,
            sentence_pause: pause,
        }
    }

    #[test]
    fn the_sound_is_from_the_first_to_the_last_loud_frame() {
        assert_eq!(sound_span(&tone(25, 30, 25), &CLOCK), Some((20, 60)));
        assert_eq!(sound_span(&[0.0; 50], &CLOCK), None);
        // A last frame that is shorter counts.
        assert_eq!(sound_span(&tone(0, 25, 0), &CLOCK), Some((0, 25)));
    }

    #[test]
    fn each_sentence_keeps_its_margins_and_the_pause_is_between_the_sounds() {
        let sentences = [
            SentenceSound { start: 100, end: 300, words: Some(vec![100, 250, 400]) },
            SentenceSound { start: 0, end: 100, words: Some(vec![0]) },
        ];
        let spoken = pace_sounds(&sentences, 1.0, &CLOCK);
        // 150 lead, 200 sound, 200 trail, then 1000 - 350 of silence, 150 lead.
        assert_eq!(spoken.sounds, Some(vec![150, 150 + 200 + 200 + 650 + 150]));
        assert_eq!(spoken.sentences, Some(vec![0, 1200]));
        assert_eq!(spoken.samples, 1350 + 100 + 200);
        // A word stays in the sound of its sentence.
        assert_eq!(spoken.words, Some(vec![150, 300, 350, 1350]));
        // A pause shorter than the two margins is the two margins.
        assert_eq!(pace_sounds(&sentences, 0.1, &CLOCK).sounds, Some(vec![150, 700]));
    }

    #[test]
    fn the_pause_of_a_sentence_has_the_samples_of_the_pause_of_a_cue() {
        let clock = Clock { rate: 24_000.0, fps: FPS };
        let sentences = [
            SentenceSound { start: 0, end: 10, words: None },
            SentenceSound { start: 0, end: 10, words: None },
        ];
        let spoken = pace_sounds(&sentences, 2.3, &clock);
        let sounds = spoken.sounds.unwrap();
        assert_eq!(sounds[1] - (sounds[0] + 10), clock.samples(2.3));
        assert_eq!(clock.samples(2.3), 55_200);
    }

    #[test]
    fn a_speech_keeps_the_sound_and_fades_the_margins() {
        let audio = vec![tone(300, 200, 400), tone(0, 100, 0)];
        let (samples, spoken) = pace_speech(&line(vec![0, 1], 1.0), &audio, None, RATE).unwrap();
        assert_eq!(samples.len() as i64, spoken.samples);
        // No sample of a sound changes.
        assert_eq!(samples[150..350], audio[0][300..500]);
        let second = spoken.sounds.as_ref().unwrap()[1] as usize;
        assert_eq!(samples[second..second + 100], audio[1][..]);
        // The margin of the second sentence is silence where its audio is shorter.
        assert!(samples[second - 150..second].iter().all(|&s| s == 0.0));
        assert_eq!(spoken.words, None);
    }

    #[test]
    fn a_sentence_with_no_sound_is_an_error_that_names_it() {
        let audio = vec![tone(0, 100, 0), vec![0.0; 100]];
        let error = pace_speech(&line(vec![0, 1], 1.0), &audio, None, RATE).unwrap_err();
        assert!(error.contains("\"Two.\""), "{error}");
    }
}
