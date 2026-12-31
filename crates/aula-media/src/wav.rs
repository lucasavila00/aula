//! The WAV files that aula reads and writes itself: the chunks of a RIFF file, the stems of the
//! music library and the speech of a request (mono 16-bit PCM), and the audio track of `aula export` (mono 32-bit float).

use std::ops::Range;

use crate::bytes::{Bytes, has_at, le16, le32};

/// A WAV file: what its `fmt ` chunk says, and where the bytes of its samples are.
pub(crate) struct Wav {
    /// The format of a sample: 1 is PCM, and 3 is float.
    pub(crate) code: u16,
    channels: u16,
    rate: u32,
    /// The bytes of a second of sound.
    pub(crate) byte_rate: u32,
    bits: u16,
    pub(crate) data: Range<usize>,
}

/// The WAV file `b`. The error is what `b` is: "a WAV file with no data".
pub(crate) fn wav(b: &(impl Bytes + ?Sized)) -> Result<Wav, String> {
    if !has_at(b, 0, b"RIFF") || !has_at(b, 8, b"WAVE") {
        return Err("not a WAV file".into());
    }
    let cut = |_| "a WAV file that is cut short in its header".to_string();
    let mut format = None;
    let mut at = 12usize;
    while let Ok(size) = le32(b, at.saturating_add(4)) {
        let (size, body) = (size as usize, at + 8);
        if has_at(b, at, b"fmt ") {
            let mut code = le16(b, body).map_err(cut)?;
            // WAVE_FORMAT_EXTENSIBLE: the format is the first two bytes of its sub-format.
            if code == 0xfffe && size >= 26 {
                code = le16(b, body + 24).map_err(cut)?;
            }
            format = Some(Wav {
                code,
                channels: le16(b, body + 2).map_err(cut)?,
                rate: le32(b, body + 4).map_err(cut)?,
                byte_rate: le32(b, body + 8).map_err(cut)?,
                bits: le16(b, body + 14).map_err(cut)?,
                data: 0..0,
            });
        } else if has_at(b, at, b"data") {
            let format = format.ok_or("a WAV file with no format before its data")?;
            // A size that is 0 or past the end of the file (a stream) is the rest of the file.
            let end = if size == 0 { b.len() } else { body.saturating_add(size).min(b.len()) };
            return Ok(Wav { data: body..end, ..format });
        }
        // A chunk of an odd size has a byte after it.
        at = at.saturating_add(8 + size % 2).saturating_add(size);
    }
    Err("a WAV file with no data".into())
}

/// The sound of a 16-bit PCM WAV file.
#[derive(Clone, Debug, PartialEq)]
pub struct Pcm {
    /// The samples of a channel in a second.
    pub rate: u32,
    /// The number of channels.
    pub channels: u16,
    /// The samples, as the file has them: one of each channel, then the next one of each.
    pub samples: Vec<i16>,
}

/// The sound of the WAV file `wav` of 16-bit PCM. The error is what the file is: "not a WAV file".
///
/// # Errors
///
/// It is not a WAV file, it is cut short in its header, or its samples are not 16-bit PCM.
pub fn pcm_samples(wav: &[u8]) -> Result<Pcm, String> {
    let Wav { code: 1, bits: 16, channels, rate, data, .. } = self::wav(wav)? else {
        return Err("not 16-bit PCM".into());
    };
    let samples = wav[data].as_chunks::<2>().0.iter().map(|s| i16::from_le_bytes(*s)).collect();
    Ok(Pcm { rate, channels, samples })
}

/// The samples of the speech `b` that a voice service gave, and their rate: a WAV file of 16-bit
/// PCM or 32-bit float, with any number of channels (their mean). Any other file is an error.
pub fn speech_samples(b: &[u8]) -> Result<(u32, Vec<f32>), String> {
    let Wav { code, channels, rate, bits, data, .. } =
        wav(b).map_err(|why| format!("the speech is {why}"))?;
    let data = &b[data];
    let mono: Vec<f32> = match (code, bits) {
        (1, 16) => {
            let samples = data.as_chunks::<2>().0.iter();
            samples.map(|s| f32::from(i16::from_le_bytes(*s)) / 32_768.0).collect()
        }
        (3, 32) => data.as_chunks::<4>().0.iter().map(|s| f32::from_le_bytes(*s)).collect(),
        _ => return Err("the speech is not 16-bit PCM or 32-bit float".into()),
    };
    if channels == 0 || rate == 0 {
        return Err("the speech has no channel or no rate".into());
    }
    let frames = mono.chunks_exact(channels.into());
    Ok((rate, frames.map(|frame| frame.iter().sum::<f32>() / f32::from(channels)).collect()))
}

/// A mono 32-bit float WAV file (format 3, IEEE float) of `samples` at `rate`. The samples are
/// written as they are: no clipping, no rounding.
pub fn float_wav(samples: &[f32], rate: u32) -> Vec<u8> {
    let data = samples.len() as u32 * 4;
    let mut b = Vec::with_capacity(58 + data as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(50 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&18u32.to_le_bytes());
    b.extend_from_slice(&3u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate.wrapping_mul(4)).to_le_bytes());
    b.extend_from_slice(&4u16.to_le_bytes());
    b.extend_from_slice(&32u16.to_le_bytes());
    b.extend_from_slice(&0u16.to_le_bytes());
    b.extend_from_slice(b"fact");
    b.extend_from_slice(&4u32.to_le_bytes());
    b.extend_from_slice(&(samples.len() as u32).to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        b.extend_from_slice(&s.to_le_bytes());
    }
    b
}

/// A mono WAV file of the 16-bit PCM `samples` at `rate`.
pub fn pcm_wav(samples: &[i16], rate: u32) -> Vec<u8> {
    let data = samples.len() as u32 * 2;
    let mut b = Vec::with_capacity(44 + data as usize);
    b.extend_from_slice(b"RIFF");
    b.extend_from_slice(&(36 + data).to_le_bytes());
    b.extend_from_slice(b"WAVEfmt ");
    b.extend_from_slice(&16u32.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&1u16.to_le_bytes());
    b.extend_from_slice(&rate.to_le_bytes());
    b.extend_from_slice(&(rate * 2).to_le_bytes());
    b.extend_from_slice(&2u16.to_le_bytes());
    b.extend_from_slice(&16u16.to_le_bytes());
    b.extend_from_slice(b"data");
    b.extend_from_slice(&data.to_le_bytes());
    for s in samples {
        b.extend_from_slice(&s.to_le_bytes());
    }
    b
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The file `wav`, with 2 as its number of channels.
    fn two_channels(mut wav: Vec<u8>) -> Vec<u8> {
        wav[22] = 2;
        wav
    }

    #[test]
    fn a_speech_is_its_mono_samples_and_its_rate() {
        let (rate, samples) =
            speech_samples(&two_channels(pcm_wav(&[16_384, -16_384, 0, 8_192], 22_050))).unwrap();
        assert_eq!(rate, 22_050);
        assert_eq!(samples, vec![0.0, 0.125]);
        let (rate, samples) = speech_samples(&float_wav(&[0.5, -0.25], 24_000)).unwrap();
        assert_eq!((rate, samples), (24_000, vec![0.5, -0.25]));
        assert_eq!(speech_samples(&[0; 10]).unwrap_err(), "the speech is not a WAV file");
    }

    #[test]
    fn a_pcm_file_is_its_samples_its_rate_and_its_channels() {
        let samples = vec![16_384, -16_384, 0, 8_192];
        let mono = pcm_wav(&samples, 24_000);
        let read = |channels| Ok(Pcm { rate: 24_000, channels, samples: samples.clone() });
        assert_eq!(pcm_samples(&mono), read(1));
        assert_eq!(pcm_samples(&two_channels(mono.clone())), read(2));
        let why = |wav: &[u8]| pcm_samples(wav).unwrap_err();
        assert_eq!(why(&float_wav(&[0.5], 24_000)), "not 16-bit PCM");
        assert_eq!(why(&[0; 10]), "not a WAV file");
        let mut no_data = mono;
        no_data[36..40].copy_from_slice(b"junk");
        assert_eq!(why(&no_data), "a WAV file with no data");
    }

    #[test]
    fn a_float_wav_has_its_header_then_the_samples_as_they_are() {
        let b = float_wav(&[0.5, -2.0], 24_000);
        assert_eq!(b.len(), 66);
        assert_eq!(&b[0..4], b"RIFF");
        assert_eq!(u32::from_le_bytes(b[4..8].try_into().unwrap()), 58);
        assert_eq!(&b[8..16], b"WAVEfmt ");
        assert_eq!(u16::from_le_bytes([b[20], b[21]]), 3);
        assert_eq!(u32::from_le_bytes(b[24..28].try_into().unwrap()), 24_000);
        assert_eq!(u32::from_le_bytes(b[28..32].try_into().unwrap()), 96_000);
        assert_eq!(&b[38..42], b"fact");
        assert_eq!(u32::from_le_bytes(b[46..50].try_into().unwrap()), 2);
        assert_eq!(&b[50..54], b"data");
        assert_eq!(u32::from_le_bytes(b[54..58].try_into().unwrap()), 8);
        assert_eq!(f32::from_le_bytes(b[58..62].try_into().unwrap()), 0.5);
        assert_eq!(f32::from_le_bytes(b[62..66].try_into().unwrap()), -2.0);
    }
}
