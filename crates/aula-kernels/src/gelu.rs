//! GELU as the voice graphs have it (Div, Erf, Add, Mul, Mul). The erf steps are MLAS
//! (`MlasComputeErf`), as in GELU. Exp and the softmax are in `exp.rs`.

use crate::simd::V4;
use crate::{each_rows, wide};

const LOG2E: f32 = core::f64::consts::LOG2_E as f32;
const SHIFT: f32 = 12_582_912.0;
const LN2_HI: f32 = -6.931_457_52e-1_f64 as f32;
const LN2_LO: f32 = -1.428_606_77e-6_f64 as f32;

#[inline(always)]
fn max(a: f32, b: f32) -> f32 {
    if a > b { a } else { b }
}

#[inline(always)]
fn min(a: f32, b: f32) -> f32 {
    if a < b { a } else { b }
}

/// 2^q for a whole q from -128 to 127, exactly: 2^(q + 2) / 4 (2^-127 and 2^-128 are subnormal, and
/// exact).
#[inline(always)]
fn exp2_whole(q: f32) -> f32 {
    f32::from_bits((((q as i32) + 129) as u32) << 23) * 0.25
}

/// MlasComputeErf.
#[inline(always)]
fn erf(x: f32) -> f32 {
    let a = min(3.925, x.abs());
    // |x| <= 0.921875.
    let s = a * a;
    let mut small = -5.991_049_69e-4_f64 as f32;
    for c in
        [4.993_395_88e-3_f64, -2.676_673_42e-2, 1.128_180_25e-1, -3.761_248_59e-1, 1.283_791_51e-1]
    {
        small = small * s + c as f32;
    }
    small = small * a + a;
    // Larger: 1 - exp(-b).
    let mut b = 1.729_489_30e-5_f64 as f32;
    for c in [
        -3.832_086_80e-4_f64,
        3.883_934_35e-3,
        -2.425_456_05e-2,
        1.067_778_47e-1,
        6.348_466_87e-1,
        1.287_175_12e-1,
    ] {
        b = b * a + c as f32;
    }
    b = b * a + a;
    let z = max(-b, -88.376_262_664_794_9_f64 as f32);
    let q = z * LOG2E + SHIFT;
    let q = q - SHIFT;
    let g = q * LN2_HI + z;
    let g = q * LN2_LO + g;
    let mut y = 1.383_198_08e-3_f64 as f32;
    for c in [8.375_500_33e-3_f64, 4.166_895_15e-2, 1.666_644_66e-1, 4.999_998_51e-1, 1.0, 1.0] {
        y = y * g + c as f32;
    }
    let large = 1.0 - y * exp2_whole(q);
    let r = if a <= 0.921_875 { small } else { large };
    if x.is_sign_negative() { -r } else { r }
}

/// erf of four values: the same steps as `erf`.
#[inline(always)]
fn erf4(x: V4) -> V4 {
    let c = V4::splat;
    let a = c(3.925).min(x.abs());
    let s = a.mul(a);
    let mut small = c(-5.991_049_69e-4_f64 as f32);
    for k in
        [4.993_395_88e-3_f64, -2.676_673_42e-2, 1.128_180_25e-1, -3.761_248_59e-1, 1.283_791_51e-1]
    {
        small = small.mul(s).add(c(k as f32));
    }
    small = small.mul(a).add(a);
    let mut b = c(1.729_489_30e-5_f64 as f32);
    for k in [
        -3.832_086_80e-4_f64,
        3.883_934_35e-3,
        -2.425_456_05e-2,
        1.067_778_47e-1,
        6.348_466_87e-1,
        1.287_175_12e-1,
    ] {
        b = b.mul(a).add(c(k as f32));
    }
    b = b.mul(a).add(a);
    let z = b.neg().max(c(-88.376_262_664_794_9_f64 as f32));
    let q = z.mul(c(LOG2E)).add(c(SHIFT)).sub(c(SHIFT));
    let g = q.mul(c(LN2_HI)).add(z);
    let g = q.mul(c(LN2_LO)).add(g);
    let mut y = c(1.383_198_08e-3_f64 as f32);
    for k in [8.375_500_33e-3_f64, 4.166_895_15e-2, 1.666_644_66e-1, 4.999_998_51e-1, 1.0, 1.0] {
        y = y.mul(g).add(c(k as f32));
    }
    let large = c(1.0).sub(y.mul(q.exp2_whole()));
    a.at_most(c(0.921_875), small, large).flip_sign(x)
}

/// GELU as the graphs have it (Div, Erf, Add, Mul, Mul), in place.
pub fn gelu(x: &mut [f32]) {
    // A value takes about 30 steps.
    each_rows(x, 1, 4, 30, &mut (), || (), |(), _, x| gelu_part(x));
}

fn gelu_part(x: &mut [f32]) {
    wide!(gelu_each(x: &mut [f32]));
    let (chunks, rest) = x.as_chunks_mut::<4>();
    for chunk in chunks {
        let v = V4::load(chunk);
        let y = v.mul(erf4(v.div(V4::splat(ROOT2))).add(V4::splat(1.0))).mul(V4::splat(0.5));
        chunk.copy_from_slice(&y.array());
    }
    gelu_each(rest);
}

const ROOT2: f32 = 1.414_213_538_169_860_8_f64 as f32;

/// [`gelu`] of each value alone. The wide form has only this loop: the compiler does eight values at a time.
#[inline(always)]
fn gelu_each(x: &mut [f32]) {
    for v in x {
        *v = (*v * (erf(*v / ROOT2) + 1.0)) * 0.5;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn erf_of_four_is_erf() {
        let mut x = 1.0f32;
        for i in 0..100_000 {
            x = f32::from_bits(0x3000_0000 + i * 9973);
            for v in [x, -x] {
                assert_eq!(erf4(V4::splat(v)).array()[0].to_bits(), erf(v).to_bits(), "{v}");
            }
        }
        assert_eq!(erf4(V4::splat(-0.0)).array()[0].to_bits(), erf(-0.0).to_bits());
        let _ = x;
    }

    #[test]
    fn erf_constants() {
        assert_eq!(erf(0.0), 0.0);
        assert!((erf(1.0) - 0.842_700_8).abs() < 1e-6);
        assert!((erf(-2.0) + 0.995_322_3).abs() < 1e-6);
        assert_eq!(exp2_whole(-128.0), f32::from_bits(0x0020_0000));
    }
}
