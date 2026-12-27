//! The file of a final sound: Opus packets, one after the other, with no header and no container.
//!
//! The sound has one channel and [`RATE`] samples a second. Each packet has 20 ms ([`PACKET`]), and the bitrate is constant, so
//! each packet has [`BYTES`] bytes: packet `n` starts at byte `n × BYTES`. No index is necessary.
//!
//! An Opus encoder delays the sound: the first [`LEAD`] decoded samples are not of the sound (the pre-skip). So packet `n` has
//! the samples from `n × PACKET − LEAD` of the sound. The last packet ends with silence. The length of the sound is not in the
//! file.
//!
//! A decoder continues from the packets before the one that it decodes. After [`WARM`] packets, a new decoder gives the
//! samples of a decoder that started at the first packet: in our sounds, the difference is at most 0.001.
//!
//! The encoder and the decoder are the crate `opus-pure`. The native code of the encoder uses the vector instructions of the
//! CPU, which round in another way. So the same samples give the same bytes on one kind of CPU, and a sound with
//! no audible difference on another.

use opus_pure::{Application, OpusDecoder, OpusEncoder, RateControl};

use crate::music::RATE;

/// The bits of a second of a final sound.
const BITRATE: u32 = 96_000;
/// The bytes of a second of a final sound.
pub const SECOND: u32 = BITRATE / 8;
/// The packets in a second.
const PACKETS: u32 = 50;
/// The samples of a packet.
pub const PACKET: usize = RATE as usize / PACKETS as usize;
/// The bytes of a packet.
pub const BYTES: usize = (SECOND / PACKETS) as usize;
/// The decoded samples before the first sample of the sound.
pub const LEAD: usize = 156;
/// The packets that a new decoder reads before the first one whose samples it gives.
pub const WARM: usize = 10;

/// The packets of a sound of `samples` samples.
pub fn packets(samples: usize) -> usize {
    (LEAD + samples).div_ceil(PACKET)
}

/// The bytes of the file of `samples`.
pub fn encode(samples: &[f32]) -> Result<Vec<u8>, String> {
    let fail = |error| format!("the sound cannot be encoded: {error}");
    let mut encoder = OpusEncoder::new(RATE as i32, 1, Application::Audio).map_err(fail)?;
    encoder.bitrate_bps = BITRATE as i32;
    encoder.rate_control = RateControl::Cbr;
    let count = packets(samples.len());
    let mut input: Vec<f32> = samples.iter().map(|sample| sample.clamp(-1.0, 1.0)).collect();
    input.resize(count * PACKET, 0.0);
    let mut file = vec![0; count * BYTES];
    for (samples, packet) in input.chunks(PACKET).zip(file.chunks_mut(BYTES)) {
        let size = encoder.encode(samples, PACKET, packet).map_err(fail)?;
        if size != BYTES {
            return Err(format!("a packet of the sound has {size} bytes, not {BYTES}"));
        }
    }
    Ok(file)
}

/// The decoder of a file.
pub struct Decoder(OpusDecoder);

impl Decoder {
    /// A decoder that has read no packet.
    pub fn new() -> Result<Decoder, String> {
        OpusDecoder::new(RATE as i32, 1).map(Decoder).map_err(wrong)
    }

    /// The samples of the next `packets`: [`PACKET`] for each one.
    pub fn decode(&mut self, packets: &[u8]) -> Result<Vec<f32>, String> {
        let mut samples = vec![0.0; packets.len() / BYTES * PACKET];
        for (packet, out) in packets.chunks(BYTES).zip(samples.chunks_mut(PACKET)) {
            self.0.decode(packet, PACKET, out).map_err(wrong)?;
        }
        Ok(samples)
    }
}

fn wrong(error: opus_pure::Error) -> String {
    format!("the final sound cannot be decoded: {error}")
}
