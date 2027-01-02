//! `cosf8` and `logf8` are `cosf` and `logf` of `libm` (musl) for eight values at once, with the same bits.
//! They have no branch, so the compiler makes SIMD of them.

/// `f` of each of eight values. The compiler does not put the code of `array::map` in its caller, and then it does not do
/// the values at once.
#[inline(always)]
pub fn eight(mut x: [f32; 8], f: impl Fn(f32) -> f32) -> [f32; 8] {
    for value in &mut x {
        *value = f(*value);
    }
    x
}

/// The most that `cosf8` takes: more than k × theta + phase of the last harmonic of the source.
pub const COSF8_TOP: f32 = 700.0;

/// `libm::cosf` of eight values from 0 to [`COSF8_TOP`].
///
/// It has the steps of `rem_pio2f`, `k_cosf` and `k_sinf` of musl for every value. musl has other
/// steps below 9 pi / 4, and they give the same float32 for each input (the test).
#[inline(always)]
pub fn cosf8(x: [f32; 8]) -> [f32; 8] {
    const TO_INT: f64 = 1.5 / f64::EPSILON;
    const PIO2_1: f64 = 1.570_796_310_901_641_8;
    const PIO2_1T: f64 = 1.589_325_477_352_819_6e-8;
    eight(x, |x| {
        let x = x as f64;
        // The quarter turns: the low bits of `whole` are the integer.
        let whole = x * core::f64::consts::FRAC_2_PI + TO_INT;
        let quarters = whole - TO_INT;
        let y = x - quarters * PIO2_1 - quarters * PIO2_1T;
        let z = y * y;
        let w = z * z;
        let r = -0.001_388_676_377_460_993 + z * 0.000_024_390_448_796_277_41;
        let cos = ((1.0 + z * -0.499_999_997_251_031) + w * 0.041_666_623_323_739_06) + (w * z) * r;
        let r = -0.000_198_393_348_360_966_32 + z * 0.000_002_718_311_493_989_822;
        let s = z * y;
        let sin = (y + s * (-0.166_666_666_416_265_24 + z * 0.008_333_329_385_889_463)) + s * w * r;
        // Turns 0, 1, 2 and 3 are cos, -sin, -cos and sin.
        let turn = whole.to_bits();
        let odd = (turn & 1).wrapping_neg();
        let sign = (turn.wrapping_add(1) & 2) << 62;
        f64::from_bits(((sin.to_bits() & odd) | (cos.to_bits() & !odd)) ^ sign) as f32
    })
}

/// `libm::logf` of eight positive values that are not subnormal.
#[inline(always)]
pub fn logf8(x: [f32; 8]) -> [f32; 8] {
    eight(x, |x| {
        // x = 2^k × m, with m from sqrt(2) / 2 to sqrt(2).
        let bits = x.to_bits().wrapping_add(0x3F80_0000 - 0x3F35_04F3);
        let k = ((bits >> 23) as i32).wrapping_sub(0x7F) as f32;
        let f = f32::from_bits((bits & 0x007F_FFFF).wrapping_add(0x3F35_04F3)) - 1.0;
        let s = f / (2.0 + f);
        let z = s * s;
        let w = z * z;
        let t1 = w * (0.400_009_72 + w * 0.242_790_79);
        let t2 = z * (0.666_666_6 + w * 0.284_987_87);
        let half = 0.5 * f * f;
        s * (half + (t2 + t1)) + k * 9.058_001e-6 - half + f + k * 6.931_381e-1
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Each STEP-th float32 from `first` to `last` gives the bits of `libm`. With STEP = 1 the test
    /// passes too, and takes some seconds in a release build.
    fn same_bits(first: f32, last: f32, ours: fn([f32; 8]) -> [f32; 8], libm: fn(f32) -> f32) {
        const STEP: usize = 61;
        for start in (first.to_bits()..=last.to_bits()).step_by(8 * STEP) {
            let x = core::array::from_fn(|i| {
                f32::from_bits((start + (i * STEP) as u32).min(last.to_bits()))
            });
            assert_eq!(ours(x).map(f32::to_bits), x.map(|x| libm(x).to_bits()), "{x:?}");
        }
    }

    #[test]
    fn cos_and_log_of_eight_are_those_of_libm() {
        assert_eq!(cosf8([0.0; 8]), [1.0; 8]);
        same_bits(1e-5, COSF8_TOP, cosf8, libm::cosf);
        same_bits(1e-3, 1e3, logf8, libm::logf);
    }
}
