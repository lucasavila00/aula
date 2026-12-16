//! The files that an `embed` plays: what a file is and how long it is, read from its header.

use crate::bytes::{ascii, be32, be64, byte, le16, le32, starts};

/// The most bytes of one file of an `embed`.
pub const MAX_CLIP_BYTES: usize = 50 * 1024 * 1024;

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

/// What the file `bytes` is, or why aula cannot play it (a problem that fits after the path of
/// the file).
pub fn probe_clip(b: &[u8]) -> Found {
    if b.len() > MAX_CLIP_BYTES {
        return Err(crate::too_big(b.len(), MAX_CLIP_BYTES));
    }
    if starts(b, &[0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) {
        return Ok(Clip::Image { format: "png" });
    }
    if starts(b, &[0xff, 0xd8, 0xff]) {
        return Ok(Clip::Image { format: "jpeg" });
    }
    if b.len() >= 12 && ascii(b, 0, 4) == "RIFF" && ascii(b, 8, 4) == "WAVE" {
        return probe_wav(b);
    }
    if b.len() >= 12 && ascii(b, 4, 4) == "ftyp" {
        return probe_mp4(b);
    }
    if starts(b, &[0x1a, 0x45, 0xdf, 0xa3]) {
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

fn probe_wav(b: &[u8]) -> Found {
    let len = b.len() as u64;
    let mut at: u64 = 12;
    let mut byte_rate = 0;
    let mut format: i64 = -1;
    while at + 8 <= len {
        let id = ascii(b, at as usize, 4);
        let size = le32(b, at as usize + 4);
        let body = at + 8;
        if id == "fmt " && body + 16 <= len {
            format = i64::from(le16(b, body as usize));
            // WAVE_FORMAT_EXTENSIBLE: the format is the first two bytes of its sub-format.
            if format == 0xfffe && size >= 26 && body + 26 <= len {
                format = i64::from(le16(b, body as usize + 24));
            }
            byte_rate = le32(b, body as usize + 8);
        } else if id == "data" {
            if format != 1 {
                return Err(format!("is a WAV file that is not PCM (format {format})"));
            }
            // A size that is 0 or past the end of the file (a stream) is the rest of the file.
            let length = if size == 0 || size > len - body { len - body } else { size };
            let seconds = if byte_rate > 0 { length as f64 / byte_rate as f64 } else { 0.0 };
            return Ok(Clip::Sound { format: "wav", seconds: length_of(seconds)? });
        }
        at = body + size + size % 2;
    }
    Err(if format == -1 {
        "has a WAV header with no fmt chunk".into()
    } else {
        "has a WAV header with no data chunk".into()
    })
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
fn mp3_frame(b: &[u8], at: usize) -> Option<Mp3Frame> {
    let (&b0, &b1, &b2) = (b.get(at)?, b.get(at + 1)?, b.get(at + 2)?);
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
    let per = if mpeg1 { 144_000.0 } else { 72_000.0 };
    let length = (per * f64::from(bitrate) / f64::from(rate)).floor() as usize + padding;
    (length > 4).then_some(Mp3Frame { length, samples, rate })
}

/// An MP3 file (None when the bytes are not one): the sum of the samples of its frames.
fn probe_mp3(b: &[u8]) -> Option<Found> {
    let mut at = 0;
    if b.len() >= 10 && ascii(b, 0, 3) == "ID3" {
        let size = (byte(b, 6) << 21) | (byte(b, 7) << 14) | (byte(b, 8) << 7) | byte(b, 9);
        at = 10 + size as usize;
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
    if mp3_frame(b, at + first.length).is_none()
        && ((at + first.length) as i64) < b.len() as i64 - 128
    {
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
    let head = ascii(b, first_at + 4, 40);
    let tag = head.contains("Xing") || head.contains("Info");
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
fn boxes(b: &[u8], from: usize, to: usize) -> Vec<Box4> {
    let mut out = vec![];
    let mut at = from as u64;
    let to = to as u64;
    while at + 8 <= to {
        let mut size = be32(b, at as usize);
        let kind = [4, 5, 6, 7].map(|i| byte(b, at as usize + i) as u8);
        let mut head = 8;
        if size == 1 {
            if at + 16 > to {
                break;
            }
            size = be64(b, at as usize + 8);
            head = 16;
        } else if size == 0 {
            size = to - at;
        }
        if size < head || at.saturating_add(size) > to {
            break;
        }
        out.push(Box4 { kind, start: (at + head) as usize, end: (at + size) as usize });
        at += size;
    }
    out
}

fn child_of(b: &[u8], parent: Option<Box4>, kind: &str, skip: usize) -> Option<Box4> {
    let parent = parent?;
    boxes(b, parent.start + skip, parent.end).into_iter().find(|x| x.is(kind))
}

/// The object type of the AAC description of an `mp4a` entry (`esds`), or None.
fn aac_object_type(b: &[u8], entry: Box4) -> Option<u8> {
    // An audio sample entry has 28 bytes before its boxes.
    let esds = child_of(b, Some(entry), "esds", 28)?;
    // version and flags (4), then descriptors: ES (tag 3), then DecoderConfig (tag 4).
    let mut at = esds.start + 4;
    let length = |at: &mut usize| {
        for _ in 0..4 {
            if *at >= esds.end {
                break;
            }
            let x = byte(b, *at);
            *at += 1;
            if x & 0x80 == 0 {
                break;
            }
        }
    };
    let next = |at: &mut usize| {
        let x = b.get(*at).copied();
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
        at += 1 + byte(b, at) as usize;
    }
    if flags & 0x20 != 0 {
        at += 2;
    }
    if next(&mut at) != Some(4) {
        return None;
    }
    length(&mut at);
    b.get(at).copied()
}

/// The time scale of a movie header.
fn scale_of(b: &[u8], mvhd: Box4) -> u64 {
    be32(b, mvhd.start + 4 + if byte(b, mvhd.start) == 1 { 16 } else { 8 })
}

fn probe_mp4(b: &[u8]) -> Found {
    let Some(moov) = boxes(b, 0, b.len()).into_iter().find(|x| x.is("moov")) else {
        return Err(
            "has an MP4 header with no movie box (moov): it may be cut, or not ready for streaming"
                .into(),
        );
    };
    let mvhd = child_of(b, Some(moov), "mvhd", 0);
    let mut seconds = 0.0;
    if let Some(mvhd) = mvhd {
        let wide = byte(b, mvhd.start) == 1;
        let at = mvhd.start + 4 + if wide { 16 } else { 8 };
        if at + if wide { 12 } else { 8 } <= mvhd.end {
            let scale = be32(b, at);
            let duration = if wide { be64(b, at + 4) } else { be32(b, at + 4) };
            seconds = if scale > 0 { duration as f64 / scale as f64 } else { 0.0 };
        }
        if seconds == 0.0 {
            // A fragmented file has its length in `mvex/mehd`.
            let mehd = child_of(b, child_of(b, Some(moov), "mvex", 0), "mehd", 0);
            if let Some(mehd) = mehd
                && scale_of(b, mvhd) > 0
            {
                let fragment = if byte(b, mehd.start) == 1 {
                    be64(b, mehd.start + 4)
                } else {
                    be32(b, mehd.start + 4)
                };
                seconds = fragment as f64 / scale_of(b, mvhd) as f64;
            }
        }
    }
    let mut video: Option<String> = None;
    let mut audio: Option<String> = None;
    for trak in boxes(b, moov.start, moov.end).into_iter().filter(|x| x.is("trak")) {
        let mdia = child_of(b, Some(trak), "mdia", 0);
        let handler =
            child_of(b, mdia, "hdlr", 0).map_or(String::new(), |h| ascii(b, h.start + 8, 4));
        let stsd = child_of(b, child_of(b, child_of(b, mdia, "minf", 0), "stbl", 0), "stsd", 0);
        // version and flags (4), the number of entries (4), then the first entry.
        let Some(entry) = stsd.and_then(|s| boxes(b, s.start + 8, s.end).into_iter().next()) else {
            continue;
        };
        if handler == "vide" && video.is_none() {
            video = Some(entry.kind());
        }
        if handler == "soun" {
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
fn element(b: &[u8], at: usize) -> Option<Element> {
    let first = *b.get(at)?;
    if first == 0 {
        return None;
    }
    let id_length = first.leading_zeros() as usize + 1;
    if id_length > 4 || at + id_length >= b.len() {
        return None;
    }
    let id = b[at..at + id_length].iter().fold(0u32, |id, &x| id * 256 + u32::from(x));
    let size_at = at + id_length;
    let size_first = *b.get(size_at)?;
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
    for &x in &b[size_at + 1..size_at + size_length] {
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
fn children(b: &[u8], from: usize, to: Option<usize>) -> Vec<Element> {
    let to = to.unwrap_or(usize::MAX);
    let mut out = vec![];
    let mut at = from;
    while at < to && at < b.len() {
        let Some(e) = element(b, at) else { break };
        out.push(e);
        let Some(end) = e.end else { break };
        at = end;
    }
    out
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

/// The text of the body of `e`.
fn text_of(b: &[u8], e: Element) -> String {
    ascii(b, e.start, e.end_in(b.len()).saturating_sub(e.start))
}

fn probe_webm(b: &[u8]) -> Found {
    let find = |list: &[Element], id: u32| list.iter().copied().find(|e| e.id == id);
    let top = children(b, 0, Some(b.len()));
    let doc_type =
        find(&top, EBML_HEADER).and_then(|h| find(&children(b, h.start, h.end), DOC_TYPE));
    if doc_type.is_none_or(|d| text_of(b, d) != "webm") {
        return Err(format!(
            "has the EBML header of a file that is not WebM: aula plays {MEDIA_FORMATS}"
        ));
    }
    let Some(segment) = find(&top, SEGMENT) else {
        return Err("has no segment: a WebM file is cut".into());
    };
    let parts = children(b, segment.start, Some(segment.end_in(b.len())));
    let (Some(info), Some(tracks)) = (find(&parts, INFO), find(&parts, TRACKS)) else {
        return Err("has no length in its header".into());
    };
    let fields = children(b, info.start, info.end);
    let timecode = find(&fields, SCALE).map_or(1_000_000.0, |scale| {
        (scale.start..scale.end_in(b.len())).fold(0.0, |t, i| t * 256.0 + f64::from(byte(b, i)))
    });
    let mut seconds = 0.0;
    if let Some(long) = find(&fields, DURATION) {
        let raw = |n: usize| -> u64 {
            (0..n).fold(0, |v, i| (v << 8) | u64::from(byte(b, long.start + i)))
        };
        match long.end.map(|e| e - long.start) {
            Some(4) => seconds = f64::from(f32::from_bits(raw(4) as u32)) * timecode / 1e9,
            Some(8) => seconds = f64::from_bits(raw(8)) * timecode / 1e9,
            _ => {}
        }
    }
    let mut video = false;
    for entry in children(b, tracks.start, tracks.end).into_iter().filter(|e| e.id == ENTRY) {
        let fields = children(b, entry.start, entry.end);
        let kind = find(&fields, TYPE).map(|t| byte(b, t.start));
        let name = find(&fields, CODEC).map_or(String::new(), |c| text_of(b, c));
        if kind == Some(1) {
            video = true;
            if name != "V_VP8" && name != "V_VP9" {
                return Err(format!(
                    "has the video codec {name}, and aula plays VP8 or VP9 in WebM"
                ));
            }
        } else if kind == Some(2) && name != "A_OPUS" && name != "A_VORBIS" {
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
