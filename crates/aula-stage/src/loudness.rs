//! The loudness of mono audio, as ITU-R BS.1770-4 and EBU R128 measure it: the K-weighting filter,
//! blocks of 400 ms every 100 ms, an absolute gate at −70 LUFS, and a relative gate 10 LU under the
//! mean of the blocks over the first gate. The music bed measures the narration and itself with it
//! ([`crate::music`]).
//!
//! It gives the same bits on every machine: only additions, multiplications, divisions, literal
//! coefficients, and its own polynomial for the logarithm.

use crate::music::{RATE, decibels};

/// A biquad filter: `y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2]`.
#[derive(Clone, Copy, Debug)]
pub struct Biquad {
    /// `b0`, `b1`, `b2`.
    pub b: [f64; 3],
    /// `a1`, `a2` (`a0` is 1).
    pub a: [f64; 2],
}

/// A [`Biquad`] that runs, with its last two inputs and outputs.
pub(crate) struct Filter {
    biquad: Biquad,
    x: [f64; 2],
    y: [f64; 2],
}

impl Filter {
    /// The filter at rest.
    pub(crate) fn new(biquad: Biquad) -> Filter {
        Filter { biquad, x: [0.0; 2], y: [0.0; 2] }
    }

    /// The output for the next input `x`.
    pub(crate) fn next(&mut self, x: f64) -> f64 {
        let Biquad { b: [b0, b1, b2], a: [a1, a2] } = self.biquad;
        let y = b0 * x + b1 * self.x[0] + b2 * self.x[1] - a1 * self.y[0] - a2 * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

/// The first stage of the K-weighting at [`RATE`]: a high shelf. The coefficients of both stages
/// come from the analog prototype of BS.1770, as in libebur128.
const SHELF: Biquad = Biquad {
    b: [1.487_900_220_962_276_3, -2.246_205_468_141_136_8, 0.904_909_123_246_438],
    a: [-1.390_234_605_192_820_3, 0.536_838_481_260_397_9],
};
/// The second stage of the K-weighting at [`RATE`]: a high-pass.
const HIGH_PASS: Biquad =
    Biquad { b: [1.0, -2.0, 1.0], a: [-1.980_144_126_228_932_3, 0.980_242_817_859_276_4] };

/// The samples between the starts of two blocks: 100 ms.
const STEP: usize = (RATE / 10.0) as usize;
/// The steps of a block: 400 ms.
const STEPS: usize = 4;
/// The loudness of the mean square 1, in LUFS.
const OFFSET: f64 = -0.691;
/// The absolute gate, in LUFS.
const GATE: f64 = -70.0;

/// The integrated loudness of mono `samples` at [`RATE`], in LUFS. Minus infinity when no block of
/// 400 ms is over −70 LUFS.
pub fn loudness(samples: &[f32]) -> f64 {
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
