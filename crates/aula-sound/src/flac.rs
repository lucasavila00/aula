//! The sound that a page gives to a media element of the browser: FLAC in the pieces of a fragmented MP4 file.
//!
//! [`header`] is the start of the file, and each [`piece`] follows it. A piece has its own place, so a page can give the
//! pieces to a `SourceBuffer` in any order. Each piece decodes alone: FLAC has no state between two frames, so the edge of
//! two pieces is exact.
//!
//! The sound has one channel, [`SAMPLE_RATE`] samples a second and 16 bits: WebKit on Linux plays no FLAC of 24 bits. The
//! steps of 16 bits are 98 dB below the loudest sound, so a person does not hear them. The encoder predicts each sample from at most 4 samples before it (the fixed predictors of
//! FLAC). The sound never leaves the page, so a smaller file is worth nothing.
//!
//! The formats: RFC 9639 (FLAC), ISO/IEC 14496-12 (MP4), and "Encapsulation of FLAC in ISO Base Media File Format".

use aula_timing::SAMPLE_RATE;

/// The samples of a frame of FLAC. The pieces of a video have a multiple of it, so each of their frames has this size: Safari
/// plays wrong samples after a frame of another size than the header says, and refuses a header with two sizes (#4232).
const BLOCK: usize = 1920;
/// The fewest samples of a frame.
const SHORTEST: usize = 16;
/// The bits of a sample.
const BITS: u32 = 16;
/// The steps from 0 to 1.
const STEPS: f32 = (1 << (BITS - 1)) as f32;
/// The samples that share the parameter of their Rice codes: a part of a block.
const PARTS: u32 = 4;
/// The largest parameter of a Rice code: 5 bits, and 31 is another code.
const LARGEST: u32 = 30;

/// The bits of a frame, from the highest one.
#[derive(Default)]
struct Bits {
    bytes: Vec<u8>,
    /// The bits that are not in `bytes` yet: fewer than 8.
    rest: u64,
    count: u32,
}

impl Bits {
    /// Adds the lowest `count` bits of `value`, at most 32.
    fn put(&mut self, value: u32, count: u32) {
        self.rest = (self.rest << count) | (u64::from(value) & ((1 << count) - 1));
        self.count += count;
        while self.count >= 8 {
            self.count -= 8;
            self.bytes.push((self.rest >> self.count) as u8);
        }
        self.rest &= (1 << self.count) - 1;
    }

    /// Adds `value` as a Rice code with the parameter `low`.
    fn rice(&mut self, value: i32, low: u32) {
        let folded = ((value << 1) ^ (value >> 31)) as u32;
        let mut zeros = folded >> low;
        while zeros >= 32 {
            self.put(0, 32);
            zeros -= 32;
        }
        self.put(1, zeros + 1);
        self.put(folded, low);
    }

    /// Fills the last byte with zeros.
    fn align(&mut self) {
        if self.count > 0 {
            self.put(0, 8 - self.count);
        }
    }
}

/// The check of `bytes` with the polynomial `polynomial` of `bits` bits, which is in the highest bits.
fn check(bytes: &[u8], polynomial: u16, bits: u32) -> u16 {
    bytes.iter().fold(0, |sum, &byte| {
        (0..8).fold(sum ^ (u16::from(byte) << 8), |sum, _| {
            if sum & 0x8000 == 0 { sum << 1 } else { (sum << 1) ^ polynomial }
        })
    }) >> (16 - bits)
}

/// Adds `number` in the form of UTF-8, to 36 bits.
fn number(out: &mut Bits, number: u64) {
    if number < 0x80 {
        return out.put(number as u32, 8);
    }
    let more = (1..7).find(|more| number < 1 << (6 * more + 6 - more)).unwrap_or(6);
    let first = (0xff00_u32 >> (more + 1)) & 0xff;
    out.put(first | (number >> (6 * more)) as u32, 8);
    for at in (0..more).rev() {
        out.put(0x80 | ((number >> (6 * at)) & 0x3f) as u32, 8);
    }
}

/// What the fixed predictor of each order, from 0 to 4, leaves of `samples`.
fn residuals(samples: &[i32]) -> [Vec<i32>; 5] {
    let mut orders = [samples.to_vec(), Vec::new(), Vec::new(), Vec::new(), Vec::new()];
    for order in 1..orders.len() {
        orders[order] = orders[order - 1].windows(2).map(|pair| pair[1] - pair[0]).collect();
    }
    orders
}

/// The parameter for the Rice codes of `values`, from their mean.
fn parameter(values: &[i32]) -> u32 {
    let sum: u64 = values.iter().map(|value| u64::from(value.unsigned_abs())).sum();
    let mean = 2 * sum / values.len().max(1) as u64;
    mean.checked_ilog2().unwrap_or(0).min(LARGEST)
}

/// The frame of `samples`, whose first one is sample `start` of the sound.
fn frame(samples: &[i32], start: u64) -> Vec<u8> {
    let mut out = Bits::default();
    // Frames of different lengths: the size in 16 bits, 48 kHz, one channel, 16 bits. The rate is here and not only in the
    // header of the file: the FLAC parser of WebKit on Linux plays nothing without it.
    out.put(0xfff9_7a08, 32);
    number(&mut out, start);
    out.put(samples.len() as u32 - 1, 16);
    let sum = check(&out.bytes, 0x0700, 8);
    out.put(u32::from(sum), 8);
    if samples.iter().all(|&sample| sample == samples[0]) {
        out.put(0, 8);
        out.put(samples[0] as u32, BITS);
    } else {
        let orders = residuals(samples);
        let size = |order: &usize| -> u64 {
            orders[*order].iter().map(|value| u64::from(value.unsigned_abs())).sum()
        };
        let order = (0..orders.len()).min_by_key(size).unwrap_or(0);
        out.put((8 | order as u32) << 1, 8);
        for &sample in &samples[..order] {
            out.put(sample as u32, BITS);
        }
        // The parts have the same size, so an odd block has one part.
        let split = if samples.len() == BLOCK { PARTS } else { 0 };
        out.put(1, 2);
        out.put(split, 4);
        let part = samples.len() >> split;
        let mut rest = &orders[order][..];
        for index in 0..1 << split {
            let (values, next) = rest.split_at(if index == 0 { part - order } else { part });
            rest = next;
            let low = parameter(values);
            out.put(low, 5);
            for &value in values {
                out.rice(value, low);
            }
        }
    }
    out.align();
    let sum = check(&out.bytes, 0x8005, 16);
    out.put(u32::from(sum), 16);
    out.bytes
}

/// A box of MP4 with the content `parts`.
fn mp4(name: &[u8; 4], parts: &[&[u8]]) -> Vec<u8> {
    let size = 8 + parts.iter().map(|part| part.len()).sum::<usize>();
    let mut out = Vec::with_capacity(size);
    out.extend((size as u32).to_be_bytes());
    out.extend(name);
    for part in parts {
        out.extend(*part);
    }
    out
}

/// The bytes of `words`.
fn words(words: &[u32]) -> Vec<u8> {
    words.iter().flat_map(|word| word.to_be_bytes()).collect()
}

/// The start of the file.
pub fn header() -> Vec<u8> {
    let rate = SAMPLE_RATE as u32;
    // No change of the place and the size of a picture.
    let matrix = words(&[0x1_0000, 0, 0, 0, 0x1_0000, 0, 0, 0, 0x4000_0000]);
    let movie = mp4(
        b"mvhd",
        &[
            &words(&[0, 0, 0, rate, 0, 0x1_0000, 0x0100_0000, 0, 0]),
            &matrix,
            &words(&[0, 0, 0, 0, 0, 0, 2]),
        ],
    );
    let track = mp4(
        b"tkhd",
        &[&words(&[3, 0, 0, 1, 0, 0, 0, 0, 0, 0x0100_0000]), &matrix, &words(&[0, 0])],
    );
    // The language is "und".
    let media = mp4(b"mdhd", &[&words(&[0, 0, 0, rate, 0, 0x55c4_0000])]);
    let handler = mp4(b"hdlr", &[&words(&[0, 0]), b"soun", &words(&[0, 0, 0]), &[0]]);
    let mut info = Bits::default();
    info.put(0x8000_0022, 32);
    // The fewest and the most samples of a frame.
    info.put(BLOCK as u32, 16);
    info.put(BLOCK as u32, 16);
    // The sizes of the frames, the samples and the MD5 of the sound are not known.
    info.put(0, 24);
    info.put(0, 24);
    info.put(rate, 20);
    info.put(0, 3);
    info.put(BITS - 1, 5);
    info.put(0, 4);
    info.put(0, 32);
    info.bytes.extend([0; 16]);
    let codec = mp4(b"dfLa", &[&words(&[0]), &info.bytes]);
    let entry = mp4(b"fLaC", &[&words(&[0, 1, 0, 0, 0x1_0000 | BITS, 0, rate << 16]), &codec]);
    let empty = [
        mp4(b"stsd", &[&words(&[0, 1]), &entry]),
        mp4(b"stts", &[&words(&[0, 0])]),
        mp4(b"stsc", &[&words(&[0, 0])]),
        mp4(b"stsz", &[&words(&[0, 0, 0])]),
        mp4(b"stco", &[&words(&[0, 0])]),
    ]
    .concat();
    let file = mp4(b"dinf", &[&mp4(b"dref", &[&words(&[0, 1]), &mp4(b"url ", &[&words(&[1])])])]);
    let inside =
        mp4(b"minf", &[&mp4(b"smhd", &[&words(&[0, 0])]), &file, &mp4(b"stbl", &[&empty])]);
    let track = mp4(b"trak", &[&track, &mp4(b"mdia", &[&media, &handler, &inside])]);
    let pieces = mp4(b"mvex", &[&mp4(b"trex", &[&words(&[0, 1, 1, 0, 0, 0])])]);
    [mp4(b"ftyp", &[b"iso6", &words(&[0]), b"iso6mp41"]), mp4(b"moov", &[&movie, &track, &pieces])]
        .concat()
}

/// The piece of the file with `samples`, whose first one is sample `start` of the sound. It has one sample or more.
pub fn piece(samples: &[f32], start: u64) -> Vec<u8> {
    let samples: Vec<i32> = samples
        .iter()
        .map(|sample| (sample * STEPS).round().clamp(-STEPS, STEPS - 1.0) as i32)
        .collect();
    let mut frames = Vec::new();
    let mut lengths = Vec::new();
    let mut at = 0;
    while at < samples.len() {
        let rest = samples.len() - at;
        // A last frame that is too short takes samples from the one before it: no frame has more samples than the header says.
        let is_short_end = (BLOCK + 1..BLOCK + SHORTEST).contains(&rest);
        let length = if is_short_end { BLOCK - SHORTEST } else { rest.min(BLOCK) };
        let bytes = frame(&samples[at..at + length], start + at as u64);
        lengths.extend([length as u32, bytes.len() as u32]);
        frames.extend(bytes);
        at += length;
    }
    let number = mp4(b"mfhd", &[&words(&[0, 1])]);
    // Each frame is a start: a decoder needs no frame before it.
    let track = mp4(b"tfhd", &[&words(&[0x02_0020, 1, 0x0200_0000])]);
    let time = mp4(b"tfdt", &[&words(&[0x0100_0000]), &start.to_be_bytes()]);
    let moof = |offset: u32| {
        let run =
            mp4(b"trun", &[&words(&[0x0301, lengths.len() as u32 / 2, offset]), &words(&lengths)]);
        mp4(b"moof", &[&number, &mp4(b"traf", &[&track, &time, &run])])
    };
    let size = moof(0).len() as u32;
    [moof(size + 8), mp4(b"mdat", &[&frames])].concat()
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The content of the last box `name` of `file`.
    fn content<'a>(file: &'a [u8], name: &[u8; 4]) -> &'a [u8] {
        let at = file.windows(4).rposition(|bytes| bytes == name).expect("the box is there");
        &file[at + 4..]
    }

    /// The samples that another decoder reads from the piece of `samples`. It checks the sums of each frame.
    fn decoded(samples: &[f32], start: u64) -> Vec<i32> {
        let header = header();
        // The box `dfLa` has its version, then the block of FLAC that describes the sound: 4 bytes and 34 bytes.
        let info = &content(&header, b"dfLa")[4..42];
        let piece = piece(samples, start);
        let file = [b"fLaC", info, content(&piece, b"mdat")].concat();
        let mut reader = claxon::FlacReader::new(&file[..]).expect("the decoder takes the header");
        reader.samples().map(|sample| sample.expect("the decoder takes each frame")).collect()
    }

    /// Noise from -`peak` to `peak`.
    fn noise(length: usize, peak: f32) -> Vec<f32> {
        let mut seed = 1_u32;
        std::iter::repeat_with(|| {
            seed = seed.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
            (seed as f32 / u32::MAX as f32 * 2.0 - 1.0) * peak
        })
        .take(length)
        .collect()
    }

    /// The samples of each frame in the piece of `length` samples, from its box `trun`.
    fn frames(length: usize) -> Vec<u32> {
        let piece = piece(&noise(length, 0.5), 0);
        let run = content(&piece, b"trun");
        let word = |at: usize| u32::from_be_bytes(run[at..at + 4].try_into().expect("4 bytes"));
        (0..word(4) as usize).map(|index| word(12 + 8 * index)).collect()
    }

    /// Safari needs it (#4232). A piece of a video at 48 kHz has 16 blocks of 15 ms (saved.rs of aula-sampler).
    #[test]
    fn each_frame_of_a_video_has_the_size_of_the_header() {
        let header = header();
        let info = &content(&header, b"dfLa")[8..12];
        assert_eq!(info, [(BLOCK as u16).to_be_bytes(); 2].concat());
        assert_eq!(frames(16 * 720), [BLOCK as u32; 6]);
        let block = BLOCK as u32;
        assert_eq!(frames(2 * BLOCK + 1), [block, block - 16, 17]);
    }

    #[test]
    fn each_sample_comes_back() {
        let tone = |length: usize| -> Vec<f32> {
            (0..length).map(|i| (i as f32 * 0.03).sin() * 0.5).collect()
        };
        let sounds = [
            ("silence", vec![0.0; 10_000]),
            ("a tone", tone(200_003)),
            ("quiet noise", noise(20_000, 0.001)),
            ("loud noise", noise(20_000, 1.0)),
            ("noise above the loudest sound", noise(20_000, 2.0)),
            (
                "steps between the two limits",
                (0..9_000).map(|i| if i % 2 == 0 { 1.5 } else { -1.5 }).collect(),
            ),
            ("one sample", vec![0.25]),
            ("fewer samples than a frame can have", noise(SHORTEST - 1, 1.0)),
            ("a short last frame", noise(BLOCK + SHORTEST - 1, 1.0)),
            ("a last frame that is just long enough", noise(BLOCK + SHORTEST, 1.0)),
        ];
        for (name, samples) in sounds {
            let steps: Vec<i32> = samples
                .iter()
                .map(|sample| (sample * STEPS).round().clamp(-STEPS, STEPS - 1.0) as i32)
                .collect();
            for start in [0, 100, 5_000_000_000] {
                assert!(decoded(&samples, start) == steps, "{name}, from sample {start}");
            }
        }
    }
}
