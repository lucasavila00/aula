//! The mixer: the final audio of a chapter and of a video. It is the only mixer of aula: the
//! export (the CLI) and the web app call it, so both give the same samples.
//!
//! The audio of a chapter is its music ([`crate::music::Bed::chapter`]), or silence when the
//! project has no music, with the sound of each cue added at its place. A [`ChapterMix`] makes the
//! music of a chapter one time, and [`ChapterMix::mix`] adds the sounds: the web app gets the
//! sounds one at a time (the narrator speaks one cue after the other), and mixes the chapter again
//! when a sound comes. The samples before the first new sound do not change.
//!
//! The mixer gives the audio at the rate that its caller asks for (issue #1110). The export asks
//! for the rate of the narration (24 kHz), and resamples the video's audio once. The web app asks
//! for the rate of its audio context, the rate of the device: then neither the browser nor the
//! system resamples the sound. The mixer resamples the music one time, and each sound one time
//! ([`crate::resample`], the export's filter). The resampled sound of a cue has only the output
//! samples inside the cue (the speech is silent and faded at both ends), so a new sound changes
//! only the samples of its cue.
//!
//! The music of a chapter that is not the last is [`crate::music::TAIL`] seconds longer than the
//! chapter: it crossfades into the music of the next chapter. [`join`] puts the chapters one after
//! the other and adds each tail to the start of the next chapter.
//!
//! The mix is at [`GAIN_DB`]: the music and the sounds go down by the same amount, so the
//! balance of the music under the narration does not change.
//!
//! Each sample is a sum of `f32` values in a fixed order, times the gain, so every machine gives
//! the same bits.

use std::cell::RefCell;

use crate::music::{Bed, Chapter, RATE, decibels};
use crate::resample::Resampler;

/// The gain of the mix, in decibels. The narrator (aula-voice) speaks at about -20 LUFS, and the
/// loud vowels of its speech have a true peak of up to +0.4 dBTP. At this gain, the true peak of
/// a video is -1 dBTP or lower (ITU-R BS.1770) and its loudness is about -22 LUFS (issue #824).
pub const GAIN_DB: f64 = -2.0;

/// The sound of one cue: its first sample in the chapter, and its samples, at the rate of the
/// narration.
#[derive(Clone, Copy, Debug)]
pub struct Sound<'a> {
    /// The sample of the chapter where the sound starts.
    pub at: u32,
    /// The samples.
    pub samples: &'a [f32],
}

/// A sound that the mixer resampled: its place, its samples, and its output samples.
#[derive(Clone, Debug)]
struct Resampled {
    at: u32,
    samples: Vec<f32>,
    out: Vec<f32>,
}

/// The music of one chapter, made one time, and the length of the chapter.
#[derive(Clone, Debug)]
pub struct ChapterMix {
    /// The music at the output rate: the chapter's samples, then its tail. Silence when the
    /// project has no music.
    music: Vec<f32>,
    /// The samples of the chapter with its waits, without the tail, at the rate of the narration.
    length: usize,
    /// The resampler to the output rate: none at the rate of the narration.
    resampler: Option<Resampler>,
    /// The sounds of the last mix, resampled: a sound that comes again is not resampled again.
    kept: RefCell<Vec<Resampled>>,
}

impl ChapterMix {
    /// The mix of `chapter` with the music of `bed`, at `rate` samples per second. An error when
    /// the chapter's rate is not the rate of the bed, or when the mixer cannot resample to `rate`.
    pub fn new(bed: &Bed, chapter: &Chapter, rate: u32) -> Result<ChapterMix, String> {
        ChapterMix::at(bed.chapter(chapter)?, chapter.length as usize, rate)
    }

    /// The mix of a chapter of `length` samples with no music, at `rate` samples per second.
    pub fn silent(length: u32, rate: u32) -> Result<ChapterMix, String> {
        ChapterMix::at(vec![0.0; length as usize], length as usize, rate)
    }

    fn at(music: Vec<f32>, length: usize, rate: u32) -> Result<ChapterMix, String> {
        let resampler =
            if f64::from(rate) == RATE { None } else { Some(Resampler::new(RATE as u32, rate)?) };
        let music = match &resampler {
            Some(r) => r.resample(&music, 0, 0, r.length(music.len())),
            None => music,
        };
        Ok(ChapterMix { music, length, resampler, kept: RefCell::new(Vec::new()) })
    }

    /// The samples of the chapter with its waits, without the tail, at the rate of the narration.
    pub fn length(&self) -> usize {
        self.length
    }

    /// The audio of the chapter at the output rate: its music, with each of `sounds` added at its
    /// place, at [`GAIN_DB`]. It has the length of the music: the chapter, and its tail. An error
    /// when a sound ends after the chapter.
    pub fn mix(&self, sounds: &[Sound]) -> Result<Vec<f32>, String> {
        let mut out = self.music.clone();
        let mut kept = self.kept.borrow_mut();
        let mut now = Vec::with_capacity(sounds.len());
        for sound in sounds {
            let at = sound.at as usize;
            let end = at + sound.samples.len();
            if end > self.length {
                return Err(format!(
                    "a sound of samples {at} to {end} is not in the chapter of {} samples",
                    self.length
                ));
            }
            match &self.resampler {
                None => {
                    for (value, sample) in out[at..end].iter_mut().zip(sound.samples) {
                        *value += *sample;
                    }
                }
                Some(r) => {
                    let found = kept
                        .iter()
                        .position(|k| k.at == sound.at && k.samples == sound.samples)
                        .map(|i| kept.swap_remove(i));
                    let resampled = found.unwrap_or_else(|| {
                        let first = r.first(at);
                        let count = r.first(end) - first;
                        Resampled {
                            at: sound.at,
                            samples: sound.samples.to_vec(),
                            out: r.resample(sound.samples, at, first, count),
                        }
                    });
                    let first = r.first(at);
                    for (value, sample) in out[first..].iter_mut().zip(&resampled.out) {
                        *value += *sample;
                    }
                    now.push(resampled);
                }
            }
        }
        *kept = now;
        let gain = decibels(GAIN_DB) as f32;
        for value in &mut out {
            *value *= gain;
        }
        Ok(out)
    }
}

/// One chapter of a video for [`join`]: its audio (from [`ChapterMix::mix`]) and its length
/// without the tail.
#[derive(Clone, Copy, Debug)]
pub struct Part<'a> {
    /// The audio of the chapter, with its tail.
    pub samples: &'a [f32],
    /// The samples of the chapter without the tail: the next chapter starts here.
    pub length: u32,
}

/// The audio of a video: each chapter after the one before it, at the sum of the lengths before
/// it. The tail of a chapter is added to the start of the chapters after it. The video has the
/// sum of the lengths: a tail after the end is cut.
pub fn join(parts: &[Part]) -> Vec<f32> {
    let total: usize = parts.iter().map(|p| p.length as usize).sum();
    let mut out = vec![0.0f32; total];
    let mut start = 0usize;
    for part in parts {
        let end = (start + part.samples.len()).min(total);
        for (value, sample) in out[start..end].iter_mut().zip(part.samples) {
            *value += *sample;
        }
        start += part.length as usize;
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::music::{RATE, Span, SpanKind, Stem, TAIL};

    fn chapter(length: u32, first: bool, last: bool, spans: Vec<Span>) -> Chapter {
        Chapter { sample_rate: RATE, length, first, last, spans }
    }

    fn bed() -> Bed {
        let values: Vec<i16> = (0..97).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        Bed::new(vec![Stem { samples: values, gain_db: 0.0, duck_db: -10.0 }], RATE).unwrap()
    }

    #[test]
    fn a_silent_chapter_is_its_sounds_at_the_gain() {
        let g = decibels(GAIN_DB) as f32;
        let mix = ChapterMix::silent(10, RATE as u32).unwrap();
        let out = mix
            .mix(&[
                Sound { at: 2, samples: &[0.5, 0.25] },
                Sound { at: 7, samples: &[1.0, 1.0, 1.0] },
            ])
            .unwrap();
        let want = [0.0, 0.0, 0.5, 0.25, 0.0, 0.0, 0.0, 1.0, 1.0, 1.0].map(|x: f32| x * g);
        assert_eq!(out, want.to_vec());
        assert!(mix.mix(&[Sound { at: 8, samples: &[1.0, 1.0, 1.0] }]).is_err());
    }

    #[test]
    fn the_mix_is_the_music_and_the_sounds_at_the_gain() {
        let bed = bed();
        let timeline =
            chapter(300, false, false, vec![Span { start: 50, end: 150, kind: SpanKind::Speech }]);
        let music = bed.chapter(&timeline).unwrap();
        let mix = ChapterMix::new(&bed, &timeline, RATE as u32).unwrap();
        let speech: Vec<f32> = (0..100).map(|i| i as f32 / 200.0).collect();
        let out = mix.mix(&[Sound { at: 50, samples: &speech }]).unwrap();
        assert_eq!(out.len(), 300 + (TAIL * RATE) as usize);
        for (n, value) in out.iter().enumerate() {
            let sum = if (50..150).contains(&n) { music[n] + speech[n - 50] } else { music[n] };
            let want = sum * decibels(GAIN_DB) as f32;
            assert_eq!(value.to_bits(), want.to_bits(), "{n}");
        }
    }

    #[test]
    fn a_new_sound_changes_only_its_samples() {
        // The web app mixes a chapter again when a sound comes: the samples before it are the
        // same bits, so the player can change the mix with no click. At another rate too: the
        // mixer resamples each sound into the output samples of its own place.
        let bed = bed();
        let timeline = chapter(4000, true, false, vec![]);
        let one: Vec<f32> = (0..500).map(|i| (i as f32 * 0.37).sin() * 0.1).collect();
        let two: Vec<f32> = (0..800).map(|i| (i as f32 * 0.91).sin() * 0.2).collect();
        for rate in [24_000u32, 48_000, 44_100] {
            let mix = ChapterMix::new(&bed, &timeline, rate).unwrap();
            let before = mix.mix(&[Sound { at: 0, samples: &one }]).unwrap();
            let sounds = [Sound { at: 0, samples: &one }, Sound { at: 2000, samples: &two }];
            let after = mix.mix(&sounds).unwrap();
            // The first output sample at or after input sample `n`.
            let first = |n: u64| (n * u64::from(rate)).div_ceil(RATE as u64) as usize;
            let changed = first(2000)..first(2800);
            assert_eq!(after.len(), first(4000 + (TAIL * RATE) as u64));
            for n in 0..before.len() {
                if !changed.contains(&n) {
                    assert_eq!(before[n].to_bits(), after[n].to_bits(), "{rate}: {n}");
                }
            }
            // The mixer keeps the resampled sounds of its last mix: a new mixer gives the same bits.
            let fresh = ChapterMix::new(&bed, &timeline, rate).unwrap().mix(&sounds).unwrap();
            assert_eq!(fresh, after, "{rate}");
        }
    }

    #[test]
    fn the_gain_keeps_the_balance_and_lowers_the_level() {
        // The music and the sounds go down by the same amount: -2 dB is 0.794 of the amplitude.
        let g = decibels(GAIN_DB);
        assert!((g - 10f64.powf(GAIN_DB / 20.0)).abs() < 1e-12);
        assert!(g < 1.0);
        let mix = ChapterMix::silent(2, RATE as u32).unwrap();
        let out = mix.mix(&[Sound { at: 0, samples: &[1.0, -0.5] }]).unwrap();
        assert_eq!(out[1] / out[0], -0.5);
    }

    #[test]
    fn join_adds_each_tail_to_the_next_chapter() {
        let a = [1.0f32, 1.0, 1.0, 0.5, 0.25];
        let b = [2.0f32, 2.0, 2.0, 2.0];
        let c = [3.0f32, 3.0, 3.0];
        let out = join(&[
            Part { samples: &a, length: 3 },
            Part { samples: &b, length: 2 },
            Part { samples: &c, length: 3 },
        ]);
        assert_eq!(out, vec![1.0, 1.0, 1.0, 2.5, 2.25, 5.0, 5.0, 3.0]);
    }
}
