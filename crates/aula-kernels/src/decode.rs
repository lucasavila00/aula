/// Little-endian `f32` bytes to native `f32` values, once at load.
///
/// The weight files of the voice and of the G2P store `f32` this way.
pub fn decode_f32_le(bytes: &[u8]) -> Result<Vec<f32>, &'static str> {
    if !bytes.len().is_multiple_of(4) {
        return Err("the byte length is not a multiple of 4");
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.as_chunks::<4>().0 {
        out.push(f32::from_le_bytes(*chunk));
    }
    Ok(out)
}

/// Little-endian IEEE 754 half floats to `f32` values.
pub fn decode_f16_le(bytes: &[u8]) -> Vec<f32> {
    bytes.as_chunks::<2>().0.iter().map(|b| f16_to_f32(u16::from_le_bytes(*b))).collect()
}

/// int8 values to `f32`: one signed byte for each value, times the scale of its output channel (the last axis).
///
/// The voice files and the G2P files store int8 this way.
pub fn decode_i8(codes: &[u8], scales: &[f32]) -> Vec<f32> {
    codes.iter().enumerate().map(|(i, &c)| c as i8 as f32 * scales[i % scales.len()]).collect()
}

/// The `f32` of the IEEE 754 half float `h` (exact: each half float is an `f32`).
fn f16_to_f32(h: u16) -> f32 {
    let sign = u32::from(h >> 15) << 31;
    let exponent = u32::from((h >> 10) & 0x1f);
    let mantissa = u32::from(h & 0x3ff);
    let bits = match exponent {
        0 if mantissa == 0 => sign,
        // A subnormal: mantissa × 2^-24, exact in f32.
        0 => {
            let magnitude = mantissa as f32 * f32::from_bits(0x3380_0000);
            return if sign == 0 { magnitude } else { -magnitude };
        }
        0x1f => sign | 0x7f80_0000 | (mantissa << 13),
        _ => sign | ((exponent + 112) << 23) | (mantissa << 13),
    };
    f32::from_bits(bits)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_f16_code_decodes_to_its_value() {
        for h in 0..=u16::MAX {
            let (sign, exponent, mantissa) = (h >> 15, (h >> 10) & 0x1f, f64::from(h & 0x3ff));
            let magnitude = match exponent {
                0 => mantissa * 2f64.powi(-24),
                0x1f if mantissa == 0.0 => f64::INFINITY,
                0x1f => f64::NAN,
                e => (1.0 + mantissa / 1024.0) * 2f64.powi(i32::from(e) - 15),
            };
            let expected = if sign == 1 { -magnitude } else { magnitude };
            let got = f16_to_f32(h);
            if expected.is_nan() {
                assert!(got.is_nan(), "{h:#06x}");
            } else {
                assert_eq!(got.to_bits(), (expected as f32).to_bits(), "{h:#06x}");
            }
        }
    }

    #[test]
    fn reads_one_little_endian_float() {
        let bytes = 1.5f32.to_le_bytes();
        let values = decode_f32_le(&bytes).unwrap();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].to_bits(), 1.5f32.to_bits());
    }

    #[test]
    fn rejects_a_trailing_byte() {
        assert_eq!(decode_f32_le(&[0, 0, 0]), Err("the byte length is not a multiple of 4"));
    }
}
