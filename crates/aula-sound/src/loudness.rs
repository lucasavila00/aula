//! The loudness of mono audio, as ITU-R BS.1770-4 and EBU R128 measure it: the K-weighting filter,
//! blocks of 400 ms every 100 ms, an absolute gate at −70 LUFS, and a relative gate 10 LU under the
//! mean of the blocks over the first gate. The music bed measures the narration and itself with it
//! ([`crate::music`]).
//!
//! The music also follows the sound of the voice in two bands, the mids and the highs. [`levels`] measures all
//! that the music needs of a speech.
//!
//! The levels of a paragraph are no mean of those of its sentences: the gates and the median look at all of its sound. So a
//! sentence has its [`Powers`], and [`joined_levels`] puts those of a paragraph one after the other.
//!
//! It gives the same bits on every machine: only additions, multiplications, divisions, literal
//! coefficients, the filters of `aula-kernels`, and its own polynomial for the logarithm.

use std::f64::consts::FRAC_1_SQRT_2;

use aula_kernels::{Biquad, Filter, Shape, decibels};
use aula_timing::SAMPLE_RATE;
use serde::{Deserialize, Serialize};

/// The first stage of the K-weighting at [`SAMPLE_RATE`]: a high shelf. The coefficients of both stages
/// come from the analog prototype of BS.1770, as in libebur128.
const SHELF: Biquad = Biquad {
    b: [1.535_124_859_586_970_2, -2.691_696_189_406_380_7, 1.198_392_810_852_85],
    a: [-1.690_659_293_182_410_3, 0.732_480_774_215_850_1],
};
/// The second stage of the K-weighting at [`SAMPLE_RATE`]: a high-pass.
const HIGH_PASS: Biquad =
    Biquad { b: [1.0, -2.0, 1.0], a: [-1.990_047_454_833_979_7, 0.990_072_250_366_209_9] };
/// The K-weighting.
const WEIGHTING: [Biquad; 2] = [SHELF, HIGH_PASS];

/// The samples of a part of [`Powers`]: 10 ms. A speech of aula has whole parts, because its sound is found in frames of 10 ms
/// (`aula_script::pace`).
const PART: usize = (SAMPLE_RATE / 100.0) as usize;
/// The parts between the starts of two blocks: 100 ms.
const STEP: usize = 10;
/// The steps of a block: 400 ms.
const STEPS: usize = 4;
/// The loudness of the mean square 1, in LUFS.
const OFFSET: f64 = -0.691;
/// The absolute gate, in LUFS.
const GATE: f64 = -70.0;

/// The parts of a piece of a speech, for its typical level: 20 ms.
const PIECE: usize = 2;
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

/// The power of a speech in each part of 10 ms: the sum of the squares of its samples. The levels of the speech come from it,
/// alone or next to other speeches. A rest of less than 10 ms at the end has no part.
#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
pub struct Powers {
    /// That of the sound.
    all: Vec<f32>,
    /// That of the K-weighted sound.
    weighted: Vec<f32>,
    /// That of the mids.
    mids: Vec<f32>,
    /// That of the highs.
    highs: Vec<f32>,
}

impl Powers {
    /// Those of mono `samples` at [`SAMPLE_RATE`].
    #[must_use]
    pub fn of(samples: &[f32]) -> Self {
        // A band goes two times through its filters.
        let [mids, highs] = bands().map(|filters| powers(samples, &filters.repeat(2)));
        let (all, weighted) = (powers(samples, &[]), powers(samples, &WEIGHTING));
        Self { all, weighted, mids, highs }
    }

    fn levels(&self) -> Levels {
        let loudness = integrated(&self.weighted).max(GATE);
        let pieces = |parts: &[f32]| -> Vec<f64> {
            parts.as_chunks::<PIECE>().0.iter().map(|piece| sum(piece)).collect()
        };
        let all = pieces(&self.all);
        let pause = PAUSE * all.iter().sum::<f64>() / all.len().max(1) as f64;
        let [mids, highs] = [&self.mids, &self.highs].map(|band| {
            let spoken = pieces(band).into_iter().zip(&all).filter(|one| *one.1 > pause);
            let mut spoken: Vec<f64> = spoken.map(|one| one.0).collect();
            if spoken.is_empty() {
                return LOWEST;
            }
            let middle = spoken.len() / 2;
            let typical = *spoken.select_nth_unstable_by(middle, f64::total_cmp).1;
            (mean_decibels(typical / (PIECE * PART) as f64) - loudness).max(LOWEST)
        });
        Levels { loudness, mids, highs }
    }
}

/// The [`Levels`] of mono `samples` at [`SAMPLE_RATE`].
///
/// The typical level of a band is the median of its pieces of 20 ms, without the pauses. The mean is no measure of how near
/// the music is: the few loud "s" sounds of a voice are nearly all of the power of its highs.
pub fn levels(samples: &[f32]) -> Levels {
    Powers::of(samples).levels()
}

/// The [`Levels`] of a sound with some speeches and silence between them: the sample where each one starts, in their order,
/// and its [`Powers`]. They are those that [`levels`] gives for the samples of this sound, when each start is at a whole number
/// of parts of 10 ms. Another start is rounded to it.
pub fn joined_levels<'a>(speeches: impl IntoIterator<Item = (u32, &'a Powers)>) -> Levels {
    let mut joined = Powers::default();
    for (start, Powers { all, weighted, mids, highs }) in speeches {
        let start = (start as usize + PART / 2) / PART;
        for (to, from) in [
            (&mut joined.all, all),
            (&mut joined.weighted, weighted),
            (&mut joined.mids, mids),
            (&mut joined.highs, highs),
        ] {
            to.resize(start, 0.0);
            to.extend(from);
        }
    }
    joined.levels()
}

/// The power of each part of `samples` after `filters`.
fn powers(samples: &[f32], filters: &[Biquad]) -> Vec<f32> {
    let mut filters: Vec<_> = filters.iter().copied().map(Filter::new).collect();
    let mut next = |&x: &f32| filters.iter_mut().fold(f64::from(x), |x, filter| filter.next(x));
    let mut power = |part: &[f32; PART]| part.iter().map(|x| next(x).powi(2)).sum::<f64>() as f32;
    samples.as_chunks::<PART>().0.iter().map(&mut power).collect()
}

/// The sum of `parts`.
fn sum(parts: &[f32]) -> f64 {
    parts.iter().map(|&part| f64::from(part)).sum()
}

/// The decibels of the mean power `power`: a very low level for silence.
pub(crate) fn mean_decibels(power: f64) -> f64 {
    power_decibels(power.max(1e-14))
}

/// The integrated loudness of mono `samples` at [`SAMPLE_RATE`], in LUFS. Minus infinity when no block of
/// 400 ms is over −70 LUFS.
pub(crate) fn loudness(samples: &[f32]) -> f64 {
    integrated(&powers(samples, &WEIGHTING))
}

/// The same of the K-weighted sound with the power `parts`.
fn integrated(parts: &[f32]) -> f64 {
    let steps: Vec<f64> = parts.as_chunks::<STEP>().0.iter().map(|step| sum(step)).collect();
    let samples = (STEPS * STEP * PART) as f64;
    let blocks: Vec<f64> =
        steps.windows(STEPS).map(|block| block.iter().sum::<f64>() / samples).collect();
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
