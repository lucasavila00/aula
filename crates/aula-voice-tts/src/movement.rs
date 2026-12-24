//! The rule of `envelope_movement` of config.json: the fast movement of the spectral envelope, made
//! larger where it is too small. aula-voice's `aula_voice.movement` has the same steps, and why.
//!
//! It sees the log magnitudes of the head and the voicing of each frame, and changes only voiced
//! frames. Each run of voiced frames is alone: a filter that needs a frame before or after the run
//! takes the first or the last one of the run.
//!
//! 1. The level (dB) of the head in [`BANDS`] bands.
//! 2. Its fast movement: a band-pass filter in time, less the mean of the low bands.
//! 3. The size of this movement: the root mean square over the low bands and seven frames.
//! 4. Where the size is below the number of the model, the movement gets larger, up to three times.
//! 5. The mean power of each band over the run stays, and the power of each frame stays.

use aula_kernels::exp;
use aula_kernels::transformer::take;

use crate::model::{BINS, BINS3, FFT, SAMPLE_RATE};
use crate::musl::logf;

const BANDS: usize = 36;
/// The centres of the first and the last band, in mel. The bands have equal steps.
const LOWEST_MEL: f64 = 130.0;
const HIGHEST_MEL: f64 = 2990.0;
/// Half the width of a band, as a part of its centre, and the smallest one (Hz).
const HALF_WIDTH: f64 = 0.13;
const MIN_HALF_WIDTH: f64 = 200.0;
/// The bands with a centre below this (Hz) measure the movement.
const LOW: f64 = 4000.0;
/// Above the last centre, the change falls to 0 over this (Hz).
const TAPER: f64 = 1500.0;
/// The frames before and after a frame that the band-pass filter and the smoothing see.
const REACH: usize = 4;
const SMOOTH_REACH: usize = 3;
/// The frames at each end of a run that change less: 1/3, 2/3, then all.
const EDGE: usize = 3;
/// The largest gain: the movement is three times as large.
const MOST: f32 = 2.0;
/// The largest change (dB).
const LIMIT: f32 = 6.0;
/// No division by a smaller size (dB).
const QUIET: f32 = 0.2;
const FLOOR: f32 = 1e-9;
/// dB of a power for each unit of its logarithm.
const DB: f32 = 10.0 * core::f32::consts::LOG10_E;

/// The rule of a model: the size (dB) of the movement that it wants, and the tables.
pub(crate) struct Movement {
    size: f32,
    kernel: [f32; 2 * REACH + 1],
    smooth: [f32; 2 * SMOOTH_REACH + 1],
    /// The number of low bands.
    low: usize,
    /// For each band, its first bin and the weights of its bins.
    down: Vec<(usize, Vec<f32>)>,
    /// For each bin, the band below it, and the weights of that band and of the next one.
    up: Vec<(usize, f32, f32)>,
}

/// The work space of the rule. It grows to the longest input, then stays.
#[derive(Default)]
pub(crate) struct Work {
    /// What to add to both log magnitudes [frames, BINS]. During the work, the power of each bin.
    change: Vec<f32>,
    /// The power of each band [frames, BANDS].
    band: Vec<f32>,
    /// The level (dB) of each band [frames, BANDS].
    level: Vec<f32>,
    /// The movement of each band, then its change (dB) [frames, BANDS].
    moved: Vec<f32>,
    /// The mean square of the movement of each frame.
    square: Vec<f32>,
}

impl Work {
    pub(crate) fn floats(&self) -> usize {
        self.change.capacity()
            + self.band.capacity()
            + self.level.capacity()
            + self.moved.capacity()
            + self.square.capacity()
    }

    /// The change of frame `t` of the last [`Movement::run`].
    pub(crate) fn frame(&self, t: usize) -> &[f32] {
        &self.change[t * BINS..(t + 1) * BINS]
    }
}

/// The difference of two Gaussians (0.5 and 1.6 frames): 0 for a level that stays. Its largest
/// response up to 40 Hz is 1.
fn kernel() -> [f32; 2 * REACH + 1] {
    let gaussian = |sigma: f64| {
        let w: [f64; 2 * REACH + 1] = core::array::from_fn(|i| {
            let t = (i as f64 - REACH as f64) / sigma;
            libm::exp(-0.5 * t * t)
        });
        let sum: f64 = w.iter().sum();
        w.map(|v| v / sum)
    };
    let (narrow, wide) = (gaussian(0.5), gaussian(1.6));
    let value: [f64; 2 * REACH + 1] = core::array::from_fn(|i| narrow[i] - wide[i]);
    // The rate of the frames is 80 Hz.
    let response = |hz: usize| -> f64 {
        let step = core::f64::consts::TAU * hz as f64 / 80.0;
        value.iter().enumerate().map(|(i, v)| v * libm::cos(step * (i as f64 - REACH as f64))).sum()
    };
    let peak = (0..=40).map(|hz| response(hz).abs()).fold(0.0, f64::max);
    value.map(|v| (v / peak) as f32)
}

/// The index of the frame `by - reach` frames from `t`, in the run `from..to`.
fn near(t: usize, by: usize, reach: usize, from: usize, to: usize) -> usize {
    (t + by).saturating_sub(reach).clamp(from, to - 1)
}

fn rows(values: &[f32]) -> &[[f32; BANDS]] {
    values.as_chunks().0
}

impl Movement {
    pub(crate) fn new(size: f32) -> Movement {
        let centre: [f64; BANDS] = core::array::from_fn(|i| {
            let mel = LOWEST_MEL + i as f64 * (HIGHEST_MEL - LOWEST_MEL) / (BANDS - 1) as f64;
            700.0 * (libm::exp10(mel / 2595.0) - 1.0)
        });
        let hz = |k: usize| k as f64 * SAMPLE_RATE / FFT as f64;
        let down = centre.iter().map(|&c| {
            let half = (HALF_WIDTH * c).max(MIN_HALF_WIDTH);
            let weight = |k: &usize| 1.0 - (hz(*k) - c).abs() / half;
            let bins: Vec<usize> = (0..BINS).filter(|k| weight(k) > 0.0).collect();
            let sum: f64 = bins.iter().map(weight).sum();
            (bins[0], bins.iter().map(|k| (weight(k) / sum) as f32).collect())
        });
        let up = (0..BINS).map(|k| match centre.iter().filter(|&&c| c <= hz(k)).count() {
            0 => (0, 1.0, 0.0),
            BANDS => (BANDS - 2, 0.0, (1.0 - (hz(k) - centre[BANDS - 1]) / TAPER).max(0.0) as f32),
            after => {
                let below = centre[after - 1];
                let part = (hz(k) - below) / (centre[after] - below);
                (after - 1, (1.0 - part) as f32, part as f32)
            }
        });
        let hann = |i: usize| {
            let turn = core::f64::consts::TAU * (i + 1) as f64 / (2 * SMOOTH_REACH + 2) as f64;
            ((1.0 - libm::cos(turn)) / (2 * SMOOTH_REACH + 2) as f64) as f32
        };
        Movement {
            size,
            kernel: kernel(),
            smooth: core::array::from_fn(hann),
            low: centre.iter().filter(|&&c| c < LOW).count(),
            down: down.collect(),
            up: up.collect(),
        }
    }

    /// Makes the change of each frame ([`Work::frame`]) from the output of the head's trunk
    /// [frames, BINS3] and the condition [frames, 3]. The change of an unvoiced frame is 0.
    pub(crate) fn run(&self, frames: usize, head_out: &[f32], condition: &[f32], work: &mut Work) {
        take(&mut work.change, frames * BINS).fill(0.0);
        take(&mut work.band, frames * BANDS);
        take(&mut work.level, frames * BANDS);
        take(&mut work.moved, frames * BANDS);
        take(&mut work.square, frames);
        let voiced = |t: usize| condition[3 * t + 1] >= 0.5;
        let mut from = 0;
        while from < frames {
            let to = (from..frames).find(|&t| !voiced(t)).unwrap_or(frames);
            if to > from {
                self.voiced_run(from, to, head_out, work);
            }
            from = to + 1;
        }
    }

    /// The voiced frames `from..to`.
    fn voiced_run(&self, from: usize, to: usize, head_out: &[f32], work: &mut Work) {
        let Work { change, band, level, moved, square } = work;
        for t in from..to {
            let out = &head_out[t * BINS3..(t + 1) * BINS3];
            let power = &mut change[t * BINS..(t + 1) * BINS];
            for (k, p) in power.iter_mut().enumerate() {
                *p = exp(2.0 * out[k].min(6.0)) + exp(2.0 * out[2 * BINS + k].min(6.0));
            }
            for (i, (first, weights)) in self.down.iter().enumerate() {
                let sum: f32 = weights.iter().zip(&power[*first..]).map(|(w, p)| w * p).sum();
                band[t * BANDS + i] = sum + FLOOR;
                level[t * BANDS + i] = DB * logf(sum + FLOOR);
            }
        }
        for t in from..to {
            let row = &mut moved[t * BANDS..(t + 1) * BANDS];
            row.fill(0.0);
            for (by, weight) in self.kernel.iter().enumerate() {
                let levels = &rows(level)[near(t, by, REACH, from, to)];
                for (m, l) in row.iter_mut().zip(levels) {
                    *m += weight * l;
                }
            }
            let mean = row[..self.low].iter().sum::<f32>() / self.low as f32;
            for m in row.iter_mut() {
                *m -= mean;
            }
            square[t] = row[..self.low].iter().map(|m| m * m).sum::<f32>() / self.low as f32;
        }
        for t in from..to {
            let sum = self.smooth.iter().enumerate();
            let sum: f32 = sum.map(|(by, w)| w * square[near(t, by, SMOOTH_REACH, from, to)]).sum();
            let gain = (self.size / libm::sqrtf(sum).max(QUIET) - 1.0).clamp(0.0, MOST);
            let edge = (t - from + 1).min(to - t).min(EDGE) as f32 / EDGE as f32;
            for m in &mut moved[t * BANDS..(t + 1) * BANDS] {
                *m = LIMIT * libm::tanhf(*m * (gain * edge) / LIMIT);
            }
        }
        // The mean power of each band over the run stays.
        for i in 0..BANDS {
            let (mut before, mut after) = (FLOOR, FLOOR);
            for t in from..to {
                before += band[t * BANDS + i];
                after += band[t * BANDS + i] * exp(moved[t * BANDS + i] / DB);
            }
            let more = DB * logf(after / before);
            for t in from..to {
                moved[t * BANDS + i] -= more;
            }
        }
        // To the bins. The power of each frame stays.
        for t in from..to {
            let row = &rows(moved)[t];
            let change = &mut change[t * BINS..(t + 1) * BINS];
            let (mut before, mut after) = (0.0, 0.0);
            for (value, &(i, below, above)) in change.iter_mut().zip(&self.up) {
                let power = *value + FLOOR;
                *value = (row[i] * below + row[i + 1] * above) / DB;
                before += power;
                after += power * exp(*value);
            }
            let more = logf(after / before);
            for value in change {
                *value = (*value - more) / 2.0;
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAMES: usize = 40;
    /// The unvoiced frames.
    const UNVOICED: core::ops::Range<usize> = 15..25;

    /// The formulas of aula-voice's `tests/test_envelope_movement.py` (`trunk`): the output of a
    /// trunk with a small movement, and its condition.
    fn input() -> (Vec<f32>, Vec<f32>) {
        let head_out = (0..FRAMES).flat_map(|t| {
            (0..BINS3).map(move |i| {
                let k = (i % BINS) as f64;
                let wave = libm::sin(1.3 * t as f64 + k / 25.0);
                [-1.0 + 0.1 * wave - k / 100.0, 0.0, -3.0 + 0.1 * wave][i / BINS] as f32
            })
        });
        let condition =
            (0..FRAMES).flat_map(|t| [0.0, if UNVOICED.contains(&t) { 0.0 } else { 1.0 }, 0.0]);
        (head_out.collect(), condition.collect())
    }

    fn change(size: f32) -> Vec<f32> {
        let (head_out, condition) = input();
        let mut work = Work::default();
        Movement::new(size).run(FRAMES, &head_out, &condition, &mut work);
        work.change
    }

    /// aula-voice's `movement_change` of [`input`] with the size 3.5 (frame, bin, change).
    const PARITY: [(usize, usize, f32); 12] = [
        (0, 0, -0.033_749_2),
        (0, 100, -0.073_809),
        (1, 50, -0.059_141_7),
        (7, 3, 0.071_762_4),
        (7, 200, -0.104_608_4),
        (7, 240, -0.041_013_8),
        (7, 300, -0.014_729_5),
        (14, 30, 0.029_743_3),
        (25, 30, 0.030_449_2),
        (31, 64, -0.162_809),
        (38, 120, -0.106_942_6),
        (39, 10, 0.022_661_2),
    ];

    #[test]
    fn the_change_is_that_of_aula_voice() {
        let change = change(3.5);
        for (t, k, want) in PARITY {
            let got = change[t * BINS + k];
            assert!((got - want).abs() < 2e-5, "frame {t} bin {k}: {got}, aula-voice {want}");
        }
    }

    #[test]
    fn the_unvoiced_frames_do_not_change_and_the_power_of_a_frame_stays() {
        let change = change(3.5);
        let (head_out, _) = input();
        for t in 0..FRAMES {
            let row = &change[t * BINS..(t + 1) * BINS];
            assert_eq!(UNVOICED.contains(&t), row.iter().all(|&v| v == 0.0), "frame {t}");
            let power = |k: usize| {
                let at = |part: usize| 2.0 * head_out[t * BINS3 + part * BINS + k] as f64;
                at(0).exp() + at(2).exp()
            };
            let before: f64 = (0..BINS).map(power).sum();
            let after: f64 = (0..BINS).map(|k| power(k) * (2.0 * row[k] as f64).exp()).sum();
            assert!((after / before - 1.0).abs() < 1e-5, "frame {t}: {after} for {before}");
        }
    }
}
