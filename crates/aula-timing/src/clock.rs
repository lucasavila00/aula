//! The one clock of aula: every conversion between seconds, audio samples and frames, with one
//! rounding rule (nearest, ties to even). A time is an audio sample at the rate of the narration;
//! a picture is a frame. No other code multiplies or divides by the rate or the fps.

use serde::Serialize;

/// Frames per second of a chapter run and of its scene.
pub const FPS: f64 = 60.0;
/// Samples per second of the sound of a video: the narration, the music, the mix, the saved sound and the MP4 file have it
/// ([ADR 80]). Each source has its own rate, and its sound changes to this one when it comes in.
///
/// [ADR 80]: ../../../docs/adr/80-the-sound-has-48-khz.md
pub const SAMPLE_RATE: f64 = 48_000.0;

/// The audio rate of a narration and the frame rate of its picture.
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Clock {
    /// Audio samples per second.
    pub rate: f64,
    /// Frames per second.
    pub fps: f64,
}

impl Clock {
    /// The sample nearest to `seconds` (ties to even).
    pub fn samples(&self, seconds: f64) -> i64 {
        (seconds * self.rate).round_ties_even() as i64
    }

    /// The frame nearest to audio sample `sample` (ties to even).
    pub fn frame(&self, sample: i64) -> i64 {
        (sample as f64 / self.rate * self.fps).round_ties_even() as i64
    }

    /// The audio sample nearest to the start of frame `frame` (ties to even).
    pub fn sample(&self, frame: i64) -> i64 {
        (frame as f64 / self.fps * self.rate).round_ties_even() as i64
    }

    /// The seconds of audio sample `sample`.
    pub fn seconds(&self, sample: i64) -> f64 {
        sample as f64 / self.rate
    }

    /// The frames nearest to `seconds` (ties to even): a hold, a lead or a run time.
    pub fn frames(&self, seconds: f64) -> i64 {
        (seconds * self.fps).round_ties_even() as i64
    }

    /// The seconds of `frames` frames.
    pub fn frame_seconds(&self, frames: i64) -> f64 {
        frames as f64 / self.fps
    }

    /// The frames of a clip of `seconds`: rounded up, so the file is not cut (a float error of a
    /// whole number of frames does not add one).
    pub fn cover(&self, seconds: f64) -> i64 {
        (seconds * self.fps - 1e-9).ceil().max(0.0) as i64
    }

    /// Sample `sample` of `other` (another rate) on this clock: the same sample at the same rate.
    pub fn of(&self, other: &Clock, sample: i64) -> i64 {
        if other.rate == self.rate { sample } else { self.samples(other.seconds(sample)) }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_sample_goes_to_the_nearest_frame_with_ties_to_even() {
        let c = Clock { rate: 24_000.0, fps: 60.0 };
        let frames: Vec<i64> = [199, 200, 201, 600].iter().map(|&s| c.frame(s)).collect();
        assert_eq!(frames, [0, 0, 1, 2]);
        assert_eq!(c.sample(1), 400);
    }

    #[test]
    fn seconds_go_to_the_nearest_sample() {
        assert_eq!(Clock { rate: 24_000.0, fps: 60.0 }.samples(2.3), 55_200);
        assert_eq!(Clock { rate: 100.0, fps: 60.0 }.samples(0.125), 12);
    }

    #[test]
    fn a_clip_is_covered_by_whole_frames() {
        let c = Clock { rate: 24_000.0, fps: 60.0 };
        assert_eq!(c.cover(2.0), 120);
        assert_eq!(c.cover(2.001), 121);
    }
}
