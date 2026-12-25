//! Filters of audio: a biquad, the shapes of the Audio EQ Cookbook, and the gain of a level in decibels.
//!
//! They give the same bits on every machine: additions, multiplications, divisions, the sine and the
//! cosine of `libm` (musl), and the polynomial of [`decibels`].

use core::f64::consts::{LN_2, PI, SQRT_2};

/// A biquad filter: `y[n] = b0 x[n] + b1 x[n-1] + b2 x[n-2] - a1 y[n-1] - a2 y[n-2]`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Biquad {
    /// `b0`, `b1`, `b2`.
    pub b: [f64; 3],
    /// `a1`, `a2` (`a0` is 1).
    pub a: [f64; 2],
}

/// The shape of a filter of the Audio EQ Cookbook. `q` is linear: 0.7 is a Butterworth filter. `db` is the gain
/// of the band or the shelf, in decibels.
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Shape {
    /// Cuts the sound below the frequency.
    HighPass {
        /// The resonance at the frequency.
        q: f64,
    },
    /// Changes the level below the frequency, with the slope S = 1.
    LowShelf {
        /// The gain of the shelf.
        db: f64,
    },
    /// Changes the level around the frequency.
    Peaking {
        /// The width of the band: a larger value is narrower.
        q: f64,
        /// The gain at the frequency.
        db: f64,
    },
    /// Changes the level above the frequency, with the slope S = 1.
    HighShelf {
        /// The gain of the shelf.
        db: f64,
    },
    /// Cuts the sound above the frequency.
    LowPass {
        /// The resonance at the frequency.
        q: f64,
    },
}

impl Biquad {
    /// The filter `shape` at the frequency `hz` for audio of `rate` samples a second: the formulas of the Audio
    /// EQ Cookbook, which the `BiquadFilterNode` of Web Audio has too.
    pub fn new(shape: Shape, hz: f64, rate: f64) -> Biquad {
        let w = 2.0 * PI * hz / rate;
        let (sin, cos) = (libm::sin(w), libm::cos(w));
        let pass = |q: f64, b0: f64, b1: f64| {
            let alpha = sin / (2.0 * q);
            ([b0, b1, b0], [1.0 + alpha, -2.0 * cos, 1.0 - alpha])
        };
        // The shelves: `side` is 1 for the low one and −1 for the high one.
        let shelves = |db: f64, side: f64| {
            // A = 10^(db / 40).
            let a = decibels(db / 2.0);
            // 2 √A alpha, with alpha = sin(w) / 2 × √((A + 1/A)(1/S − 1) + 2) and S = 1.
            let slope = libm::sqrt(a) * SQRT_2 * sin;
            let (more, less, c) = (a + 1.0, a - 1.0, side * cos);
            (
                [
                    a * (more - less * c + slope),
                    side * 2.0 * a * (less - more * c),
                    a * (more - less * c - slope),
                ],
                [more + less * c + slope, side * -2.0 * (less + more * c), more + less * c - slope],
            )
        };
        let (b, [a0, a1, a2]) = match shape {
            Shape::HighPass { q } => pass(q, (1.0 + cos) / 2.0, -(1.0 + cos)),
            Shape::LowPass { q } => pass(q, (1.0 - cos) / 2.0, 1.0 - cos),
            Shape::LowShelf { db } => shelves(db, 1.0),
            Shape::HighShelf { db } => shelves(db, -1.0),
            Shape::Peaking { q, db } => {
                let (alpha, a) = (sin / (2.0 * q), decibels(db / 2.0));
                (
                    [1.0 + alpha * a, -2.0 * cos, 1.0 - alpha * a],
                    [1.0 + alpha / a, -2.0 * cos, 1.0 - alpha / a],
                )
            }
        };
        Biquad { b: b.map(|b| b / a0), a: [a1 / a0, a2 / a0] }
    }
}

/// A [`Biquad`] that runs, with its last two inputs and outputs.
pub struct Filter {
    biquad: Biquad,
    x: [f64; 2],
    y: [f64; 2],
}

impl Filter {
    /// The filter at rest.
    pub fn new(biquad: Biquad) -> Filter {
        Filter { biquad, x: [0.0; 2], y: [0.0; 2] }
    }

    /// The output for the next input `x`.
    #[inline]
    pub fn next(&mut self, x: f64) -> f64 {
        let Biquad { b: [b0, b1, b2], a: [a1, a2] } = self.biquad;
        let y = b0 * x + b1 * self.x[0] + b2 * self.x[1] - a1 * self.y[0] - a2 * self.y[1];
        self.x = [x, self.x[0]];
        self.y = [y, self.y[0]];
        y
    }
}

/// The amplitude of `db` decibels: 10^(db / 20), as 2^x with a polynomial for the fraction, so
/// every machine gives the same bits.
pub fn decibels(db: f64) -> f64 {
    // log2(10) / 20
    let x = db * 0.166_096_404_744_368_1;
    let whole = x.floor();
    let fraction = x - whole;
    // 2^f = e^(f ln 2), with the Taylor series to the 12th power: the error is below 1e-15 on
    // 0 <= f < 1.
    let t = fraction * LN_2;
    let mut term = 1.0;
    let mut sum = 1.0;
    for k in 1..=12 {
        term = term * t / f64::from(k);
        sum += term;
    }
    let mut scale = 1.0;
    let mut e = whole as i64;
    while e > 0 {
        scale *= 2.0;
        e -= 1;
    }
    while e < 0 {
        scale *= 0.5;
        e += 1;
    }
    sum * scale
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decibels_match_powers_of_ten() {
        for db in [-60.0, -20.0, -15.0, -6.0, -0.5, 0.0, 3.0, 6.0, 20.0] {
            let want = 10f64.powf(db / 20.0);
            assert!((decibels(db) - want).abs() / want < 1e-12, "{db}");
        }
        assert_eq!(decibels(0.0), 1.0);
    }

    /// The gain of a filter at some frequencies, as Chromium gives it: an `OfflineAudioContext` at 24 kHz with one
    /// `BiquadFilterNode`, and the DFT of its impulse response. Web Audio takes the `q` of a pass filter in
    /// decibels: 20 log10(0.7).
    #[test]
    fn the_filters_are_those_of_web_audio() {
        const HZ: [f64; 7] = [100.0, 300.0, 1000.0, 1367.0, 3000.0, 8000.0, 11000.0];
        #[rustfmt::skip]
        let filters = [
            (Shape::Peaking { q: 1.0, db: -1.5 }, 300.0, [-0.1853, -1.5, -0.1459, -0.0744, -0.0137, -0.0008, 0.0]),
            (Shape::Peaking { q: 1.0, db: -10.0 }, 1367.0, [-0.0648, -0.5901, -6.884, -10.0, -2.4519, -0.1352, -0.007]),
            (Shape::Peaking { q: 1.0, db: 2.0 }, 3000.0, [0.002, 0.0183, 0.2236, 0.4526, 2.0, 0.1218, 0.006]),
            (Shape::HighShelf { db: 1.0 }, 8000.0, [0.0, 0.0, 0.0, 0.0001, 0.0033, 0.5, 0.9973]),
            (Shape::HighPass { q: 0.7 }, 80.0, [-1.5706, -0.0344, -0.0013, -0.0006, -0.0001, 0.0, 0.0]),
            (Shape::LowShelf { db: -3.0 }, 200.0, [-2.8207, -0.4999, -0.0048, -0.0013, 0.0, 0.0, 0.0]),
            (Shape::LowPass { q: 0.7 }, 9000.0, [0.0, 0.0, -0.0006, -0.0011, -0.009, -1.0922, -19.9736]),
        ];
        for (shape, hz, want) in filters {
            let Biquad { b, a } = Biquad::new(shape, hz, 24_000.0);
            for (at, want) in HZ.iter().zip(want) {
                // The power of c0 + c1 z⁻¹ + c2 z⁻² on the unit circle.
                let w = 2.0 * PI * at / 24_000.0;
                let power = |c: [f64; 3]| {
                    let re = c[0] + c[1] * w.cos() + c[2] * (2.0 * w).cos();
                    let im = c[1] * w.sin() + c[2] * (2.0 * w).sin();
                    re * re + im * im
                };
                let got = 10.0 * (power(b) / power([1.0, a[0], a[1]])).log10();
                assert!((got - want).abs() < 2e-4, "{shape:?} at {at} Hz: {got}, not {want}");
            }
        }
    }
}
