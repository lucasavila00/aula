//! The loudness of mono audio, as ITU-R BS.1770-4 and EBU R128 measure it: the K-weighting filter,
//! blocks of 400 ms every 100 ms, an absolute gate at −70 LUFS, and a relative gate 10 LU under the
//! mean of the blocks over the first gate. The music bed measures the narration and itself with it
//! ([`crate::music`]).
//!
//! The music also follows the sound of the voice in two bands, the mids and the highs. [`levels`] measures all
//! that the music needs of a speech.
//!
//! It gives the same bits on every machine: only additions, multiplications, divisions, literal
//! coefficients, the filters of `aula-kernels`, and its own polynomial for the logarithm.

use std::f64::consts::FRAC_1_SQRT_2;

use aula_kernels::{Biquad, Filter, Shape, decibels};

use aula_timing::SAMPLE_RATE;

/// The first stage of the K-weighting at [`SAMPLE_RATE`]: a high shelf. The coefficients of both stages
/// come from the analog prototype of BS.1770, as in libebur128.
const SHELF: Biquad = Biquad {
    b: [1.535_124_859_586_970_2, -2.691_696_189_406_380_7, 1.198_392_810_852_85],
    a: [-1.690_659_293_182_410_3, 0.732_480_774_215_850_1],
};
/// The second stage of the K-weighting at [`SAMPLE_RATE`]: a high-pass.
const HIGH_PASS: Biquad =
    Biquad { b: [1.0, -2.0, 1.0], a: [-1.990_047_454_833_979_7, 0.990_072_250_366_209_9] };

/// The samples between the starts of two blocks: 100 ms.
const STEP: usize = (SAMPLE_RATE / 10.0) as usize;
/// The steps of a block: 400 ms.
const STEPS: usize = 4;
/// The loudness of the mean square 1, in LUFS.
const OFFSET: f64 = -0.691;
/// The absolute gate, in LUFS.
const GATE: f64 = -70.0;

/// The samples of a piece of a speech, for its typical level: 20 ms.
const PIECE: usize = (SAMPLE_RATE / 50.0) as usize;
/// A piece of a speech with less than this part of its mean power is a pause: 20 dB under it.
const PAUSE: f64 = 0.01;
/// The lowest level of a band under the loudness, in decibels.
const LOWEST: f64 = -60.0;

/// What the music needs of a speech.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Levels {
    /// Its loudness, in LUFS: -70 for less.
    pub loudness: f64,
    /// The typical level of its mids over its loudness, in decibels: -60 for less.
    pub mids: f64,
    /// The typical level of its highs over its loudness, in decibels: -60 for less.
    pub highs: f64,
}

/// The filters of the two bands in which the music can come too near to a voice: the mids, from 500 to 2,000 Hz, and the
/// highs, over 4,800 Hz. A band is a sound that goes two times through its filters.
///
/// The numbers of the highs give the curve that a Butterworth filter at 4,800 Hz has at 24,000 samples a second: it is
/// steeper than one at [`SAMPLE_RATE`], and [`crate::music::BAND_UNDER_VOICE`] comes from it.
pub(crate) fn bands() -> [Vec<Biquad>; 2] {
    let filter = |shape, hz| Biquad::new(shape, hz, SAMPLE_RATE);
    let (above, below) =
        (Shape::HighPass { q: FRAC_1_SQRT_2 }, Shape::LowPass { q: FRAC_1_SQRT_2 });
    let highs = filter(Shape::HighPass { q: 0.78 }, 5_250.0);
    [vec![filter(above, 500.0), filter(below, 2_000.0)], vec![highs]]
}

/// The [`Levels`] of mono `samples` at [`SAMPLE_RATE`].
///
/// The typical level of a band is the median of its pieces of 20 ms, without the pauses. The mean is no measure of how near
/// the music is: the few loud "s" sounds of a voice are nearly all of the power of its highs.
pub fn levels(samples: &[f32]) -> Levels {
    let loudness = loudness(samples).max(GATE);
    let power = |piece: &mut dyn Iterator<Item = f64>| piece.map(|x| x * x).sum::<f64>();
    let pieces = samples.as_chunks::<PIECE>().0;
    let all: Vec<f64> =
        pieces.iter().map(|piece| power(&mut piece.iter().map(|&x| x.into()))).collect();
    let pause = PAUSE * all.iter().sum::<f64>() / all.len().max(1) as f64;
    let [mids, highs] = bands().map(|filters| {
        let mut run: Vec<_> = filters.iter().chain(&filters).copied().map(Filter::new).collect();
        let mut next = |&x: &f32| run.iter_mut().fold(f64::from(x), |x, filter| filter.next(x));
        // Each piece goes through the filters, also a pause.
        let own: Vec<f64> =
            pieces.iter().map(|piece| power(&mut piece.iter().map(&mut next))).collect();
        let mut spoken: Vec<f64> =
            own.into_iter().zip(&all).filter(|one| *one.1 > pause).map(|one| one.0).collect();
        if spoken.is_empty() {
            return LOWEST;
        }
        let middle = spoken.len() / 2;
        let typical = *spoken.select_nth_unstable_by(middle, f64::total_cmp).1 / PIECE as f64;
        (mean_decibels(typical) - loudness).max(LOWEST)
    });
    Levels { loudness, mids, highs }
}

/// The decibels of the mean power `power`: a very low level for silence.
pub(crate) fn mean_decibels(power: f64) -> f64 {
    power_decibels(power.max(1e-14))
}

/// The integrated loudness of mono `samples` at [`SAMPLE_RATE`], in LUFS. Minus infinity when no block of
/// 400 ms is over −70 LUFS.
pub(crate) fn loudness(samples: &[f32]) -> f64 {
    let (mut shelf, mut high_pass) = (Filter::new(SHELF), Filter::new(HIGH_PASS));
    let steps: Vec<f64> = samples
        .as_chunks::<STEP>()
        .0
        .iter()
        .map(|step| {
            step.iter()
                .map(|&x| {
                    let y = high_pass.next(shelf.next(f64::from(x)));
                    y * y
                })
                .sum()
        })
        .collect();
    let blocks: Vec<f64> =
        steps.windows(STEPS).map(|b| b.iter().sum::<f64>() / (STEP * STEPS) as f64).collect();
    let gate = decibels(GATE - OFFSET);
    let Some(mean) = mean_over(&blocks, gate * gate) else { return f64::NEG_INFINITY };
    // 10 LU under the mean. The blocks under the absolute gate stay out.
    let gated = mean_over(&blocks, (gate * gate).max(mean / 10.0)).unwrap_or(mean);
    OFFSET + power_decibels(gated)
}

/// The mean of the values of `blocks` over `gate`: none when no value is.
fn mean_over(blocks: &[f64], gate: f64) -> Option<f64> {
    let (sum, count) = blocks
        .iter()
        .filter(|&&z| z > gate)
        .fold((0.0, 0u32), |(sum, count), z| (sum + z, count + 1));
    (count > 0).then(|| sum / f64::from(count))
}

/// The decibels of the power `power` (a normal number above 0): 10 log10(power), from the exponent
/// of the number and a series for its fraction, so every machine gives the same bits.
fn power_decibels(power: f64) -> f64 {
    let bits = power.to_bits();
    let exponent = (bits >> 52) as i64 - 1023;
    // The fraction, 1 <= f < 2.
    let fraction = f64::from_bits((bits & ((1 << 52) - 1)) | (1023 << 52));
    // ln f = 2 (z + z³/3 + z⁵/5 + …), with z = (f − 1) / (f + 1) < 1/3: the error of 17 terms is
    // below 1e-16.
    let z = (fraction - 1.0) / (fraction + 1.0);
    let mut power_of_z = z;
    let mut sum = 0.0;
    for k in 0..17 {
        sum += power_of_z / f64::from(2 * k + 1);
        power_of_z *= z * z;
    }
    // 10 / ln 10
    (exponent as f64 * std::f64::consts::LN_2 + 2.0 * sum) * 4.342_944_819_032_518
}
