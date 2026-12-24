//! The time stretch of the player's speed (issue #1151): the audio of a chapter at speed `k` is
//! `1 / k` as long, with the same pitch. The web app plays a chapter at 1.25×, 1.5×, 1.75× or 2×
//! with it; `aula export` is at 1×.
//!
//! The method is WSOLA (overlap-add with a search for the best match, Verhelst and Roelands 1993),
//! a time-scale method for speech. The output is made in blocks of [`HOP`] seconds. Block `b` is a
//! cross-fade from the input at `c[b]` (the end of the frame before it) to the input at
//! `c[b + 1] - hop` (the start of the next frame). The center of the next frame, `c[b + 1]`, is the
//! place within [`TOLERANCE`] of its nominal place, `(b + 1) · hop · k`, whose samples are most
//! like the natural continuation of the frame before it (the input at `c[b]`): so the two sounds
//! of a cross-fade have the same phase, and a voice keeps its pitch. The search is coarse first
//! (at about [`COARSE_RATE`] samples a second), then fine around the best coarse place.
//!
//! The output sample `j` is the input near sample `j · k`: never more than [`TOLERANCE`] from it.
//! So the picture, which runs `k` times faster, stays in sync with the sound.
//!
//! At speed 1 the stretch is the identity: its output is its input.
//!
//! The stretch is in steps ([`Stretch::run`]), as the mix is: the web app's worker takes the
//! messages of the page between two steps. A new input that is the same as the last one before a
//! sample keeps the blocks that read only samples before it ([`Stretch::rewind`]), and makes the
//! same bits as a new stretch: a new cue in a chapter stretches the chapter only from the cue on.
//!
//! Each sample is a sum of `f32` values in a fixed order, so every machine gives the same bits.

use crate::chapter::FPS;
use crate::clock::Clock;

/// Seconds of a block: the length of a cross-fade, and half the length of a frame.
pub const HOP: f64 = 0.015;
/// The most seconds that the center of a frame can be from its nominal place.
pub const TOLERANCE: f64 = 0.010;
/// The samples per second of the coarse search.
pub const COARSE_RATE: f64 = 6000.0;

/// The stretch of audio at one rate to one speed.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Stretch {
    speed: f64,
    /// Samples of a block.
    hop: usize,
    /// Samples of the tolerance.
    tolerance: usize,
    /// The step of the coarse search, in samples.
    step: usize,
}

/// The samples of the input from sample `origin` on, which a block reads.
#[derive(Clone, Copy)]
struct Window<'a> {
    samples: &'a [f32],
    origin: isize,
}

impl<'a> Window<'a> {
    /// The `count` samples from sample `from` of the input.
    fn at(&self, from: isize, count: usize) -> &'a [f32] {
        let from = (from - self.origin) as usize;
        &self.samples[from..from + count]
    }
}

/// A stretch in progress: the center of each frame that it placed, and the output of the blocks
/// that it made.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Progress {
    /// The center of frame `b`, in samples of the input: frame `b` starts at `centers[b] - hop`.
    centers: Vec<isize>,
    /// The output of the blocks made: `hop` samples each.
    out: Vec<f32>,
}

impl Stretch {
    /// The stretch to `speed` of audio at `rate` samples per second. An error when `speed` is not
    /// a number above 0.
    pub fn new(rate: u32, speed: f64) -> Result<Stretch, String> {
        if !(speed.is_finite() && speed > 0.0) {
            return Err(format!("a speed of {speed} is not a speed: it must be more than 0"));
        }
        let clock = Clock { rate: f64::from(rate), fps: FPS };
        Ok(Stretch {
            speed,
            hop: (clock.samples(HOP) as usize).max(1),
            tolerance: clock.samples(TOLERANCE) as usize,
            step: ((clock.rate / COARSE_RATE).round() as usize).max(1),
        })
    }

    /// The speed.
    pub fn speed(&self) -> f64 {
        self.speed
    }

    /// True at speed 1: the output is the input.
    pub fn identity(&self) -> bool {
        self.speed == 1.0
    }

    /// The samples of the output of `input` samples: `input / speed`, up.
    pub fn length(&self, input: usize) -> usize {
        if self.identity() { input } else { (input as f64 / self.speed).ceil() as usize }
    }

    /// The blocks of the output of `input` samples.
    fn blocks(&self, input: usize) -> usize {
        if self.identity() { 0 } else { self.length(input).div_ceil(self.hop) }
    }

    /// The nominal center of frame `b`: `b · hop · speed`.
    fn nominal(&self, b: usize) -> isize {
        (b as f64 * self.hop as f64 * self.speed).round() as isize
    }

    /// The zeros before the input in [`Stretch::padded`]: a frame can start that many samples
    /// before the input.
    fn front(&self) -> usize {
        self.hop + self.tolerance
    }

    /// `input` with zeros before it and after it, so that each read of the stretch is in it.
    pub fn padded(&self, input: &[f32]) -> Vec<f32> {
        let blocks = self.blocks(input.len());
        let reads = (self.nominal(blocks + 1).max(0) as usize) + self.tolerance + self.hop;
        let mut out = vec![0.0; self.front() + reads.max(input.len()) + self.hop];
        out[self.front()..self.front() + input.len()].copy_from_slice(input);
        out
    }

    /// True when `progress` made every block of an input of `input` samples.
    pub fn done(&self, progress: &Progress, input: usize) -> bool {
        progress.out.len() >= self.length(input) || self.identity()
    }

    /// Makes blocks of the stretch of `input` (its samples are in `padded`, from
    /// [`Stretch::padded`]) until it made `samples` output samples or more, or the stretch is done.
    /// Gives how many output samples it made.
    pub fn run(
        &self,
        input: usize,
        padded: &[f32],
        progress: &mut Progress,
        samples: usize,
    ) -> usize {
        let blocks = self.blocks(input);
        if progress.centers.is_empty() {
            progress.centers.push(0);
        }
        let mut made = 0;
        while made < samples {
            let b = progress.out.len() / self.hop;
            if b >= blocks {
                break;
            }
            let window = Window { samples: padded, origin: -(self.front() as isize) };
            let next = self.block(window, progress.centers[b], b, &mut progress.out);
            progress.centers.push(next);
            made += self.hop;
        }
        made
    }

    /// Adds block `b` to `out`, from the frame at `center`: the center of the next frame.
    fn block(&self, window: Window, center: isize, b: usize, out: &mut Vec<f32>) -> isize {
        let next = self.search(window, center, self.nominal(b + 1));
        let from = window.at(center, self.hop);
        let to = window.at(next - self.hop as isize, self.hop);
        let alike = correlation(from, to);
        let hop = self.hop as f32;
        for n in 0..self.hop {
            let t = n as f32 / hop;
            let (a, b) = (1.0 - t, t);
            // Two sounds that are alike add as amplitudes, and two that are not as powers:
            // the gain keeps the level of both through the cross-fade.
            let gain = 1.0 / (a * a + b * b + 2.0 * alike * a * b).sqrt();
            out.push((from[n] * a + to[n] * b) * gain);
        }
        next
    }

    /// The samples of `blocks` blocks of the output.
    pub fn span(&self, blocks: usize) -> usize {
        blocks * self.hop
    }

    /// The center of the frame of block `b` in a stretch that starts there.
    pub fn center(&self, b: usize) -> isize {
        self.nominal(b)
    }

    /// The samples of the input that `count` blocks from block `first` read, when the frame of the first one is at
    /// `center`: from the first number to before the second one. They can be out of the input.
    pub fn reads(&self, first: usize, count: usize, center: isize) -> (isize, isize) {
        let around = (self.tolerance + self.hop) as isize;
        let end = self.nominal(first + count) + around;
        (center.min(self.nominal(first + 1) - around), end.max(center + self.hop as isize))
    }

    /// The output of `count` blocks from block `first`, whose frame is at `center`, and the center of the frame of the
    /// block after them. `input` has the samples of [`Stretch::reads`]. A stretch in such parts has the same bits as
    /// [`Stretch::run`].
    pub fn part(
        &self,
        input: &[f32],
        first: usize,
        count: usize,
        center: isize,
    ) -> (Vec<f32>, isize) {
        let window = Window { samples: input, origin: self.reads(first, count, center).0 };
        let mut out = Vec::with_capacity(self.span(count));
        let after = (first..first + count)
            .fold(center, |center, b| self.block(window, center, b, &mut out));
        (out, after)
    }

    /// The output of a stretch that is done: the stretch of `input`.
    pub fn output<'a>(&self, input: &'a [f32], progress: &'a Progress) -> &'a [f32] {
        if self.identity() { input } else { &progress.out[..self.length(input.len())] }
    }

    /// Keeps the blocks of `progress` that read only input samples before `changed`: a new input
    /// that is the same before `changed` makes them again with the same bits.
    pub fn rewind(&self, progress: &mut Progress, changed: usize) {
        let made = progress.out.len() / self.hop;
        let changed = changed as isize;
        // Block `b` reads the end of frame `b` (`centers[b]` to `centers[b] + hop`) and the places
        // that it searches for frame `b + 1` (to its nominal center and the tolerance).
        let first = (0..made)
            .find(|&b| {
                let end = (progress.centers[b] + self.hop as isize)
                    .max(self.nominal(b + 1) + self.tolerance as isize);
                end > changed
            })
            .unwrap_or(made);
        progress.centers.truncate(first + 1);
        progress.out.truncate(first * self.hop);
    }

    /// How much the frame that starts at input sample `start` is like `natural` (the samples after
    /// the frame before), over every `stride`-th sample: their correlation over the root of its
    /// energy. 0 for a frame of silence.
    fn score(&self, window: Window, natural: &[f32], start: isize, stride: usize) -> f32 {
        let frame = window.at(start, self.hop);
        let mut dot = 0.0f32;
        let mut energy = 0.0f32;
        for n in (0..self.hop).step_by(stride) {
            dot += natural[n] * frame[n];
            energy += frame[n] * frame[n];
        }
        if energy > 0.0 { dot / energy.sqrt() } else { 0.0 }
    }

    /// The center of the frame after the frame at `center`: the place within the tolerance of
    /// `nominal` that is most like the natural continuation. The nominal place on a tie, then the
    /// place nearest to it.
    fn search(&self, window: Window, center: isize, nominal: isize) -> isize {
        let natural = window.at(center, self.hop);
        let hop = self.hop as isize;
        let tolerance = self.tolerance as isize;
        let step = self.step as isize;
        let score = |delta: isize, stride: usize| {
            self.score(window, natural, nominal + delta - hop, stride)
        };
        // Coarse: each `step` samples, over each `step`-th sample.
        let mut best = 0isize;
        let mut top = score(0, self.step);
        for j in 1..=tolerance / step {
            for delta in [-j * step, j * step] {
                let value = score(delta, self.step);
                if value > top {
                    top = value;
                    best = delta;
                }
            }
        }
        // Fine: each sample, near the best coarse place.
        let coarse = best;
        let mut top = score(coarse, 1);
        for j in 1..step {
            for delta in [coarse - j, coarse + j] {
                if delta.abs() > tolerance {
                    continue;
                }
                let value = score(delta, 1);
                if value > top {
                    top = value;
                    best = delta;
                }
            }
        }
        nominal + best
    }
}

/// The correlation of `a` and `b`, from 0 (not alike, or opposite) to 1 (the same shape). 1 when
/// one of them is silence.
fn correlation(a: &[f32], b: &[f32]) -> f32 {
    let (mut dot, mut aa, mut bb) = (0.0f32, 0.0f32, 0.0f32);
    for (x, y) in a.iter().zip(b) {
        dot += x * y;
        aa += x * x;
        bb += y * y;
    }
    if aa > 0.0 && bb > 0.0 { (dot / (aa.sqrt() * bb.sqrt())).clamp(0.0, 1.0) } else { 1.0 }
}

/// The stretch of `input` (audio at `rate` samples per second) to `speed`, in one step: the
/// reference of the tests.
#[cfg(test)]
pub(crate) fn stretch(input: &[f32], rate: u32, speed: f64) -> Result<Vec<f32>, String> {
    let s = Stretch::new(rate, speed)?;
    let padded = s.padded(input);
    let mut progress = Progress::default();
    s.run(input.len(), &padded, &mut progress, usize::MAX);
    Ok(s.output(input, &progress).to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::f64::consts::TAU;

    const RATE: u32 = 48_000;
    const SPEEDS: [f64; 4] = [1.25, 1.5, 1.75, 2.0];

    /// A tone of `hz` for `seconds`.
    fn tone(hz: f64, seconds: f64) -> Vec<f32> {
        let n = (seconds * f64::from(RATE)) as usize;
        (0..n).map(|i| (0.5 * (TAU * hz * i as f64 / f64::from(RATE)).sin()) as f32).collect()
    }

    /// A sound like speech: a voice of harmonics whose pitch moves (an intonation of 100 to 180
    /// Hz), with a spectrum of two formants, syllables of about 0.2 s and a pause, and a hiss.
    fn speech(seconds: f64) -> Vec<f32> {
        let rate = f64::from(RATE);
        let n = (seconds * rate) as usize;
        let mut phase = 0.0f64;
        let mut seed = 12345u32;
        (0..n)
            .map(|i| {
                let t = i as f64 / rate;
                let f0 = 140.0 + 40.0 * (TAU * 0.7 * t).sin();
                phase += TAU * f0 / rate;
                let mut voice = 0.0;
                for h in 1..=30 {
                    let f = f0 * h as f64;
                    if f > 8000.0 {
                        break;
                    }
                    let formants = (-((f - 600.0) / 300.0).powi(2)).exp()
                        + 0.5 * (-((f - 1800.0) / 500.0).powi(2)).exp()
                        + 0.05;
                    voice += formants * (phase * h as f64).sin() / h as f64;
                }
                let syllable = (TAU * 2.5 * t).sin().max(0.0);
                let pause = if (t % 1.5) > 1.2 { 0.0 } else { 1.0 };
                seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
                let hiss = (f64::from(seed >> 8) / f64::from(1u32 << 24) - 0.5) * 0.02;
                (0.3 * voice * syllable * pause + hiss) as f32
            })
            .collect()
    }

    /// The frequency of a tone, from its zero crossings (rising) in its middle half.
    fn frequency(samples: &[f32]) -> f64 {
        let part = &samples[samples.len() / 4..samples.len() * 3 / 4];
        let ups: Vec<usize> =
            (1..part.len()).filter(|&i| part[i - 1] < 0.0 && part[i] >= 0.0).collect();
        let (first, last) = (ups[0], ups[ups.len() - 1]);
        (ups.len() - 1) as f64 * f64::from(RATE) / (last - first) as f64
    }

    /// The loudness in decibels: the root of the mean of the squares.
    fn level(samples: &[f32]) -> f64 {
        let sum: f64 = samples.iter().map(|&x| f64::from(x) * f64::from(x)).sum();
        10.0 * (sum / samples.len() as f64).log10()
    }

    /// The share of the energy of `samples` in each band of `bands` (Hz): the mean spectrum of
    /// frames of 512 samples with a Hann window, each 256 samples.
    fn spectrum(samples: &[f32], bands: &[(f64, f64)]) -> Vec<f64> {
        let size = 512;
        let bin = |hz: f64| hz * size as f64 / f64::from(RATE);
        let window: Vec<f64> =
            (0..size).map(|n| 0.5 - 0.5 * (TAU * n as f64 / size as f64).cos()).collect();
        let turns: Vec<(f64, f64)> =
            (0..size).map(|n| (TAU * n as f64 / size as f64).sin_cos()).collect();
        let mut energy = vec![0.0f64; bands.len()];
        for start in (0..samples.len().saturating_sub(size)).step_by(size / 2) {
            let frame: Vec<f64> =
                (0..size).map(|n| f64::from(samples[start + n]) * window[n]).collect();
            for (band, &(low, high)) in bands.iter().enumerate() {
                for k in bin(low).ceil() as usize..=bin(high).floor() as usize {
                    let (mut re, mut im) = (0.0, 0.0);
                    for (n, x) in frame.iter().enumerate() {
                        let (sin, cos) = turns[(k * n) % size];
                        re += x * cos;
                        im -= x * sin;
                    }
                    energy[band] += re * re + im * im;
                }
            }
        }
        let total: f64 = energy.iter().sum();
        energy.iter().map(|e| e / total).collect()
    }

    #[test]
    fn at_speed_1_the_output_is_the_input() {
        let input = speech(0.5);
        assert_eq!(stretch(&input, RATE, 1.0).unwrap(), input);
    }

    #[test]
    fn the_output_is_1_over_the_speed_long() {
        let input = speech(2.0);
        for speed in SPEEDS {
            let out = stretch(&input, RATE, speed).unwrap();
            assert_eq!(out.len(), (input.len() as f64 / speed).ceil() as usize, "{speed}");
        }
        assert!(stretch(&input, RATE, 0.0).is_err());
        assert!(stretch(&input, RATE, f64::NAN).is_err());
    }

    #[test]
    fn a_tone_keeps_its_pitch_at_each_speed() {
        for hz in [220.0, 440.0, 1000.0] {
            let input = tone(hz, 2.0);
            for speed in SPEEDS {
                let out = stretch(&input, RATE, speed).unwrap();
                let got = frequency(&out);
                assert!((got - hz).abs() / hz < 0.005, "{hz} Hz at {speed}×: {got} Hz");
            }
        }
    }

    #[test]
    fn a_sound_stays_at_its_place_on_the_faster_clock() {
        // A sound that starts at input second `t` starts at output second `t / speed`, within the
        // tolerance and a block: the picture, which runs `speed` times faster, shows it there.
        let rate = f64::from(RATE);
        let mut input = vec![0.0f32; 4 * RATE as usize];
        let places = [0.5, 1.3, 2.2, 3.7];
        let burst = tone(300.0, 0.1);
        for t in places {
            let at = (t * rate) as usize;
            input[at..at + burst.len()].copy_from_slice(&burst);
        }
        for speed in SPEEDS {
            let out = stretch(&input, RATE, speed).unwrap();
            // The first loud sample after 50 ms of quiet.
            let mut starts = Vec::new();
            let mut last: Option<usize> = None;
            for (i, x) in out.iter().enumerate() {
                if x.abs() > 0.05 {
                    if last.is_none_or(|l| i > l + (0.05 * rate) as usize) {
                        starts.push(i);
                    }
                    last = Some(i);
                }
            }
            assert_eq!(starts.len(), places.len(), "{speed}×: {starts:?}");
            for (t, start) in places.iter().zip(&starts) {
                let error = start.abs_diff((t / speed * rate) as usize) as f64 / rate;
                assert!(error <= TOLERANCE + HOP, "{t} s at {speed}×: {error} s off");
            }
        }
    }

    #[test]
    fn speech_keeps_its_loudness_and_its_spectrum() {
        let input = speech(6.0);
        let bands = [(80.0, 300.0), (300.0, 1000.0), (1000.0, 3000.0), (3000.0, 8000.0)];
        let level_in = level(&input);
        let spectrum_in = spectrum(&input, &bands);
        for speed in SPEEDS {
            let out = stretch(&input, RATE, speed).unwrap();
            let level_out = level(&out);
            assert!(
                (level_out - level_in).abs() < 0.5,
                "{speed}×: {level_in} dB to {level_out} dB"
            );
            let spectrum_out = spectrum(&out, &bands);
            for (band, (a, b)) in spectrum_in.iter().zip(&spectrum_out).enumerate() {
                let db = 10.0 * (b / a).log10();
                assert!(db.abs() < 1.0, "{speed}×, band {band}: {db} dB");
            }
        }
    }

    #[test]
    fn the_samples_of_a_stretch_round_as_the_clock_rounds() {
        // 0.010 s at 22,050 samples a second is 220.5 samples: a tie, to even.
        let s = Stretch::new(22_050, 1.5).unwrap();
        assert_eq!((s.hop, s.tolerance), (331, 220));
    }

    #[test]
    fn a_stretch_in_steps_and_a_rewind_give_the_bits_of_one_stretch() {
        let input = speech(2.0);
        let mut changed = input.clone();
        let at = RATE as usize;
        for x in &mut changed[at..at + 4800] {
            *x *= -0.5;
        }
        for speed in SPEEDS {
            let s = Stretch::new(RATE, speed).unwrap();
            let padded = s.padded(&input);
            let mut progress = Progress::default();
            while s.run(input.len(), &padded, &mut progress, 333) > 0 {}
            assert!(s.done(&progress, input.len()));
            let whole = stretch(&input, RATE, speed).unwrap();
            assert_eq!(s.output(&input, &progress), whole, "{speed}");
            // The same input before sample `at`: the blocks before it stay, and the rest is made
            // again.
            s.rewind(&mut progress, at);
            let kept = progress.out.len();
            assert!(kept > 0 && kept < whole.len(), "{speed}: {kept}");
            let padded = s.padded(&changed);
            s.run(changed.len(), &padded, &mut progress, usize::MAX);
            assert_eq!(s.output(&changed, &progress), stretch(&changed, RATE, speed).unwrap());
        }
    }
}
