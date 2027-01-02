//! The resampler of aula. It changes the sound of each source (a voice of aula, a speech server and the
//! files of the music) to the rate of the video ([`aula_timing::SAMPLE_RATE`]), one time. The player also changes the mix
//! to the rate of its audio context (the rate of the device), so that neither the browser nor the
//! system resamples the sound (issue #1110).
//!
//! It is a polyphase filter with the response of the export's resampler of a clip (swresample with
//! `filter_size=256:cutoff=0.99`, a Kaiser window with β 9), made as swresample makes it
//! (`build_filter` of libswresample/resample.c): 256 taps of a windowed sinc. When the rate goes
//! up, swresample does not use the cutoff: the sinc is cut at the Nyquist frequency of the input
//! (12 kHz for a voice of aula), the band stays flat to about 0.97 of it, and the images of the input above 1.03 of it are
//! more than 90 dB down. When the rate goes down, the cut is at 0.99 of the output's Nyquist
//! frequency, and the filter is longer by the same factor. Each phase is divided by the sum of
//! phase 0, as in swresample.
//!
//! Output sample `n` is the value of the input at input position `n * input / output`: the
//! output has no delay. The phases are exact: the filter has one phase for each output sample of
//! a period of `output / gcd(input, output)` samples (2 from 24 kHz to 48 kHz, 160 from 44.1 kHz).
//!
//! The code uses only additions, multiplications, divisions and square roots (its own sine and
//! Bessel function), so every machine gives the same bits.

use aula_diagnostic::count;

/// Taps of the filter, when the rate goes up: the export's `filter_size`.
const TAPS: usize = 256;
/// The cutoff, as a part of the lower Nyquist frequency: the export's `cutoff`.
const CUTOFF: f64 = 0.99;
/// The β of the Kaiser window: swresample's default.
const BETA: f64 = 9.0;
/// The most phases of a filter: a rate whose period with the input is longer is an error.
const MAX_PHASES: usize = 4096;

/// The greatest common divisor.
fn gcd(a: u64, b: u64) -> u64 {
    if b == 0 { a } else { gcd(b, a % b) }
}

/// The sine of `x`, from its Taylor series after a reduction to `[-π, π]`.
fn sine(x: f64) -> f64 {
    let pi = std::f64::consts::PI;
    let turns = (x / (2.0 * pi)).round();
    let x = x - turns * 2.0 * pi;
    // sin(x) = sin(π - x): the series converges fast on [-π/2, π/2].
    let x = if x > pi / 2.0 {
        pi - x
    } else if x < -pi / 2.0 {
        -pi - x
    } else {
        x
    };
    let mut term = x;
    let mut sum = x;
    for k in 1..=12 {
        let k = f64::from(k);
        term = -term * x * x / ((2.0 * k) * (2.0 * k + 1.0));
        sum += term;
    }
    sum
}

/// The modified Bessel function of order 0 (the Kaiser window).
fn bessel0(x: f64) -> f64 {
    let mut sum = 1.0;
    let mut term = 1.0;
    let mut k = 1.0;
    while term > 1e-17 * sum {
        let half = x / (2.0 * k);
        term *= half * half;
        sum += term;
        k += 1.0;
    }
    sum
}

/// All of `samples` at `input` samples per second, at `output` samples per second. An error as in [`Resampler::new`].
pub fn resampled(samples: Vec<f32>, input: u32, output: u32) -> Result<Vec<f32>, String> {
    if input == output {
        return Ok(samples);
    }
    let resampler = Resampler::new(input, output)?;
    Ok(resampler.resample(&samples, 0, 0, resampler.length(samples.len())))
}

/// The resampler from `input` to `output` samples per second.
#[derive(Clone, Debug)]
pub struct Resampler {
    /// Input samples of one period of the phases.
    step: usize,
    /// The phases: output samples of one period.
    phases: usize,
    /// The tap of each phase at the input sample before the output sample.
    center: usize,
    /// The taps of each phase: the filter's taps, then zeros to a multiple of 8.
    width: usize,
    /// The taps of each phase, `width` of them: phase `p` is the filter at `p / phases` of a
    /// sample after an input sample. Tap `k` is input sample `k - center` from that sample.
    taps: Vec<f32>,
    /// For each phase, true when it is the input sample itself (one tap of 1, the others 0):
    /// phase 0 when the rate goes up, so half of the samples at 48 kHz cost nothing.
    identity: Vec<bool>,
}

impl Resampler {
    /// The resampler from `input` to `output` samples per second. An error when a rate is 0, or
    /// when the rates have more than 4096 phases.
    pub fn new(input: u32, output: u32) -> Result<Resampler, String> {
        if input == 0 || output == 0 {
            return Err(format!(
                "no resampler from {} to {} samples a second",
                count(input),
                count(output)
            ));
        }
        let g = gcd(u64::from(input), u64::from(output));
        let step = (u64::from(input) / g) as usize;
        let phases = (u64::from(output) / g) as usize;
        if phases > MAX_PHASES {
            return Err(format!(
                "the sound cannot go from {} to {} samples a second: the rates have {} phases, and the resampler has at most {}",
                count(input),
                count(output),
                count(phases),
                count(MAX_PHASES)
            ));
        }
        // swresample: `factor = min(out * cutoff / in, 1)`, `filter_length = ceil(size / factor)`,
        // `center = (filter_length - 1) / 2`.
        let factor = (f64::from(output) * CUTOFF / f64::from(input)).min(1.0);
        let count = (TAPS as f64 / factor).ceil() as usize;
        let center = (count - 1) / 2;
        let width = count.div_ceil(8) * 8;
        let pi = std::f64::consts::PI;
        let mut rows = vec![0.0f64; phases * width];
        for p in 0..phases {
            let frac = p as f64 / phases as f64;
            for k in 0..count {
                let t = k as f64 - center as f64 - frac;
                let x = pi * factor * t;
                // At a whole multiple of π the sine is 0 exactly: so phase 0 of a filter with no
                // cut (the rate goes up) is the input sample, with no rounding.
                let turns = factor * t;
                let sinc = if x == 0.0 {
                    1.0
                } else if turns == turns.round() {
                    0.0
                } else {
                    sine(x) / x
                };
                let w = 2.0 * t / count as f64;
                let window = bessel0(BETA * (1.0 - w * w).max(0.0).sqrt());
                rows[p * width + k] = sinc * window;
            }
        }
        let norm: f64 = rows[..width].iter().sum();
        let taps: Vec<f32> = rows.iter().map(|value| (value / norm) as f32).collect();
        let identity = (0..phases)
            .map(|p| {
                let row = &taps[p * width..(p + 1) * width];
                row.iter().enumerate().all(|(k, &v)| v == if k == center { 1.0 } else { 0.0 })
            })
            .collect();
        Ok(Resampler { step, phases, center, width, taps, identity })
    }

    /// The first output sample at or after input sample `at`.
    fn first(&self, at: usize) -> usize {
        (at * self.phases).div_ceil(self.step)
    }

    /// The output samples of `length` input samples: each output sample whose position is in the
    /// input.
    pub fn length(&self, length: usize) -> usize {
        self.first(length)
    }

    /// The input sample at or before output sample `n`.
    fn sample(&self, n: usize) -> usize {
        n * self.step / self.phases
    }

    /// The input samples that output samples `first` to `first + count` read: from `from` (which
    /// can be before 0) to `to`.
    pub fn reads(&self, first: usize, count: usize) -> (isize, isize) {
        let last = self.sample(first + count.max(1) - 1);
        let from = self.sample(first) as isize - self.center as isize;
        (from, last as isize - self.center as isize + self.width as isize)
    }

    /// Output samples `first` to `first + count` of `input`, whose first sample is input sample
    /// `at`. The input is 0 outside its samples.
    pub fn resample(&self, input: &[f32], at: isize, first: usize, count: usize) -> Vec<f32> {
        if count == 0 {
            return Vec::new();
        }
        let width = self.width;
        // The input that the outputs read, with zeros out of `input`.
        let (from, to) = self.reads(first, count);
        let mut window = vec![0.0f32; (to - from) as usize];
        let start = from.max(at);
        let end = to.min(at + input.len() as isize);
        if start < end {
            window[(start - from) as usize..(end - from) as usize]
                .copy_from_slice(&input[(start - at) as usize..(end - at) as usize]);
        }
        let mut out = Vec::with_capacity(count);
        for n in first..first + count {
            let position = n * self.step;
            let sample = position / self.phases;
            let phase = position % self.phases;
            // Tap k reads input sample `sample + k - center`: window sample
            // `sample + k - center - from`.
            let offset = (sample as isize - self.center as isize - from) as usize;
            if self.identity[phase] {
                out.push(window[offset + self.center]);
            } else {
                out.push(dot(
                    &window[offset..offset + width],
                    &self.taps[phase * width..(phase + 1) * width],
                ));
            }
        }
        out
    }
}

/// The sum of the products of `a` and `b` (the same length, a multiple of 8), in 8 lanes and then
/// in a fixed order: the same bits on every machine.
fn dot(a: &[f32], b: &[f32]) -> f32 {
    let mut lanes = [0.0f32; 8];
    for (x, y) in a.as_chunks::<8>().0.iter().zip(b.as_chunks::<8>().0) {
        for j in 0..8 {
            lanes[j] += x[j] * y[j];
        }
    }
    ((lanes[0] + lanes[1]) + (lanes[2] + lanes[3]))
        + ((lanes[4] + lanes[5]) + (lanes[6] + lanes[7]))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The level in dB of the tone at `f` Hz in `x` (at `rate`), against `amplitude`.
    fn level(x: &[f32], rate: f64, f: f64, amplitude: f64) -> f64 {
        let n = x.len() as f64;
        let (mut re, mut im, mut sum) = (0.0, 0.0, 0.0);
        for (i, &v) in x.iter().enumerate() {
            let i = i as f64;
            let w = 0.5 - 0.5 * (2.0 * std::f64::consts::PI * i / n).cos();
            let a = 2.0 * std::f64::consts::PI * f * i / rate;
            re += f64::from(v) * w * a.cos();
            im += f64::from(v) * w * a.sin();
            sum += w;
        }
        20.0 * ((2.0 * re.hypot(im) / sum) / amplitude).log10()
    }

    #[test]
    fn the_sine_is_the_sine() {
        for i in -2000..2000 {
            let x = f64::from(i) * 0.0137;
            assert!((sine(x) - x.sin()).abs() < 1e-14, "{x}");
        }
    }

    #[test]
    fn the_band_stays_and_no_image_comes() {
        // Tones of the band at 24 kHz, the top one at 11.5 kHz: each keeps its level at 48 kHz and
        // at 44.1 kHz, and its image (24 kHz less its frequency) is far down.
        let tones = [1000.0, 6000.0, 11_000.0, 11_500.0];
        let input: Vec<f32> = (0..24_000)
            .map(|i| {
                tones
                    .iter()
                    .map(|f| 0.2 * (2.0 * std::f64::consts::PI * f * f64::from(i) / 24_000.0).sin())
                    .sum::<f64>() as f32
            })
            .collect();
        for output in [48_000u32, 44_100] {
            let r = Resampler::new(24_000, output).unwrap();
            let out = r.resample(&input, 0, 0, r.length(input.len()));
            assert_eq!(out.len(), r.length(input.len()));
            let rate = f64::from(output);
            let part = &out[(rate * 0.2) as usize..(rate * 0.8) as usize];
            for f in tones {
                let kept = level(part, rate, f, 0.2);
                let image = level(part, rate, 24_000.0 - f, 0.2);
                assert!(kept.abs() < 0.01, "{f} Hz at {output}: {kept} dB");
                assert!(image < -90.0, "the image of {f} Hz at {output}: {image} dB");
            }
        }
    }

    #[test]
    fn a_constant_stays_and_the_output_has_no_delay() {
        let r = Resampler::new(24_000, 44_100).unwrap();
        let out = r.resample(&[0.5; 4800], 0, 0, r.length(4800));
        // Phase 0 sums to 1; the other phases of swresample's filter sum to 1 within 3e-6
        // (0.00003 dB).
        for &v in &out[1000..7000] {
            assert!((v - 0.5).abs() < 2e-6, "{v}");
        }
        // An impulse at input sample 1000 peaks at its output sample (1000 * 147 / 80 = 1837.5:
        // between 1837 and 1838).
        let mut impulse = vec![0.0f32; 2400];
        impulse[1000] = 1.0;
        let up2 = Resampler::new(24_000, 48_000).unwrap();
        let up = up2.resample(&impulse, 0, 0, up2.length(impulse.len()));
        let peak = (0..up.len()).max_by(|&a, &b| up[a].total_cmp(&up[b])).unwrap();
        assert_eq!(peak, 2000);
        // At twice the rate, phase 0 is the input sample itself.
        assert_eq!(up[2000], 1.0);
    }

    #[test]
    fn the_same_rate_and_odd_rates() {
        assert!(Resampler::new(24_000, 47_999).is_err());
        assert!(Resampler::new(0, 48_000).is_err());
        let down = Resampler::new(24_000, 16_000).unwrap();
        assert_eq!(down.length(2400), 1600);
    }
}
