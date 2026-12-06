//! Exp and the softmax's exp as ONNX Runtime's MLAS computes them (onnxruntime 1.31.1), step by
//! step in float32. packages/engine/test/parity/reference.ts has the same steps. Erf and GELU live
//! in `aula-kernels`.
//!
//! Each function computes all of its branches and then selects, so the compiler can run four or
//! eight values at once.

use crate::simd::V4;

const LOG2E: f32 = core::f64::consts::LOG2_E as f32;
const SHIFT: f32 = 12_582_912.0;
const LN2_HI: f32 = -6.931_457_52e-1_f64 as f32;
const LN2_LO: f32 = -1.428_606_77e-6_f64 as f32;

/// The float of 1.`fraction` (24 bits, the last one 0) times 2^`exponent`.
const fn hex(fraction: u32, exponent: i32) -> f32 {
    f32::from_bits((((exponent + 127) as u32) << 23) | (fraction >> 1))
}

const P: [f32; 5] = [
    hex(0x694000, -10),
    hex(0x125edc, -7),
    hex(0x555b5a, -5),
    hex(0x555450, -3),
    hex(0xfffff6, -2),
];

#[inline(always)]
fn max(a: f32, b: f32) -> f32 {
    if a > b { a } else { b }
}

#[inline(always)]
fn min(a: f32, b: f32) -> f32 {
    if a < b { a } else { b }
}

/// MlasComputeExp: the Exp op.
#[inline(always)]
pub fn exp(x: f32) -> f32 {
    let v = min(88.776_262_664_795_f64 as f32, max(-103.972_084_045_4_f64 as f32, x));
    let biased = v * LOG2E + SHIFT;
    let m = biased - SHIFT;
    let r = m * LN2_HI + v;
    let r = m * LN2_LO + r;
    let e = (biased.to_bits() as i32).wrapping_shl(23);
    let normal = e.clamp(0xc100_0000_u32 as i32, 0x3f80_0000);
    let overflow = f32::from_bits(e.wrapping_sub(normal).wrapping_add(0x3f80_0000) as u32);
    let normal = f32::from_bits(normal.wrapping_add(0x3f80_0000) as u32);
    let mut p = P[0];
    p = p * r + P[1];
    p = p * r + P[2];
    p = p * r + P[3];
    p = p * r + P[4];
    p = p * r + 1.0;
    p = p * (r * overflow) + overflow;
    p * normal
}

/// The exp of MLAS's softmax (inputs are at most 0).
#[inline(always)]
pub fn softmax_exp(x: f32) -> f32 {
    let v = max(-88.376_262_664_794_9_f64 as f32, x);
    let biased = v * LOG2E + SHIFT;
    let m = biased - SHIFT;
    let r = m * LN2_HI + v;
    let r = m * LN2_LO + r;
    let mut p = P[0];
    p = p * r + P[1];
    p = p * r + P[2];
    p = p * r + P[3];
    p = p * r + P[4];
    p = p * r + 1.0;
    p = p * r + 1.0;
    p * f32::from_bits((biased.to_bits() as i32).wrapping_shl(23).wrapping_add(0x3f80_0000) as u32)
}

/// `softmax_exp` of four values.
#[inline(always)]
pub fn softmax_exp4(x: V4) -> V4 {
    let c = V4::splat;
    let v = x.max(c(-88.376_262_664_794_9_f64 as f32));
    let biased = v.mul(c(LOG2E)).add(c(SHIFT));
    let m = biased.sub(c(SHIFT));
    let r = m.mul(c(LN2_HI)).add(v);
    let r = m.mul(c(LN2_LO)).add(r);
    let mut p = c(P[0]);
    for k in [P[1], P[2], P[3], P[4], 1.0, 1.0] {
        p = p.mul(r).add(c(k));
    }
    p.mul(biased.biased_pow2())
}

/// GELU lives in `aula-kernels`. Do not copy it back into this file.
pub use aula_kernels::gelu;

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn softmax_exp_of_four_is_softmax_exp() {
        for i in 0..200_000u32 {
            let x = -f32::from_bits(i.wrapping_mul(21_474)).abs();
            let x = if x.is_nan() { -1.0 } else { x };
            assert_eq!(
                softmax_exp4(V4::splat(x)).array()[0].to_bits(),
                softmax_exp(x).to_bits(),
                "{x}"
            );
        }
    }

    #[test]
    fn constants() {
        assert_eq!(P[4].to_bits(), 0x3EFF_FFFB);
        assert_eq!(exp(0.0), 1.0);
        assert_eq!(softmax_exp(0.0), 1.0);
        assert!((exp(1.0) - core::f32::consts::E).abs() < 1e-6);
    }
}
