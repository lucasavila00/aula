//! The file of a final sound: Opus packets, one after the other, with no header and no container.
//!
//! The sound has one channel and [`SAMPLE_RATE`] samples a second. Each packet has 20 ms ([`PACKET`]), and the bitrate is constant, so
//! each packet has [`BYTES`] bytes: packet `n` starts at byte `n × BYTES`. No index is necessary.
//!
//! An Opus encoder delays the sound: the first [`LEAD`] decoded samples are not of the sound (the pre-skip). So packet `n` has
//! the samples from `n × PACKET − LEAD` of the sound. The last packet ends with silence. The length of the sound is not in the
//! file.
//!
//! A decoder continues from the packets before the one that it decodes. After [`WARM`] packets, a new decoder gives the
//! samples of a decoder that started at the first packet: in our sounds, the difference is at most 0.001.
//!
//! The decoder adds 1e-30 to each sample of its last filter, so it gives silence as samples of about 2e-34. [`Decoder`]
//! makes them 0: the next step ([`crate::resample`]) multiplies each sample by small numbers, the products are denormal
//! numbers, and these are many times slower on some processors.
//!
//! The encoder and the decoder are the crate `kodecs-opus`. It uses no vector instructions of the CPU, because those of two
//! kinds of CPU round in different ways. So the same samples give the same bytes on each computer.

use aula_diagnostic::count;
use kodecs_opus::{Application, Encoder, Error, Mapping};

use aula_timing::SAMPLE_RATE;

/// The bits of a second of a final sound.
const BITRATE: u32 = 96_000;
/// The bytes of a second of a final sound.
pub const SECOND: u32 = BITRATE / 8;
/// The packets in a second.
const PACKETS: u32 = 50;
/// The samples of a packet.
pub const PACKET: usize = SAMPLE_RATE as usize / PACKETS as usize;
/// The bytes of a packet.
pub const BYTES: usize = (SECOND / PACKETS) as usize;
/// The decoded samples before the first sample of the sound.
pub const LEAD: usize = 312;
/// The packets that a new decoder reads before the first one whose samples it gives.
pub const WARM: usize = 10;
/// A decoded sample nearer to 0 is 0. It is 400 dB below the loudest sample.
const SILENCE: f32 = 1e-20;

/// The packets of a sound of `samples` samples.
pub fn packets(samples: usize) -> usize {
    (LEAD + samples).div_ceil(PACKET)
}

/// The bytes of the file of `samples`.
pub fn encode(samples: &[f32]) -> Result<Vec<u8>, String> {
    let fail = |error| format!("the sound cannot be encoded: {error}");
    let mut encoder = Encoder::new(SAMPLE_RATE as u32, 1, Application::Audio).map_err(fail)?;
    encoder.set_bitrate(BITRATE).map_err(fail)?;
    let count = packets(samples.len());
    let mut input: Vec<f32> = samples.iter().map(|sample| sample.clamp(-1.0, 1.0)).collect();
    input.resize(count * PACKET, 0.0);
    let mut file = vec![0; count * BYTES];
    for (samples, packet) in input.chunks(PACKET).zip(file.chunks_mut(BYTES)) {
        let size = encoder.encode_float(samples, packet).map_err(fail)?;
        fill(packet, size);
    }
    Ok(file)
}

/// Makes the packet in the first `size` bytes of `packet` as long as `packet`: the encoder gives a short packet for silence. The
/// packet gets the form with a number of frames and with padding (RFC 6716, section 3.2.5).
fn fill(packet: &mut [u8], size: usize) {
    const ONE_FRAME: u8 = 1;
    const PADDED: u8 = 0x40;
    let start = match packet.len() - size {
        0 => return,
        1 => {
            packet.copy_within(1..size, 2);
            packet[1] = ONE_FRAME;
            2
        }
        free => {
            packet.copy_within(1..size, 3);
            packet[1] = ONE_FRAME | PADDED;
            packet[2] = (free - 2) as u8;
            3
        }
    };
    packet[0] |= 3;
    packet[start + size - 1..].fill(0);
}

/// The sound of `samples` samples that is in `file`.
///
/// # Errors
///
/// `file` is not a final sound, or it is shorter.
pub fn decode(file: &[u8], samples: usize) -> Result<Vec<f32>, String> {
    let mut sound = Decoder::new()?.decode(file)?;
    if sound.len() < LEAD + samples {
        return Err(format!(
            "the final sound has {} samples, and not {}",
            count(sound.len()),
            count(samples)
        ));
    }
    sound.drain(..LEAD);
    sound.truncate(samples);
    Ok(sound)
}

/// The decoder of a file.
pub struct Decoder(kodecs_opus::Decoder);

impl Decoder {
    /// A decoder that has read no packet.
    pub fn new() -> Result<Decoder, String> {
        let mono = Mapping::family0(1).map_err(wrong)?;
        kodecs_opus::Decoder::new(SAMPLE_RATE as u32, &mono).map(Decoder).map_err(wrong)
    }

    /// The samples of the next `packets`: [`PACKET`] for each one.
    pub fn decode(&mut self, packets: &[u8]) -> Result<Vec<f32>, String> {
        let mut samples = vec![0.0; packets.len() / BYTES * PACKET];
        for (packet, out) in packets.chunks(BYTES).zip(samples.chunks_mut(PACKET)) {
            self.0.decode_float(packet, out).map_err(wrong)?;
        }
        for sample in &mut samples {
            *sample = if sample.abs() < SILENCE { 0.0 } else { *sample };
        }
        Ok(samples)
    }
}

fn wrong(error: Error) -> String {
    format!("the final sound cannot be decoded: {error}")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_silence_of_a_sound_is_zeros() {
        let second = SAMPLE_RATE as usize;
        let tone = (0..second).map(|at| 0.3 * (at as f32 * 0.03).sin());
        let sound: Vec<f32> = tone.chain(std::iter::repeat_n(0.0, second)).collect();
        for sound in [&sound[second..], &sound] {
            let decoded = decode(&encode(sound).unwrap(), sound.len()).unwrap();
            // After a tone, the decoder fades to silence in about 0.6 s.
            let end = &decoded[decoded.len() - second / 4..];
            assert!(end.iter().all(|&sample| sample == 0.0));
        }
    }

    #[test]
    fn a_short_packet_becomes_a_full_packet_with_the_same_frame() {
        for size in 1..=BYTES {
            let mut packet = [7; BYTES];
            packet[0] = 0;
            fill(&mut packet, size);
            assert_eq!(kodecs_opus::packet::frame_sizes(&packet).unwrap(), [size - 1]);
        }
    }
}
