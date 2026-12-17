//! The binary form of a scene: one little-endian buffer that the engine writes
//! ([`Scene::to_bytes`]) and the sampler reads in place ([`SceneView`]). No JSON at any step.
//!
//! The buffer has a header, then sections, each at an offset that is a multiple of 8:
//!
//! | Section | Record |
//! | --- | --- |
//! | header | 30 `u32`: the magic `AULS`, [`FORMAT`], the width, height and frames, the background (3 `f32`), the counts of layers, camera keys, pictures, keys, words, bytes, segments, clocks, outlines, index words and rate tables, then the offset of each section |
//! | layers | 6 `u32` each: `start`, `stop`, the flags ([`CHROME`], [`NOTICE`], [`PICTURE`]), the cap and join (`cap + (join << 8)`) or the picture, the first segment and the number of segments |
//! | camera | 8 `f64` each: the frame, the position (x, y), the scale, the ease (`x1`, `y1`, `x2`, `y2`) |
//! | pictures | 6 `u32` each: the kind ([`PictureKind`]), the width, the height, the offset and the length of the file in the bytes section, and 0 |
//! | keys | 16 bytes each: the time (`f64`), the word where the value starts, and 1 for a hold |
//! | words | `u32` or `f32`: the outlines, the rate tables, the data of the segments and the values of the keys |
//! | bytes | the picture files |
//! | segments | 40 bytes each: `from` (`f64`), the kind ([`kind`]), the word where its data starts, the clock, the rate, `a` and `b` (`f64`) |
//! | clocks | 24 bytes each: the parent ([`TIME`] for the time), the rate, `a` and `b` (`f64`) |
//! | outlines | `u32`: the word where each outline starts, then the end of the last |
//! | index | a tree over the blocks of [`BLOCK`] frames ([`SceneView::nodes`]): for each node, the first place and the count of its layers in the list after the nodes; then the list of layers |
//! | rates | `u32`: the word where each rate table starts ([`aula_mobject::rate::TABLE`] `f32`) |
//!
//! An outline is the number of paths, then for each path the number of points and 1 when it is
//! closed, then the points (x, y in `f32`, relative to the first point of the outline): the
//! start, then the two handles and the end of each cubic.
//!
//! The data of a segment ([`crate::scene::Kind`]), in words; a paint is 9 `f32`
//! ([`crate::scene::Paint`]) and a placed outline is the outline and the place of its first
//! point (x, y):
//!
//! | Kind | Data |
//! | --- | --- |
//! | [`kind::HOLD`] | the placed outline, the paint |
//! | [`kind::TRANSFORM`] | the outline, the centre (x, y), then for each end the position (x, y), the scale (x, y) and the angle, then the paint of each end |
//! | [`kind::MORPH`] | the placed outline of each end, the angle of the arc, the paint of each end |
//! | [`kind::PARTIAL`] | the placed outline, the window ([`window`]) and its width (`f32`), the paint |
//! | [`kind::BORDER_FILL`] | the placed outline, the paint of the border, the paint at the end |
//! | [`kind::ALONG`] | the placed outline, the placed route, the centre (x, y), the paint |
//! | [`kind::RAW`] | the flags ([`FILL`], [`STROKE`]), then 9 tracks ([`slot`]) as (first key, key count) |
//!
//! A value of a track of numbers is its `f32` numbers. A value of the `outline` track is a
//! placed outline; a value of the `morph` track is two words: the outline `k` (`u32`) and the
//! share `w` (`f32`) of the way to outline `k + 1` ([`crate::scene::Morph`]). A picture layer has
//! one `raw` segment with its position, scale, rotation and opacity.

use crate::scene::{
    CameraKey, Clock, Content, Kind, Layer, Morph, Paint, Picture, PictureKind, Place, Placed,
    RawShape, Scene, Segment, Track,
};
use aula_mobject::declare::Window;

/// The version of the binary form. The reader takes only this version: the engine and the
/// sampler of one build agree.
pub const FORMAT: u32 = 4;

const MAGIC: u32 = u32::from_le_bytes(*b"AULS");
const HEADER_WORDS: usize = 30;
const HEADER: usize = HEADER_WORDS * 4;
const LAYER: usize = 6 * 4;
/// The tracks of a `raw` segment.
pub const TRACKS: usize = 9;
const CAMERA: usize = 8 * 8;
const PICTURE_SIZE: usize = 6 * 4;
const KEY: usize = 16;
const SEGMENT: usize = 40;
const CLOCK: usize = 24;
/// The frames of a block of the index.
pub const BLOCK: u32 = 64;
/// The parent of a clock that follows the time.
pub const TIME: u32 = crate::scene::TIME;

/// A layer flag: the chrome, which the camera does not move.
pub const CHROME: u32 = 1;
/// A layer flag: a picture layer.
pub const PICTURE: u32 = 2;
/// A layer flag: the notice of the video, which every frame draws (also without the chrome,
/// #1344). A notice layer has the [`CHROME`] flag too.
pub const NOTICE: u32 = 16;
/// A flag of a `raw` segment: it has a fill.
pub const FILL: u32 = 4;
/// A flag of a `raw` segment: it has a stroke.
pub const STROKE: u32 = 8;

/// The kinds of the segments.
pub mod kind {
    /// One placed outline and one paint.
    pub const HOLD: u32 = 0;
    /// One outline, moved, scaled and turned.
    pub const TRANSFORM: u32 = 1;
    /// Two outlines with the same structure.
    pub const MORPH: u32 = 2;
    /// The observed looks, as tracks.
    pub const RAW: u32 = 3;
    /// A part of one outline.
    pub const PARTIAL: u32 = 4;
    /// A border, then the fill.
    pub const BORDER_FILL: u32 = 5;
    /// One outline along a route.
    pub const ALONG: u32 = 6;

    /// The word of the paint at the start in the data of a segment of kind `kind` (of a
    /// `BORDER_FILL` segment, the paint of the border); an animation has the paint at its end
    /// after it. None for `RAW`, whose paint is in its tracks.
    pub const fn paint_at(kind: u32) -> Option<u32> {
        match kind {
            HOLD | BORDER_FILL => Some(3),
            TRANSFORM => Some(13),
            MORPH => Some(7),
            PARTIAL => Some(5),
            ALONG => Some(8),
            _ => None,
        }
    }
}

/// The windows of a `partial` segment ([`aula_mobject::declare::Window`]).
pub mod window {
    /// The part 0 to `u`.
    pub const CREATE: u32 = 0;
    /// The part 0 to 1 − `u`.
    pub const UNCREATE: u32 = 1;
    /// A part of a fixed width that moves.
    pub const FLASH: u32 = 2;
}

/// The tracks of a `raw` segment, by their place in its data.
pub mod slot {
    /// The outlines of a shape: placed outlines, each one time (time 0, a hold).
    pub const OUTLINE: usize = 0;
    /// The position of a shape or a picture.
    pub const POSITION: usize = 1;
    /// The scale of a shape or a picture.
    pub const SCALE: usize = 2;
    /// The fill colour of a shape; the rotation of a picture.
    pub const FILL_COLOR: usize = 3;
    /// The rotation of a picture (degrees).
    pub const ROTATION: usize = 3;
    /// The fill opacity of a shape; the opacity of a picture.
    pub const FILL_OPACITY: usize = 4;
    /// The opacity of a picture.
    pub const OPACITY: usize = 4;
    /// The stroke colour of a shape.
    pub const STROKE_COLOR: usize = 5;
    /// The stroke opacity of a shape.
    pub const STROKE_OPACITY: usize = 6;
    /// The stroke width of a shape.
    pub const STROKE_WIDTH: usize = 7;
    /// The outline that a shape draws: `k + w` ([`crate::scene::Morph`]).
    pub const MORPH: usize = 8;
}

fn align(n: usize) -> usize {
    n.div_ceil(8) * 8
}

/// The writer of the sections of keys, words and segments. The section of words starts with the
/// words of the outline pool (`base` of them), which the writer does not copy: `words` follows
/// them.
#[derive(Default)]
struct Writer {
    keys: Vec<u8>,
    base: u32,
    words: Vec<u32>,
    count: u32,
    segments: Vec<u8>,
    segment_count: u32,
}

impl Writer {
    /// The index of the next word of the section of words.
    fn at(&self) -> u32 {
        self.base + self.words.len() as u32
    }

    /// Writes the keys of `track`, each value with `value`; the track as (first key, count).
    fn track<T>(&mut self, track: &Track<T>, value: impl Fn(&T, &mut Vec<u32>)) -> [u32; 2] {
        let first = self.count;
        for key in track {
            self.keys.extend(key.time.to_le_bytes());
            self.keys.extend(self.at().to_le_bytes());
            self.keys.extend(u32::from(key.hold).to_le_bytes());
            value(&key.value, &mut self.words);
            self.count += 1;
        }
        [first, track.len() as u32]
    }

    /// Writes the data of a `raw` segment: its flags and its tracks.
    fn raw(&mut self, flags: u32, tracks: [[u32; 2]; TRACKS]) -> u32 {
        let at = self.at();
        self.words.push(flags);
        self.words.extend(tracks.iter().flatten());
        at
    }

    /// Writes a segment record.
    fn segment(&mut self, from: f64, kind: u32, data: u32, timing: Option<crate::scene::Timing>) {
        let t = timing.unwrap_or(crate::scene::Timing { clock: 0, a: 0.0, b: 0.0, rate: 0 });
        self.segments.extend(from.to_le_bytes());
        for x in [kind, data, t.clock, t.rate] {
            self.segments.extend(x.to_le_bytes());
        }
        self.segments.extend(t.a.to_le_bytes());
        self.segments.extend(t.b.to_le_bytes());
        self.segment_count += 1;
    }
}

fn morph(m: &Morph, out: &mut Vec<u32>) {
    out.extend([m.k, m.w.to_bits()]);
}

fn floats<const N: usize>(x: &[f32; N], out: &mut Vec<u32>) {
    out.extend(x.iter().map(|x| x.to_bits()));
}

fn float(x: &f32, out: &mut Vec<u32>) {
    out.push(x.to_bits());
}

fn placed(p: &Placed, out: &mut Vec<u32>) {
    out.extend([p.outline, p.at[0].to_bits(), p.at[1].to_bits()]);
}

fn place(p: &Place, out: &mut Vec<u32>) {
    floats(&p.position, out);
    floats(&p.scale, out);
    float(&p.angle, out);
}

fn paints(p: &[Paint], out: &mut Vec<u32>) {
    for paint in p {
        floats(paint, out);
    }
}

/// The fields of the header of a scene that are not counts.
pub(crate) struct Head {
    pub(crate) width: u32,
    pub(crate) height: u32,
    pub(crate) frames: u32,
    pub(crate) background: [f32; 3],
}

/// The pools of a scene: its outlines (their words, and where each starts and the end of the
/// last), its clocks and its rate tables.
pub(crate) struct Pools<'a> {
    pub(crate) outline_words: &'a [u32],
    pub(crate) outline_starts: &'a [u32],
    pub(crate) clocks: &'a [Clock],
    pub(crate) rates: &'a [Vec<f32>],
}

impl Scene {
    /// The scene as one little-endian buffer ([the module](self)).
    pub fn to_bytes(&self) -> Vec<u8> {
        let head = Head {
            width: self.width,
            height: self.height,
            frames: self.frames,
            background: self.background,
        };
        let (mut words, mut starts) = (Vec::new(), vec![0]);
        for o in &self.outlines {
            words.push(o.len() as u32);
            for path in o {
                words.push(path.points.len() as u32);
                words.push(u32::from(path.closed));
                for p in &path.points {
                    words.extend([p[0].to_bits(), p[1].to_bits()]);
                }
            }
            starts.push(words.len() as u32);
        }
        let pools = Pools {
            outline_words: &words,
            outline_starts: &starts,
            clocks: &self.clocks,
            rates: &self.rates,
        };
        bytes_of(
            &head,
            &self.camera,
            self.layers.iter().map(|layer| (layer, layer.chrome, layer.notice)),
            &pools,
            &self.pictures,
        )
    }
}

/// The tracks of a raw shape: its flags and its tracks.
fn raw_tracks(w: &mut Writer, s: &RawShape) -> (u32, [[u32; 2]; TRACKS]) {
    let mut tracks = [[0u32; 2]; TRACKS];
    tracks[slot::OUTLINE] = w.track(
        &s.outlines
            .iter()
            .map(|p| crate::scene::Key { time: 0.0, hold: true, value: *p })
            .collect(),
        placed,
    );
    tracks[slot::MORPH] = w.track(&s.morph, morph);
    tracks[slot::POSITION] = w.track(&s.position, floats);
    tracks[slot::SCALE] = w.track(&s.scale, floats);
    let mut flags = 0;
    if let Some(fill) = &s.fill {
        flags |= FILL;
        tracks[slot::FILL_COLOR] = w.track(&fill.color, floats);
        tracks[slot::FILL_OPACITY] = w.track(&fill.opacity, float);
    }
    if let Some(stroke) = &s.stroke {
        flags |= STROKE;
        tracks[slot::STROKE_COLOR] = w.track(&stroke.paint.color, floats);
        tracks[slot::STROKE_OPACITY] = w.track(&stroke.paint.opacity, float);
        tracks[slot::STROKE_WIDTH] = w.track(&stroke.width, float);
    }
    (flags, tracks)
}

/// Writes segment `s` of a shape layer.
fn segment(w: &mut Writer, s: &Segment) {
    let at = w.at();
    match &s.kind {
        Kind::Hold { outline, paint } => {
            placed(outline, &mut w.words);
            floats(paint, &mut w.words);
            w.segment(s.from, kind::HOLD, at, None);
        }
        Kind::Transform { outline, centre, ends, paint, timing } => {
            w.words.push(*outline);
            floats(centre, &mut w.words);
            ends.iter().for_each(|p| place(p, &mut w.words));
            paints(paint, &mut w.words);
            w.segment(s.from, kind::TRANSFORM, at, Some(*timing));
        }
        Kind::Morph { ends, arc, paint, timing } => {
            ends.iter().for_each(|p| placed(p, &mut w.words));
            float(arc, &mut w.words);
            paints(paint, &mut w.words);
            w.segment(s.from, kind::MORPH, at, Some(*timing));
        }
        Kind::Partial { outline, window, paint, timing } => {
            placed(outline, &mut w.words);
            let (code, width) = match window {
                Window::Create => (window::CREATE, 0.0),
                Window::Uncreate => (window::UNCREATE, 0.0),
                Window::Flash(width) => (window::FLASH, *width as f32),
            };
            w.words.push(code);
            float(&width, &mut w.words);
            floats(paint, &mut w.words);
            w.segment(s.from, kind::PARTIAL, at, Some(*timing));
        }
        Kind::BorderFill { outline, paint, timing } => {
            placed(outline, &mut w.words);
            paints(paint, &mut w.words);
            w.segment(s.from, kind::BORDER_FILL, at, Some(*timing));
        }
        Kind::Along { outline, route, centre, paint, timing } => {
            placed(outline, &mut w.words);
            placed(route, &mut w.words);
            floats(centre, &mut w.words);
            floats(paint, &mut w.words);
            w.segment(s.from, kind::ALONG, at, Some(*timing));
        }
        Kind::Raw(raw) => {
            let (flags, tracks) = raw_tracks(w, raw);
            let at = w.raw(flags, tracks);
            w.segment(s.from, kind::RAW, at, None);
        }
    }
}

/// The buffer of a scene with `head`, `camera`, the layers (each with its chrome and notice
/// flags), the `pools` and the `pictures` ([the module](self)).
pub(crate) fn bytes_of<'a>(
    head: &Head,
    camera_keys: &[CameraKey],
    all: impl Iterator<Item = (&'a Layer, bool, bool)>,
    pools: &Pools,
    pictures_of: &[Picture],
) -> Vec<u8> {
    let mut w = Writer { base: pools.outline_words.len() as u32, ..Writer::default() };
    let mut rates: Vec<u8> = Vec::new();
    for table in pools.rates {
        rates.extend(w.at().to_le_bytes());
        w.words.extend(table.iter().map(|x| x.to_bits()));
    }
    let mut layers: Vec<u8> = Vec::new();
    let mut count: u32 = 0;
    // The layers of each node of the tree over the blocks of frames ([`SceneView::nodes`]).
    let leaves = head.frames.div_ceil(BLOCK).max(1).next_power_of_two() as usize;
    let mut in_node: Vec<Vec<u32>> = vec![Vec::new(); 2 * leaves];
    for (layer, chrome, notice) in all {
        let first = w.segment_count;
        let (flags, extra) = match &layer.content {
            Content::Shape(s) => {
                for seg in &s.segments {
                    segment(&mut w, seg);
                }
                (0, u32::from(s.cap) | u32::from(s.join) << 8)
            }
            Content::Picture(p) => {
                let mut tracks = [[0u32; 2]; TRACKS];
                tracks[slot::POSITION] = w.track(&p.position, floats);
                tracks[slot::SCALE] = w.track(&p.scale, floats);
                tracks[slot::ROTATION] = w.track(&p.rotation, float);
                tracks[slot::OPACITY] = w.track(&p.opacity, float);
                let at = w.raw(0, tracks);
                w.segment(f64::NEG_INFINITY, kind::RAW, at, None);
                (PICTURE, p.picture)
            }
        };
        let flags = flags | if chrome { CHROME } else { 0 } | if notice { NOTICE } else { 0 };
        for x in [layer.start, layer.stop, flags, extra, first, w.segment_count - first] {
            layers.extend(x.to_le_bytes());
        }
        if layer.stop > layer.start {
            // The fewest nodes whose blocks are the blocks of the layer: at most two on each
            // level, so the index grows with the layers, not with their length.
            let (mut l, mut r) = (
                leaves + (layer.start / BLOCK) as usize,
                leaves + ((layer.stop - 1) / BLOCK) as usize + 1,
            );
            while l < r {
                if l & 1 == 1 {
                    in_node[l].push(count);
                    l += 1;
                }
                if r & 1 == 1 {
                    r -= 1;
                    in_node[r].push(count);
                }
                l >>= 1;
                r >>= 1;
            }
        }
        count += 1;
    }
    let mut index: Vec<u32> = Vec::with_capacity(4 * leaves);
    let mut list: Vec<u32> = Vec::new();
    for ids in &in_node {
        index.extend([list.len() as u32, ids.len() as u32]);
        list.extend(ids);
    }
    index.extend(list);
    let mut camera: Vec<u8> = Vec::with_capacity(camera_keys.len() * CAMERA);
    for k in camera_keys {
        let xs = [k.frame, k.position[0], k.position[1], k.scale];
        for x in xs.iter().chain(&k.ease) {
            camera.extend(x.to_le_bytes());
        }
    }
    let mut pictures: Vec<u8> = Vec::new();
    let mut files: Vec<u8> = Vec::new();
    for p in pictures_of {
        let at = files.len() as u32;
        files.extend(&p.bytes.bytes);
        files.resize(align(files.len()), 0);
        let len = p.bytes.bytes.len() as u32;
        for x in [p.kind as u32, p.width, p.height, at, len, 0] {
            pictures.extend(x.to_le_bytes());
        }
    }
    let mut clocks: Vec<u8> = Vec::with_capacity(pools.clocks.len() * CLOCK);
    for c in pools.clocks {
        clocks.extend(c.parent.to_le_bytes());
        clocks.extend(c.rate.to_le_bytes());
        clocks.extend(c.a.to_le_bytes());
        clocks.extend(c.b.to_le_bytes());
    }
    // Each section is written once, into the output: the words are not copied into bytes first.
    let words = [Piece::Words(pools.outline_words), Piece::Words(&w.words)];
    let sections: [&[Piece<'_>]; 11] = [
        &[Piece::Bytes(&layers)],
        &[Piece::Bytes(&camera)],
        &[Piece::Bytes(&pictures)],
        &[Piece::Bytes(&w.keys)],
        &words,
        &[Piece::Bytes(&files)],
        &[Piece::Bytes(&w.segments)],
        &[Piece::Bytes(&clocks)],
        &[Piece::Words(pools.outline_starts)],
        &[Piece::Words(&index)],
        &[Piece::Bytes(&rates)],
    ];
    let mut offsets = [0u32; 11];
    let mut at = HEADER;
    for (k, section) in sections.iter().enumerate() {
        at = align(at);
        offsets[k] = at as u32;
        at += section.iter().map(Piece::len).sum::<usize>();
    }
    let header = [
        MAGIC,
        FORMAT,
        head.width,
        head.height,
        head.frames,
        head.background[0].to_bits(),
        head.background[1].to_bits(),
        head.background[2].to_bits(),
        count,
        camera_keys.len() as u32,
        pictures_of.len() as u32,
        w.count,
        w.at(),
        files.len() as u32,
        w.segment_count,
        pools.clocks.len() as u32,
        pools.outline_starts.len().saturating_sub(1) as u32,
        index.len() as u32,
        pools.rates.len() as u32,
    ];
    let mut out: Vec<u8> = Vec::with_capacity(at);
    for x in header.iter().chain(&offsets) {
        out.extend(x.to_le_bytes());
    }
    for (k, section) in sections.iter().enumerate() {
        out.resize(offsets[k] as usize, 0);
        for piece in *section {
            piece.write(&mut out);
        }
    }
    out
}

/// A part of a section of the scene bytes.
enum Piece<'a> {
    /// Bytes as they are.
    Bytes(&'a [u8]),
    /// Words, each little-endian.
    Words(&'a [u32]),
}

impl Piece<'_> {
    /// Its length in bytes.
    fn len(&self) -> usize {
        match self {
            Piece::Bytes(b) => b.len(),
            Piece::Words(w) => 4 * w.len(),
        }
    }

    /// Appends it to `out`.
    fn write(&self, out: &mut Vec<u8>) {
        match self {
            Piece::Bytes(b) => out.extend_from_slice(b),
            Piece::Words(w) => w.iter().for_each(|x| out.extend(x.to_le_bytes())),
        }
    }
}

/// A track of a layer: its first key and its number of keys.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct TrackRef {
    /// The index of the first key.
    pub first: u32,
    /// The number of keys; 0 for no track.
    pub count: u32,
}

/// A key of a track, read in place.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct KeyRef {
    /// The time in output frames.
    pub time: f64,
    /// The word where its value starts.
    pub value: u32,
    /// The value holds until the next key.
    pub hold: bool,
}

/// A layer, read in place.
#[derive(Clone, Copy, Debug)]
pub struct LayerRef {
    /// The first output frame where it shows.
    pub start: u32,
    /// The output frame after the last one where it shows.
    pub stop: u32,
    /// [`CHROME`], [`NOTICE`] and [`PICTURE`].
    pub flags: u32,
    /// The cap and the join of a shape (`cap | join << 8`), or the picture of a picture layer.
    pub extra: u32,
    /// Its first segment.
    pub first: u32,
    /// Its number of segments.
    pub segments: u32,
}

/// A segment, read in place.
#[derive(Clone, Copy, Debug)]
pub struct SegmentRef {
    /// It draws its layer after this time (the first segment also before it).
    pub from: f64,
    /// Its kind ([`kind`]).
    pub kind: u32,
    /// The word where its data starts.
    pub data: u32,
    /// The clock of an animation.
    pub clock: u32,
    /// The rate of an animation.
    pub rate: u32,
    /// The factor of the clock.
    pub a: f64,
    /// The offset of the clock.
    pub b: f64,
}

/// A clock, read in place.
#[derive(Clone, Copy, Debug)]
pub struct ClockRef {
    /// The clock that it follows, or [`TIME`].
    pub parent: u32,
    /// Its rate.
    pub rate: u32,
    /// The factor.
    pub a: f64,
    /// The offset.
    pub b: f64,
}

/// A picture, read in place.
#[derive(Clone, Copy, Debug)]
pub struct PictureRef<'a> {
    /// The type of the file.
    pub kind: PictureKind,
    /// The size in pixels.
    pub width: u32,
    /// The size in pixels.
    pub height: u32,
    /// The file.
    pub bytes: &'a [u8],
    /// The byte offset of the file in the buffer.
    pub at: usize,
}

/// A scene buffer, read in place. [`SceneView::new`] checks the header and the sizes of the
/// sections; the reads after it do not fail on a buffer that [`Scene::to_bytes`] wrote.
#[derive(Clone, Copy)]
pub struct SceneView<'a> {
    bytes: &'a [u8],
    head: [u32; HEADER_WORDS],
}

fn u32_at(bytes: &[u8], at: usize) -> u32 {
    u32::from_le_bytes(bytes[at..at + 4].try_into().expect("4 bytes"))
}

fn f64_at(bytes: &[u8], at: usize) -> f64 {
    f64::from_le_bytes(bytes[at..at + 8].try_into().expect("8 bytes"))
}

/// The places in the header of the offsets of the sections.
mod at {
    pub(super) const LAYERS: usize = 19;
    pub(super) const CAMERA: usize = 20;
    pub(super) const PICTURES: usize = 21;
    pub(super) const KEYS: usize = 22;
    pub(super) const WORDS: usize = 23;
    pub(super) const BYTES: usize = 24;
    pub(super) const SEGMENTS: usize = 25;
    pub(super) const CLOCKS: usize = 26;
    pub(super) const OUTLINES: usize = 27;
    pub(super) const INDEX: usize = 28;
    pub(super) const RATES: usize = 29;
}

impl<'a> SceneView<'a> {
    /// A view of `bytes`, or why it is not a scene of this build.
    pub fn new(bytes: &'a [u8]) -> Result<SceneView<'a>, String> {
        if bytes.len() < 8 {
            return Err("the scene is shorter than its header".into());
        }
        if u32_at(bytes, 0) != MAGIC {
            return Err("the bytes are not an aula scene".into());
        }
        let format = u32_at(bytes, 4);
        if format != FORMAT {
            return Err(format!(
                "the scene has format {format}, and this build reads format {FORMAT}: build the \
                 scene and the sampler from the same aula"
            ));
        }
        if bytes.len() < HEADER {
            return Err("the scene is shorter than its header".into());
        }
        let mut head = [0u32; HEADER_WORDS];
        for (k, h) in head.iter_mut().enumerate() {
            *h = u32_at(bytes, k * 4);
        }
        let n = |k: usize| head[k] as usize;
        let sizes = [
            n(8) * LAYER,
            n(9) * CAMERA,
            n(10) * PICTURE_SIZE,
            n(11) * KEY,
            n(12) * 4,
            n(13),
            n(14) * SEGMENT,
            n(15) * CLOCK,
            (n(16) + 1) * 4,
            n(17) * 4,
            n(18) * 4,
        ];
        for (k, size) in sizes.iter().enumerate() {
            let at = head[at::LAYERS + k] as usize;
            if !at.is_multiple_of(8) || at.checked_add(*size).is_none_or(|end| end > bytes.len()) {
                return Err("a section of the scene is out of its buffer".into());
            }
        }
        Ok(SceneView { bytes, head })
    }

    /// The width of the frame in pixels.
    pub fn width(&self) -> u32 {
        self.head[2]
    }

    /// The height of the frame in pixels.
    pub fn height(&self) -> u32 {
        self.head[3]
    }

    /// Output frames: one more than the last.
    pub fn frames(&self) -> u32 {
        self.head[4]
    }

    /// The colour behind everything.
    pub fn background(&self) -> [f32; 3] {
        [5, 6, 7].map(|k| f32::from_bits(self.head[k]))
    }

    /// The number of layers.
    pub fn layers(&self) -> usize {
        self.head[8] as usize
    }

    /// The number of camera keys.
    pub fn camera_keys(&self) -> usize {
        self.head[9] as usize
    }

    /// The number of pictures.
    pub fn pictures(&self) -> usize {
        self.head[10] as usize
    }

    /// The number of words.
    pub fn words(&self) -> usize {
        self.head[12] as usize
    }

    /// The number of outlines.
    pub fn outlines(&self) -> u32 {
        self.head[16]
    }

    /// The number of clocks.
    pub fn clocks(&self) -> usize {
        self.head[15] as usize
    }

    /// Layer `i`, from the bottom.
    pub fn layer(&self, i: usize) -> LayerRef {
        let at = self.head[at::LAYERS] as usize + i * LAYER;
        let w = |k: usize| u32_at(self.bytes, at + 4 * k);
        LayerRef { start: w(0), stop: w(1), flags: w(2), extra: w(3), first: w(4), segments: w(5) }
    }

    /// Segment `i` of the scene.
    pub fn segment(&self, i: u32) -> SegmentRef {
        let at = self.head[at::SEGMENTS] as usize + i as usize * SEGMENT;
        let w = |k: usize| u32_at(self.bytes, at + 8 + 4 * k);
        SegmentRef {
            from: f64_at(self.bytes, at),
            kind: w(0),
            data: w(1),
            clock: w(2),
            rate: w(3),
            a: f64_at(self.bytes, at + 24),
            b: f64_at(self.bytes, at + 32),
        }
    }

    /// Clock `i`.
    pub fn clock(&self, i: u32) -> ClockRef {
        let at = self.head[at::CLOCKS] as usize + i as usize * CLOCK;
        ClockRef {
            parent: u32_at(self.bytes, at),
            rate: u32_at(self.bytes, at + 4),
            a: f64_at(self.bytes, at + 8),
            b: f64_at(self.bytes, at + 16),
        }
    }

    /// The word where outline `id` starts.
    pub fn outline(&self, id: u32) -> u32 {
        u32_at(self.bytes, self.head[at::OUTLINES] as usize + 4 * id as usize)
    }

    /// The word where rate table `k` starts.
    pub fn rate_table(&self, k: u32) -> u32 {
        u32_at(self.bytes, self.head[at::RATES] as usize + 4 * k as usize)
    }

    /// The layers that can show at frame `k`, as ranges of [`SceneView::indexed`], each from the
    /// bottom. The index is a tree over the blocks of [`BLOCK`] frames (node 1 is the root, and
    /// node `n` has the children `2n` and `2n + 1`; the leaves are the blocks). A layer is in the
    /// fewest nodes whose blocks are its blocks. So the layers of frame `k` are those of the leaf
    /// of its block and of each node above it: one range for each level of the tree.
    pub fn nodes(&self, k: u32) -> impl Iterator<Item = std::ops::Range<u32>> + '_ {
        let blocks = self.frames().div_ceil(BLOCK).max(1);
        let leaves = blocks.next_power_of_two();
        let list = 4 * leaves;
        let mut node = leaves + (k / BLOCK).min(blocks - 1);
        std::iter::from_fn(move || {
            if node == 0 {
                return None;
            }
            let at = self.head[at::INDEX] as usize + 8 * node as usize;
            let (first, count) = (u32_at(self.bytes, at), u32_at(self.bytes, at + 4));
            node >>= 1;
            Some(list + first..list + first + count)
        })
    }

    /// Word `i` of the index: a layer of a node ([`SceneView::nodes`]).
    pub fn indexed(&self, i: u32) -> usize {
        u32_at(self.bytes, self.head[at::INDEX] as usize + 4 * i as usize) as usize
    }

    /// Camera key `i`: the frame, the position, the scale and the ease.
    pub fn camera_key(&self, i: usize) -> [f64; 8] {
        let at = self.head[at::CAMERA] as usize + i * CAMERA;
        let mut out = [0.0; 8];
        for (k, x) in out.iter_mut().enumerate() {
            *x = f64_at(self.bytes, at + 8 * k);
        }
        out
    }

    /// Picture `i`.
    pub fn picture(&self, i: usize) -> PictureRef<'a> {
        let at = self.head[at::PICTURES] as usize + i * PICTURE_SIZE;
        let w = |k: usize| u32_at(self.bytes, at + 4 * k);
        let kind = match w(0) {
            2 => PictureKind::Jpeg,
            3 => PictureKind::Webp,
            4 => PictureKind::Gif,
            5 => PictureKind::Svg,
            _ => PictureKind::Png,
        };
        let start = self.head[at::BYTES] as usize + w(3) as usize;
        PictureRef {
            kind,
            width: w(1),
            height: w(2),
            bytes: &self.bytes[start..start + w(4) as usize],
            at: start,
        }
    }

    /// Key `i` of the scene.
    pub fn key(&self, i: u32) -> KeyRef {
        let at = self.head[at::KEYS] as usize + i as usize * KEY;
        KeyRef {
            time: f64_at(self.bytes, at),
            value: u32_at(self.bytes, at + 8),
            hold: u32_at(self.bytes, at + 12) != 0,
        }
    }

    /// The bytes of the words section: the outlines, the data of the segments and the values of
    /// the keys, `u32` little-endian.
    pub fn words_bytes(&self) -> &'a [u8] {
        let at = self.head[at::WORDS] as usize;
        &self.bytes[at..at + 4 * self.words()]
    }

    /// Word `i` of the words section.
    pub fn word(&self, i: u32) -> u32 {
        u32_at(self.bytes, self.head[at::WORDS] as usize + 4 * i as usize)
    }

    /// Word `i` of the words section, as a number.
    pub fn float(&self, i: u32) -> f32 {
        f32::from_bits(self.word(i))
    }

    /// The tracks of the `raw` segment whose data starts at word `data`: its flags, and its
    /// tracks by [`slot`].
    pub fn tracks(&self, data: u32) -> (u32, [TrackRef; TRACKS]) {
        let tracks = std::array::from_fn(|k| TrackRef {
            first: self.word(data + 1 + 2 * k as u32),
            count: self.word(data + 2 + 2 * k as u32),
        });
        (self.word(data), tracks)
    }

    /// The number of words of the outline that starts at word `at`.
    pub fn outline_words(&self, at: u32) -> u32 {
        let paths = self.word(at);
        let mut k = at + 1;
        for _ in 0..paths {
            let points = self.word(k);
            k += 2 + 2 * points;
        }
        k - at
    }
}
