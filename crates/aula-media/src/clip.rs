//! The files that an `embed` plays: what a file is and how long it is, read from its header.

use std::io::{self, Read, Seek};
use std::iter;

use crate::bytes::{Bytes, View, be32, be64, byte, bytes, has_at};
use crate::wav::{Wav, wav};

/// The formats that an `embed` plays, for the messages.
const MEDIA_FORMATS: &str = "MP4 (H.264, AAC) or WebM (VP8 or VP9, Opus or Vorbis) video; WAV (PCM) or MP3 sound; PNG or JPEG picture";

/// What a file is: a video, a sound or a picture (the picture of a sound), its format and, for a
/// video and a sound, its length in seconds.
#[derive(Clone, Debug, PartialEq)]
pub enum Clip {
    /// A video: `mp4` or `webm`.
    Video {
        /// The container.
        format: &'static str,
        /// The length in its header.
        seconds: f64,
    },
    /// A sound: `wav` or `mp3`.
    Sound {
        /// The container.
        format: &'static str,
        /// The length in its header.
        seconds: f64,
    },
    /// A picture: `png` or `jpeg`.
    Image {
        /// The format.
        format: &'static str,
    },
}

type Found = Result<Clip, String>;

/// What `file` is, or why aula cannot play it (a problem that fits after the path of the file). It reads the file in parts, and
/// only those that say it.
///
/// # Errors
///
/// A read of the file fails.
pub fn probe_clip(file: impl Read + Seek) -> io::Result<Found> {
    let view = View::new(file)?;
    let found = probe(&view);
    view.end(found)
}

fn probe(b: &(impl Bytes + ?Sized)) -> Found {
    if has_at(b, 0, b"\x89PNG\r\n\x1a\n") {
        return Ok(Clip::Image { format: "png" });
    }
    if has_at(b, 0, &[0xff, 0xd8, 0xff]) {
        return Ok(Clip::Image { format: "jpeg" });
    }
    if has_at(b, 0, b"RIFF") && has_at(b, 8, b"WAVE") {
        return probe_wav(b);
    }
    if has_at(b, 4, b"ftyp") {
        return probe_mp4(b);
    }
    if has_at(b, 0, &[0x1a, 0x45, 0xdf, 0xa3]) {
        return probe_webm(b);
    }
    if let Some(mp3) = probe_mp3(b) {
        return mp3;
    }
    Err(format!("has an unknown format: aula plays {MEDIA_FORMATS}"))
}

/// A length in seconds that is a number above 0, or the problem of a header with no length.
fn length_of(seconds: f64) -> Result<f64, String> {
    if seconds.is_finite() && seconds > 0.0 {
        Ok(seconds)
    } else {
        Err("has no length in its header".into())
    }
}

// --- WAV ------------------------------------------------------------------------------------

fn probe_wav(b: &(impl Bytes + ?Sized)) -> Found {
    let Wav { code, byte_rate, data, .. } = wav(b).map_err(|why| format!("is {why}"))?;
    if code != 1 {
        return Err(format!("is a WAV file that is not PCM (format {code})"));
    }
    let seconds = length_of(data.len() as f64 / f64::from(byte_rate))?;
    Ok(Clip::Sound { format: "wav", seconds })
}

// --- MP3 ------------------------------------------------------------------------------------

/// The bitrates of layer III, in kbit/s: MPEG 1, then MPEG 2 and 2.5.
const MP3_BITRATES: [[u32; 15]; 2] = [
    [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
    [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
];
const MP3_RATES: [u32; 3] = [44100, 48000, 32000];

#[derive(Clone, Copy)]
struct Mp3Frame {
    length: usize,
    samples: u32,
    rate: u32,
}

/// The layer III frame header at `at`, or None.
fn mp3_frame(b: &(impl Bytes + ?Sized), at: usize) -> Option<Mp3Frame> {
    let [b0, b1, b2] = bytes(b, at).ok()?;
    if b0 != 0xff || b1 & 0xe0 != 0xe0 {
        return None;
    }
    let version = (b1 >> 3) & 3; // 0: 2.5, 2: 2, 3: 1
    let layer = (b1 >> 1) & 3; // 1: III
    if version == 1 || layer != 1 {
        return None;
    }
    let bitrate_index = usize::from(b2 >> 4);
    let rate_index = usize::from((b2 >> 2) & 3);
    if bitrate_index == 0 || bitrate_index == 15 || rate_index == 3 {
        return None;
    }
    let mpeg1 = version == 3;
    let bitrate = MP3_BITRATES[usize::from(!mpeg1)][bitrate_index];
    let rate = MP3_RATES[rate_index]
        / if version == 3 {
            1
        } else if version == 2 {
            2
        } else {
            4
        };
    let padding = usize::from((b2 >> 1) & 1);
    let samples = if mpeg1 { 1152 } else { 576 };
    let length = (samples * 125 * bitrate / rate) as usize + padding;
    (length > 4).then_some(Mp3Frame { length, samples, rate })
}

/// An MP3 file (None when the bytes are not one): the sum of the samples of its frames.
fn probe_mp3(b: &(impl Bytes + ?Sized)) -> Option<Found> {
    let mut at = 0;
    if has_at(b, 0, b"ID3")
        && let Ok(size) = bytes::<4>(b, 6)
    {
        at = 10 + size.iter().fold(0, |size, &x| (size << 7) | usize::from(x));
    }
    // The first frame must start at once (after the tag): a file with another format has no
    // frames.
    let mut first = mp3_frame(b, at);
    let mut skip = 0;
    while first.is_none() && skip < 4096 && at < b.len() {
        at += 1;
        first = mp3_frame(b, at);
        skip += 1;
    }
    let first = first?;
    let first_at = at;
    if mp3_frame(b, at + first.length).is_none() && at + first.length + 128 < b.len() {
        return None;
    }
    let mut samples: u64 = 0;
    let mut frames = 0;
    while at < b.len() {
        let Some(frame) = mp3_frame(b, at) else { break };
        if at + frame.length > b.len() + 1 {
            break;
        }
        frames += 1;
        samples += u64::from(frame.samples);
        at += frame.length;
    }
    // A Xing or Info frame has no sound: it is the first frame, and it is not in the length.
    let mut words = (first_at + 4..first_at + 41).filter_map(|at| bytes(b, at).ok());
    let tag = words.any(|word: [u8; 4]| word == *b"Xing" || word == *b"Info");
    let sound = samples - if tag && frames > 1 { u64::from(first.samples) } else { 0 };
    Some(
        length_of(sound as f64 / f64::from(first.rate))
            .map(|seconds| Clip::Sound { format: "mp3", seconds }),
    )
}

// --- MP4 ------------------------------------------------------------------------------------

#[derive(Clone, Copy)]
struct Box4 {
    kind: [u8; 4],
    /// The first byte of the body, and the byte after it.
    start: usize,
    end: usize,
}

impl Box4 {
    fn is(&self, kind: &str) -> bool {
        self.kind == kind.as_bytes()
    }
    fn kind(&self) -> String {
        self.kind.iter().map(|&x| char::from(x)).collect()
    }
}

/// The boxes of `b` from `from` to `to`. A box that does not fit stops the list.
fn boxes(b: &(impl Bytes + ?Sized), from: usize, to: usize) -> impl Iterator<Item = Box4> {
    let mut at = from;
    iter::from_fn(move || {
        let rest = to.checked_sub(at)?;
        let (short, kind) = (be32(b, at).ok()?, bytes(b, at + 4).ok()?);
        let (head, size) = match short {
            0 => (8, rest),
            1 => (16, usize::try_from(be64(b, at + 8).ok()?).unwrap_or(usize::MAX)),
            size => (8, size as usize),
        };
        if size < head || size > rest {
            return None;
        }
        let found = Box4 { kind, start: at + head, end: at + size };
        at = found.end;
        Some(found)
    })
}

fn child_of(
    b: &(impl Bytes + ?Sized),
    parent: Option<Box4>,
    kind: &str,
    skip: usize,
) -> Option<Box4> {
    let parent = parent?;
    boxes(b, parent.start + skip, parent.end).find(|x| x.is(kind))
}

/// The object type of the AAC description of an `mp4a` entry (`esds`), or None.
fn aac_object_type(b: &(impl Bytes + ?Sized), entry: Box4) -> Option<u8> {
    // An audio sample entry has 28 bytes before its boxes.
    let esds = child_of(b, Some(entry), "esds", 28)?;
    // version and flags (4), then descriptors: ES (tag 3), then DecoderConfig (tag 4).
    let mut at = esds.start + 4;
    let length = |at: &mut usize| {
        for _ in 0..4 {
            if *at >= esds.end {
                break;
            }
            *at += 1;
            if b.get(*at - 1).is_none_or(|x| x & 0x80 == 0) {
                break;
            }
        }
    };
    let next = |at: &mut usize| {
        let x = b.get(*at);
        *at += 1;
        x
    };
    if next(&mut at) != Some(3) {
        return None;
    }
    length(&mut at);
    at += 2;
    let flags = next(&mut at).unwrap_or(0);
    if flags & 0x80 != 0 {
        at += 2;
    }
    if flags & 0x40 != 0 {
        at += 1 + usize::from(b.get(at)?);
    }
    if flags & 0x20 != 0 {
        at += 2;
    }
    if next(&mut at) != Some(4) {
        return None;
    }
    length(&mut at);
    b.get(at)
}

/// The time scale of the movie header `mvhd`, and its length in that scale.
fn length_in(b: &(impl Bytes + ?Sized), mvhd: Box4) -> Result<(u32, u64), String> {
    if byte(b, mvhd.start)? == 1 {
        Ok((be32(b, mvhd.start + 20)?, be64(b, mvhd.start + 24)?))
    } else {
        Ok((be32(b, mvhd.start + 12)?, be32(b, mvhd.start + 16)?.into()))
    }
}

fn probe_mp4(b: &(impl Bytes + ?Sized)) -> Found {
    let Some(moov) = boxes(b, 0, b.len()).find(|x| x.is("moov")) else {
        return Err(
            "has an MP4 header with no movie box (moov): it may be cut, or not ready for streaming"
                .into(),
        );
    };
    let mvhd = child_of(b, Some(moov), "mvhd", 0).ok_or("has no length in its header")?;
    let (scale, mut length) = length_in(b, mvhd)?;
    // A fragmented file has its length in `mvex/mehd`.
    if length == 0
        && let Some(mehd) = child_of(b, child_of(b, Some(moov), "mvex", 0), "mehd", 0)
    {
        let at = mehd.start + 4;
        length = if byte(b, mehd.start)? == 1 { be64(b, at)? } else { be32(b, at)?.into() };
    }
    let seconds = length as f64 / f64::from(scale);
    let mut video: Option<String> = None;
    let mut audio: Option<String> = None;
    for trak in boxes(b, moov.start, moov.end).filter(|x| x.is("trak")) {
        let mdia = child_of(b, Some(trak), "mdia", 0);
        let handler = child_of(b, mdia, "hdlr", 0).and_then(|h| bytes(b, h.start + 8).ok());
        let stsd = child_of(b, child_of(b, child_of(b, mdia, "minf", 0), "stbl", 0), "stsd", 0);
        // version and flags (4), the number of entries (4), then the first entry.
        let Some(entry) = stsd.and_then(|s| boxes(b, s.start + 8, s.end).next()) else {
            continue;
        };
        if handler == Some(*b"vide") && video.is_none() {
            video = Some(entry.kind());
        }
        if handler == Some(*b"soun") {
            if audio.is_none() {
                audio = Some(entry.kind());
            }
            if entry.is("mp4a")
                && let Some(kind) = aac_object_type(b, entry)
                && ![0x40, 0x66, 0x67, 0x68].contains(&kind)
            {
                audio = Some(format!("mp4a with object type 0x{kind:x}"));
            }
        }
    }
    let Some(video) = video else {
        return Err("has no video track: a sound is a WAV or MP3 file".into());
    };
    if video != "avc1" && video != "avc3" {
        return Err(format!("has the video codec {video}, and aula plays H.264 (avc1) in MP4"));
    }
    if let Some(audio) = audio
        && audio != "mp4a"
    {
        return Err(format!("has the audio codec {audio}, and aula plays AAC (mp4a) in MP4"));
    }
    Ok(Clip::Video { format: "mp4", seconds: length_of(seconds)? })
}

// --- WebM -----------------------------------------------------------------------------------

/// One EBML element: its id (with its length marker), and where its body is. `end` is the end
/// of the body, or None for an element of unknown size.
#[derive(Clone, Copy)]
struct Element {
    id: u32,
    start: usize,
    end: Option<usize>,
}

impl Element {
    /// The end of the body, at most `len`.
    fn end_in(&self, len: usize) -> usize {
        self.end.map_or(len, |e| e.min(len))
    }
}

/// The element at `at`, or None at the end of the bytes or at a wrong id or size.
fn element(b: &(impl Bytes + ?Sized), at: usize) -> Option<Element> {
    let first = b.get(at)?;
    if first == 0 {
        return None;
    }
    let id_length = first.leading_zeros() as usize + 1;
    if id_length > 4 || at + id_length >= b.len() {
        return None;
    }
    let id = (at..at + id_length).filter_map(|at| b.get(at));
    let id = id.fold(0u32, |id, x| id * 256 + u32::from(x));
    let size_at = at + id_length;
    let size_first = b.get(size_at)?;
    if size_first == 0 {
        return None;
    }
    let size_length = size_first.leading_zeros() as usize + 1;
    if size_length > 8 || size_at + size_length > b.len() {
        return None;
    }
    let mask = (0xffu32 >> size_length) as u8;
    let mut size = u64::from(size_first & mask);
    let mut unknown = size_first & mask == mask;
    for x in (size_at + 1..size_at + size_length).filter_map(|at| b.get(at)) {
        size = size * 256 + u64::from(x);
        if x != 0xff {
            unknown = false;
        }
    }
    let start = size_at + size_length;
    let end =
        (!unknown).then(|| (start as u64).saturating_add(size).min(usize::MAX as u64) as usize);
    Some(Element { id, start, end })
}

/// The children of the element body `[from, to)`, up to the first element of unknown size.
fn children(
    b: &(impl Bytes + ?Sized),
    from: usize,
    to: Option<usize>,
) -> impl Iterator<Item = Element> {
    let to = to.unwrap_or(usize::MAX);
    let mut next = Some(from);
    iter::from_fn(move || {
        let found = element(b, next.filter(|&at| at < to)?)?;
        next = found.end;
        Some(found)
    })
}

/// The first child `id` of the element body `[from, to)`.
fn child(
    b: &(impl Bytes + ?Sized),
    (from, to): (usize, Option<usize>),
    id: u32,
) -> Option<Element> {
    children(b, from, to).find(|e| e.id == id)
}

const EBML_HEADER: u32 = 0x1a45dfa3;
const DOC_TYPE: u32 = 0x4282;
const SEGMENT: u32 = 0x18538067;
const INFO: u32 = 0x1549a966;
const TRACKS: u32 = 0x1654ae6b;
const ENTRY: u32 = 0xae;
const TYPE: u32 = 0x83;
const CODEC: u32 = 0x86;
const SCALE: u32 = 0x2ad7b1;
const DURATION: u32 = 0x4489;

/// The body of `e`: no text and no number that aula reads is longer than 256 bytes.
fn body(b: &(impl Bytes + ?Sized), e: Element) -> Vec<u8> {
    (e.start..e.end_in(b.len())).take(256).filter_map(|at| b.get(at)).collect()
}

fn probe_webm(b: &(impl Bytes + ?Sized)) -> Found {
    let doc_type =
        child(b, (0, None), EBML_HEADER).and_then(|h| child(b, (h.start, h.end), DOC_TYPE));
    if doc_type.is_none_or(|d| body(b, d) != b"webm") {
        return Err(format!(
            "has the EBML header of a file that is not WebM: aula plays {MEDIA_FORMATS}"
        ));
    }
    let Some(segment) = child(b, (0, None), SEGMENT) else {
        return Err("has no segment: a WebM file is cut".into());
    };
    let parts = (segment.start, segment.end);
    let (Some(info), Some(tracks)) = (child(b, parts, INFO), child(b, parts, TRACKS)) else {
        return Err("has no length in its header".into());
    };
    let fields = (info.start, info.end);
    let timecode = child(b, fields, SCALE).map_or(1_000_000.0, |scale| {
        body(b, scale).iter().fold(0.0, |t, &x| t * 256.0 + f64::from(x))
    });
    let long = match child(b, fields, DURATION).map(|long| body(b, long)).as_deref() {
        Some(&[a, b, c, d]) => f64::from(f32::from_be_bytes([a, b, c, d])),
        Some(&[a, b, c, d, e, f, g, h]) => f64::from_be_bytes([a, b, c, d, e, f, g, h]),
        _ => 0.0,
    };
    let seconds = long * timecode / 1e9;
    let mut video = false;
    for entry in children(b, tracks.start, tracks.end).filter(|e| e.id == ENTRY) {
        let fields = (entry.start, entry.end);
        let kind = child(b, fields, TYPE).map(|t| body(b, t));
        let name = child(b, fields, CODEC).map(|c| body(b, c)).unwrap_or_default();
        let name = String::from_utf8_lossy(&name);
        if kind.as_deref() == Some(&[1]) {
            video = true;
            if name != "V_VP8" && name != "V_VP9" {
                return Err(format!(
                    "has the video codec {name}, and aula plays VP8 or VP9 in WebM"
                ));
            }
        } else if kind.as_deref() == Some(&[2]) && name != "A_OPUS" && name != "A_VORBIS" {
            return Err(format!(
                "has the audio codec {name}, and aula plays Opus or Vorbis in WebM"
            ));
        }
    }
    if !video {
        return Err("has no video track: a sound is a WAV or MP3 file".into());
    }
    Ok(Clip::Video { format: "webm", seconds: length_of(seconds)? })
}

#[cfg(test)]
mod tests;
