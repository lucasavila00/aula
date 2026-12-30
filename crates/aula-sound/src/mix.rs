//! The mixer of `aula export` and of the saved sound: it joins the two channels, the music and the narration
//! ([the layers](crate::music#the-layers)). It gives the final audio of a chapter and of a video, at the rate of the
//! narration. The live page mixes with `aula-sampler`, which gives the same samples for the same speech.
//!
//! The audio of a chapter is its music ([`crate::music::Bed::chapter`]), or silence when the
//! project has no music, with the sound of each cue added at its place. The level of the music
//! comes from the loudness of the speech of each cue, so a [`ChapterMix`] is made when each cue of
//! the chapter has its speech.
//!
//! The music of a chapter that is not the last is [`crate::music::TAIL`] seconds longer than the
//! chapter: it crossfades into the music of the next chapter. [`join`] puts the chapters one after
//! the other and adds each tail to the start of the next chapter.
//!
//! The mix is at [`GAIN_DB`]: the music and the sounds go down by the same amount, so the
//! distance of the music under the narration does not change.
//!
//! Each sample is a sum of `f32` values in a fixed order, times the gain, so every machine gives
//! the same bits.

use aula_kernels::decibels;

use crate::music::{Bed, Channel, Chapter};

/// The gain of the mix, in decibels: the layer `Headroom`, on the sum of the two channels. The loud vowels of a voice of
/// aula, with the music under them, have a true peak over 0 dBTP. At this gain, the true peak of a video is -1 dBTP or
/// lower (ITU-R BS.1770, issue #824): `crates/aula-narration/tests/with_models/music.rs`.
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

/// The music of one chapter, and the length of the chapter.
#[derive(Clone, Debug)]
pub struct ChapterMix {
    /// The music: the samples of the chapter, then its tail. Silence when the project has no music.
    music: Vec<f32>,
    /// The samples of the chapter without the tail.
    length: usize,
}

impl ChapterMix {
    /// The mix of `chapter` with the music of `bed`. An error when the rate of the chapter is not the rate of the bed.
    pub fn new(bed: &Bed, chapter: &Chapter) -> Result<ChapterMix, String> {
        Ok(ChapterMix { music: bed.chapter(chapter)?, length: chapter.length as usize })
    }

    /// The mix of a chapter of `length` samples with no music.
    pub fn silent(length: u32) -> ChapterMix {
        ChapterMix { music: vec![0.0; length as usize], length: length as usize }
    }

    /// The audio of the chapter at [`GAIN_DB`]: its music, with each of `sounds` added at its place. It has the length
    /// of the music, the chapter and its tail. An error when a sound ends after the chapter.
    pub fn mix(&self, sounds: &[Sound]) -> Result<Vec<f32>, String> {
        let narration = Channel::Narration.gain() as f32;
        let mut out = self.music.clone();
        for sound in sounds {
            let at = sound.at as usize;
            let end = at + sound.samples.len();
            if end > self.length {
                return Err(format!(
                    "a sound of samples {at} to {end} is not in the chapter of {} samples",
                    self.length
                ));
            }
            for (value, sample) in out[at..end].iter_mut().zip(sound.samples) {
                *value += *sample * narration;
            }
        }
        let gain = decibels(GAIN_DB) as f32;
        out.iter_mut().for_each(|value| *value *= gain);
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
    use crate::music::{Mix, Span, SpanKind, Stem, TAIL, Take};
    use aula_timing::SAMPLE_RATE;

    fn chapter(length: u32, index: u32, count: u32, spans: Vec<Span>) -> Chapter {
        Chapter {
            sample_rate: SAMPLE_RATE,
            length,
            index,
            count,
            spans,
            lights: vec![],
            voices: vec![],
        }
    }

    fn bed() -> Bed {
        let values: Vec<i16> = (0..97).map(|i| ((i * 7919) % 65536 - 32768) as i16).collect();
        Bed::new(
            vec![Stem {
                take: Take::new(values),
                gain_db: 0.0,
                duck_db: -10.0,
                duck_reference_db: -10.0,
                enter: 0.0,
            }],
            Mix::DEFAULT,
        )
        .unwrap()
    }

    #[test]
    fn a_silent_chapter_is_its_sounds_at_the_gain() {
        let g = decibels(GAIN_DB) as f32;
        let mix = ChapterMix::silent(10);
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
            chapter(300, 1, 3, vec![Span { start: 50, end: 150, kind: SpanKind::Speech }]);
        let music = bed.chapter(&timeline).unwrap();
        let mix = ChapterMix::new(&bed, &timeline).unwrap();
        let speech: Vec<f32> = (0..100).map(|i| i as f32 / 200.0).collect();
        let out = mix.mix(&[Sound { at: 50, samples: &speech }]).unwrap();
        assert_eq!(out.len(), 300 + (TAIL * SAMPLE_RATE) as usize);
        for (n, value) in out.iter().enumerate() {
            let sum = if (50..150).contains(&n) { music[n] + speech[n - 50] } else { music[n] };
            let want = sum * decibels(GAIN_DB) as f32;
            assert_eq!(value.to_bits(), want.to_bits(), "{n}");
        }
    }

    #[test]
    fn the_gain_keeps_the_balance_and_lowers_the_level() {
        // The music and the sounds go down by the same amount: -2 dB is 0.794 of the amplitude.
        let g = decibels(GAIN_DB);
        assert!((g - 10f64.powf(GAIN_DB / 20.0)).abs() < 1e-12);
        assert!(g < 1.0);
        let mix = ChapterMix::silent(2);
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
