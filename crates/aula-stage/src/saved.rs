//! The final sound of a chapter in a file (ADR 63): `aula mix` mixes the chapter one time
//! ([`crate::mix::ChapterMix`]), and a prebuilt player plays the file. A [`SavedSound`] is the file
//! at the rate and the speed of the player. It has no music and no speech of its own: there is
//! nothing to mix.
//!
//! The file has the samples of the mix at the rate of the narration and at speed 1, as signed 16-bit
//! PCM. So at that rate and speed the sound is the mix, rounded to 16 bits. At another rate it is the
//! resample of these samples ([`crate::resample`]). At another speed the whole sound is stretched
//! with the same pitch ([`crate::stretch`]): the speech and the music under it, and the music that
//! goes on in the next chapter.
//!
//! The work goes in steps, as the steps of the mixer: between two steps a worker takes its messages.
//! A new speed keeps the samples of the resample, and only stretches them again.

use std::cell::RefCell;

use crate::chapter::FPS;
use crate::clock::Clock;
use crate::music::RATE;
use crate::resample::Resampler;
use crate::stretch::{Progress, Stretch};

/// The value of a sample of 1 in a file.
const FULL: f32 = 32_767.0;

/// The bytes of the file of `samples`.
pub fn bytes(samples: &[f32]) -> Vec<u8> {
    let pcm = |sample: &f32| ((sample.clamp(-1.0, 1.0) * FULL).round() as i16).to_le_bytes();
    samples.iter().flat_map(pcm).collect()
}

/// The samples of the file `bytes` ([`bytes`]).
pub fn samples(bytes: &[u8]) -> Vec<f32> {
    let pcm = bytes.as_chunks::<2>().0;
    pcm.iter().map(|sample| f32::from(i16::from_le_bytes(*sample)) / FULL).collect()
}

/// A speed in progress: the stretch to it, and its padded input after the resample.
#[derive(Clone, Debug)]
struct Job {
    stretch: Stretch,
    progress: Progress,
    padded: Option<Vec<f32>>,
}

/// The final sound of a chapter, for the player.
#[derive(Clone, Debug)]
pub struct SavedSound {
    /// The rate of the player, in samples per second.
    rate: u32,
    /// The samples of the file, until they are resampled.
    file: Vec<f32>,
    /// The resampler to the rate of the player: none at the rate of the narration.
    resampler: Option<Resampler>,
    /// The samples at the rate of the player that are made.
    out: RefCell<Vec<f32>>,
    /// The number of samples at the rate of the player.
    length: usize,
    job: RefCell<Option<Job>>,
}

impl SavedSound {
    /// The sound of the file `file`, for a player at `rate` samples per second. An error when it cannot be resampled
    /// to `rate`.
    pub fn new(file: &[u8], rate: u32) -> Result<SavedSound, String> {
        let file = samples(file);
        let sound = |file, out, resampler, length| SavedSound {
            rate,
            file,
            resampler,
            out: RefCell::new(out),
            length,
            job: RefCell::new(None),
        };
        if f64::from(rate) == RATE {
            let length = file.len();
            return Ok(sound(Vec::new(), file, None, length));
        }
        let resampler = Resampler::new(RATE as u32, rate)?;
        let length = resampler.length(file.len());
        Ok(sound(file, Vec::with_capacity(length), Some(resampler), length))
    }

    /// Starts the sound at `speed`. [`SavedSound::step`] makes it, and [`SavedSound::finish`] gives it. A sound that was
    /// started and not finished is dropped. An error when `speed` is not above 0.
    pub fn start(&self, speed: f64) -> Result<(), String> {
        let stretch = Stretch::new(self.rate, speed)?;
        *self.job.borrow_mut() = Some(Job { stretch, progress: Progress::default(), padded: None });
        Ok(())
    }

    /// Makes about `seconds` more of the started sound, and gives true when it is done. An error when no sound was
    /// started.
    pub fn step(&self, seconds: f64) -> Result<bool, String> {
        let mut job = self.job.borrow_mut();
        let job = job.as_mut().ok_or("no sound was started")?;
        let clock = Clock { rate: f64::from(self.rate), fps: FPS };
        let mut left = (clock.samples(seconds) as usize).max(1);
        let mut out = self.out.borrow_mut();
        if let Some(resampler) = &self.resampler {
            let count = left.min(self.length - out.len());
            let part = resampler.resample(&self.file, 0, out.len(), count);
            out.extend(part);
            left -= count;
        }
        if out.len() < self.length {
            return Ok(false);
        }
        if left > 0 && !job.stretch.done(&job.progress, self.length) {
            let padded = job.padded.get_or_insert_with(|| job.stretch.padded(&out));
            job.stretch.run(self.length, padded, &mut job.progress, left);
        }
        Ok(job.stretch.done(&job.progress, self.length))
    }

    /// The samples of the started sound, after its last step. An error when no sound was started, or when it has steps
    /// to do.
    pub fn finish(&self) -> Result<Vec<f32>, String> {
        let mut slot = self.job.borrow_mut();
        let job = slot.take().ok_or("no sound was started")?;
        let out = self.out.borrow();
        if out.len() < self.length || !job.stretch.done(&job.progress, self.length) {
            *slot = Some(job);
            return Err("the sound has steps to do".to_owned());
        }
        Ok(job.stretch.output(&out, &job.progress).to_vec())
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::stretch::stretch;

    /// The sound of `file` at `rate` and `speed`, in steps of `seconds`.
    fn played(sound: &SavedSound, speed: f64, seconds: f64) -> Vec<f32> {
        sound.start(speed).unwrap();
        while !sound.step(seconds).unwrap() {}
        sound.finish().unwrap()
    }

    #[test]
    fn a_saved_sound_is_the_resample_and_the_stretch_of_its_file() {
        let wave: Vec<f32> = (0..60_000).map(|n| (n as f32 / 9.0).sin() * 1.1).collect();
        let file = bytes(&wave);
        assert_eq!(&file[..4], [0, 0, 0x9d, 0x0f]);
        let heard = samples(&file);
        let near = |a: f32, b: &f32| (a.clamp(-1.0, 1.0) - b).abs() <= 0.5 / FULL + 1e-7;
        assert!(wave.iter().zip(&heard).all(|(a, b)| near(*a, b)));

        let sound = SavedSound::new(&file, 24_000).unwrap();
        assert_eq!(played(&sound, 1.0, 0.1), heard);
        assert_eq!(played(&sound, 1.5, 0.1), stretch(&heard, 24_000, 1.5).unwrap());

        let resampler = Resampler::new(24_000, 48_000).unwrap();
        let whole = resampler.resample(&heard, 0, 0, 120_000);
        let sound = SavedSound::new(&file, 48_000).unwrap();
        // A new speed before the end of the first one.
        sound.start(1.0).unwrap();
        assert!(!sound.step(0.5).unwrap());
        assert!(sound.finish().is_err());
        assert_eq!(played(&sound, 2.0, 0.3), stretch(&whole, 48_000, 2.0).unwrap());
        assert_eq!(played(&sound, 1.0, 9.0), whole);
        assert!(sound.finish().is_err());
    }
}
