/// Little-endian `f32` bytes to native `f32` values, once at load.
///
/// The voice weight file and `tagger.bin` both store `f32` this way. The half-float converter
/// stays in `aula-tts`.
pub fn decode_f32_le(bytes: &[u8]) -> Result<Vec<f32>, &'static str> {
    if !bytes.len().is_multiple_of(4) {
        return Err("the byte length is not a multiple of 4");
    }
    let mut out = Vec::with_capacity(bytes.len() / 4);
    for chunk in bytes.chunks_exact(4) {
        out.push(f32::from_le_bytes([chunk[0], chunk[1], chunk[2], chunk[3]]));
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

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
