//! The binary form of a scene: one little-endian buffer that the engine writes
//! ([`Scene::to_bytes`]) and the sampler reads in place ([`SceneView`]). No JSON at any step.
//!
//! The buffer has a header, then sections, each at an offset that is a multiple of 8:
//!
//! | Section | Record |
//! | --- | --- |
//! | header | 32 `u32`: the magic `AULS`, the width and height, the length (`f64`, two words), the background (3 `f32`), the counts of layers, ambient motion keys, pictures, words, segments, clocks, outlines, index words and rate tables, the first segment of the camera frame and the number of its segments (0 for a camera that stays at the full picture), the same two for the small frame of the zoomed camera, the seconds of the fade at the end (`f64`, two words, 0 for no fade), then the offset of each section |
//! | layers | 36 bytes each: `start` and `stop` (`f64`), then 5 `u32`: the flags ([`FIXED_IN_FRAME`], [`PICTURE`], `ZOOMED_MEMBER`, `ZOOMED_DISPLAY`, [`LIGHT`], [`FOCUS`], [`LOOP`]), the cap and join (`cap + (join << 8)`), the picture or the clock of the loop, the first segment, the number of segments, and the loop layer that it is in ([`NO_LOOP`] for none) |
//! | ambient motion | 8 `f64` each: the time, the position (x, y), the scale, the ease (`x1`, `y1`, `x2`, `y2`) |
//! | pictures | 56 bytes each: the width and the height (`u32`), the SHA-256 of the file (32 bytes), and the largest scale across and down at which the picture shows ([`PictureRef::reach`], 2 `f64`). The file is not in the scene |
//! | words | `u32` or `f32`: the outlines, the rate tables and the data of the segments |
//! | segments | the segments of the layers, then those of the camera frame, then those of the small frame of the zoomed camera. 40 bytes each: `from` (`f64`), the kind ([`kind`]), the word where its data starts, the clock, the rate, `a` and `b` (`f64`) |
//! | clocks | 24 bytes each: the parent (`TIME` for the time), the rate (`RATE_LOOP` for the clock of a loop), `a` and `b` (`f64`) |
//! | outlines | `u32`: the word where each outline starts, then the end of the last |
//! | index | a tree over the seconds of the scene (`SceneView::nodes`): for each node, the first place and the count of its layers in the list after the nodes; then the list of layers |
//! | rates | `u32`: the word where each rate table starts ([`aula_mobject::rate::TABLE`] `f32`) |
//!
//! Each time is in seconds from the start of the chapter.
//!
//! An outline is the number of paths, then for each path the number of points and 1 when it is
//! closed, then the points (x, y in `f32`, relative to the first point of the outline): the
//! start, then the two handles and the end of each cubic.
//!
//! The data of a segment ([`crate::scene::SegmentKind`]), in words; a paint is 9 `f32`
//! ([`crate::scene::Paint`]) and a placed outline is the outline and the place of its first
//! point (x, y):
//!
//! | Kind | Data |
//! | --- | --- |
//! | [`kind::HOLD`] | the placed outline, the paint |
//! | [`kind::TRANSFORM`] | the outline, the centre (x, y), then for each end the position (x, y), the scale (x, y) and the angle, then the paint of each end |
//! | [`kind::MORPH`] | the placed outline of each end, the angle of the arc, the paint of each end |
//! | [`kind::PARTIAL`] | the placed outline, the window (`window`) and its width (`f32`), the paint |
//! | [`kind::BORDER_FILL`] | the placed outline, the paint of the border, the paint at the end |
//! | [`kind::ALONG`] | the placed outline, the placed route, the centre (x, y), the paint |
//! | [`kind::KEYS`] | the number of keys, then for each key (15 words) its progress (`f64`, two words), 1 for a step, the placed outline and the paint |
//! | `kind::VIEW_HOLD` | the view |
//! | `kind::VIEW_MOVE` | the view of each end |
//! | `kind::VIEW_KEYS` | the number of keys, then for each key (6 words) its progress (`f64`, two words) and the view |
//!
//! The last three are the segments of the camera frame and of the small frame of the zoomed camera
//! ([`crate::scene::ViewSegment`]). A view is the centre (x, y), the width and the height, 4 `f32` in the pixels of the full picture
//! ([`crate::scene::View`]).
//!
//! The segments of a picture layer are those of the rectangle of the picture
//! ([`crate::scene::PictureLayer`]), and
//! those of a loop layer place the layers that are in it ([`crate::scene::LoopLayer`]). In a layer
//! of a loop, `from` is a part of a round.

use crate::sample::picture_reach;
use crate::scene::{
    AmbientMotionKey, Content, Layer, OutlinePlace, Paint, Picture, Placed, RateClock, Scene,
    Segment, SegmentKind, Space, Timing, View, ViewKind, ViewSegment,
};
use aula_mobject::camera_effect::CameraEffect;
use aula_mobject::declare::Window;
use aula_timing::FPS;

const MAGIC: u32 = u32::from_le_bytes(*b"AULS");
const HEADER_WORDS: usize = 32;
const HEADER: usize = HEADER_WORDS * 4;
const LAYER: usize = 2 * 8 + 5 * 4;
const AMBIENT_MOTION: usize = 8 * 8;
/// The bytes of a picture before its largest scale.
const REACH: usize = 2 * 4 + 32;
const PICTURE_SIZE: usize = REACH + 2 * 8;
/// The words of a key of a `keys` segment.
const KEY: u32 = 15;
/// The words of a key of a `view-keys` segment.
const VIEW_KEY: u32 = 6;
const SEGMENT: usize = 40;
const CLOCK: usize = 24;
/// The parent of a clock that follows the time.
pub(crate) const TIME: u32 = crate::scene::TIME;

/// A layer flag: a layer in screen space ([`Space::Screen`]).
pub const FIXED_IN_FRAME: u32 = 1;
/// A layer flag: a picture layer.
pub const PICTURE: u32 = 2;
/// A layer flag: a member of the zoomed display ([`Space::ZoomedMember`]).
const ZOOMED_MEMBER: u32 = 4;
/// A layer flag: the zoomed display ([`Space::ZoomedDisplay`]).
const ZOOMED_DISPLAY: u32 = 8;
/// A layer flag: an area of the light of the camera ([`crate::scene::AreaLayer`]).
const LIGHT: u32 = 16;
/// A layer flag: an area of the focus of the camera.
const FOCUS: u32 = 64;
/// A layer flag: a loop layer, which draws nothing and places the layers that are in it.
pub const LOOP: u32 = 32;
/// The loop layer of a layer that is in no loop.
pub(crate) const NO_LOOP: u32 = u32::MAX;
/// The kinds of the segments.
pub mod kind {
    /// One placed outline and one paint.
    pub const HOLD: u32 = 0;
    /// One outline, moved, scaled and turned.
    pub const TRANSFORM: u32 = 1;
    /// Two outlines with the same paths and points.
    pub const MORPH: u32 = 2;
    /// The key shapes of a leaf that code changes.
    pub const KEYS: u32 = 3;
    /// A part of one outline.
    pub const PARTIAL: u32 = 4;
    /// A border, then the fill.
    pub const BORDER_FILL: u32 = 5;
    /// One outline along a route.
    pub const ALONG: u32 = 6;
    /// A view stays.
    pub(crate) const VIEW_HOLD: u32 = 7;
    /// It goes from one view to another one.
    pub(crate) const VIEW_MOVE: u32 = 8;
    /// The keys of a view that code moves.
    pub(crate) const VIEW_KEYS: u32 = 9;

    /// The word of the paint at the start in the data of a segment of kind `kind` (of a
    /// `BORDER_FILL` segment, the paint of the border); an animation has the paint at its end
    /// after it. Of a `KEYS` segment, the paint of its first key.
    pub const fn paint_at(kind: u32) -> Option<u32> {
        match kind {
            HOLD | BORDER_FILL => Some(3),
            TRANSFORM => Some(13),
            MORPH | KEYS => Some(7),
            PARTIAL => Some(5),
            ALONG => Some(8),
            _ => None,
        }
    }
}

/// The windows of a `partial` segment ([`aula_mobject::declare::Window`]).
pub(crate) mod window {
    /// The part 0 to `u`.
    pub const CREATE: u32 = 0;
    /// The part 0 to 1 − `u`.
    pub const UNCREATE: u32 = 1;
    /// A part of a fixed width that moves.
    pub const FLASH: u32 = 2;
}

fn align(n: usize) -> usize {
    n.div_ceil(8) * 8
}

/// The writer of the sections of words and segments. The section of words starts with the
/// words of the outline pool (`base` of them), which the writer does not copy: `words` follows
/// them.
#[derive(Default)]
struct Writer {
    base: u32,
    words: Vec<u32>,
    segments: Vec<u8>,
    segment_count: u32,
}

impl Writer {
    /// The index of the next word of the section of words.
    fn at(&self) -> u32 {
        self.base + self.words.len() as u32
    }

    /// Writes a segment record.
    fn segment(&mut self, from: f64, kind: u32, data: u32, timing: Option<Timing>) {
        let t = timing.unwrap_or(Timing { clock: 0, a: 0.0, b: 0.0, rate: 0 });
        self.segments.extend(from.to_le_bytes());
        for x in [kind, data, t.clock, t.rate] {
            self.segments.extend(x.to_le_bytes());
        }
        self.segments.extend(t.a.to_le_bytes());
        self.segments.extend(t.b.to_le_bytes());
        self.segment_count += 1;
    }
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

fn place(p: &OutlinePlace, out: &mut Vec<u32>) {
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
    pub(crate) seconds: f64,
    pub(crate) end_fade: f64,
    pub(crate) background: [f32; 3],
}

/// The pools of a scene: its outlines (their words, and where each starts and the end of the
/// last), its clocks and its rate tables.
pub(crate) struct Pools<'a> {
    pub(crate) outline_words: &'a [u32],
    pub(crate) outline_starts: &'a [u32],
    pub(crate) clocks: &'a [RateClock],
    pub(crate) rates: &'a [Vec<f32>],
}

impl Scene {
    /// The scene as one little-endian buffer ([the module](self)).
    pub fn to_bytes(&self) -> Vec<u8> {
        let head = Head {
            width: self.width,
            height: self.height,
            seconds: self.seconds,
            end_fade: self.end_fade,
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
        let mut bytes = bytes_of(
            &head,
            &self.ambient_motion,
            [&self.camera_frame, &self.zoomed_frame],
            self.layers.iter(),
            &pools,
            &self.pictures,
        );
        save_reach(&mut bytes);
        bytes
    }
}

/// Writes segment `s` of a shape layer.
fn segment(w: &mut Writer, s: &Segment) {
    let at = w.at();
    match &s.kind {
        SegmentKind::Hold { outline, paint } => {
            placed(outline, &mut w.words);
            floats(paint, &mut w.words);
            w.segment(s.from, kind::HOLD, at, None);
        }
        SegmentKind::Transform { outline, centre, ends, paint, timing } => {
            w.words.push(*outline);
            floats(centre, &mut w.words);
            ends.iter().for_each(|p| place(p, &mut w.words));
            paints(paint, &mut w.words);
            w.segment(s.from, kind::TRANSFORM, at, Some(*timing));
        }
        SegmentKind::Morph { ends, arc, paint, timing } => {
            ends.iter().for_each(|p| placed(p, &mut w.words));
            float(arc, &mut w.words);
            paints(paint, &mut w.words);
            w.segment(s.from, kind::MORPH, at, Some(*timing));
        }
        SegmentKind::Partial { outline, window, paint, timing } => {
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
        SegmentKind::BorderFill { outline, paint, timing } => {
            placed(outline, &mut w.words);
            paints(paint, &mut w.words);
            w.segment(s.from, kind::BORDER_FILL, at, Some(*timing));
        }
        SegmentKind::Along { outline, route, centre, paint, timing } => {
            placed(outline, &mut w.words);
            placed(route, &mut w.words);
            floats(centre, &mut w.words);
            floats(paint, &mut w.words);
            w.segment(s.from, kind::ALONG, at, Some(*timing));
        }
        SegmentKind::Keys { keys, timing } => {
            w.words.push(keys.len() as u32);
            for key in keys {
                let at = key.at.to_bits();
                w.words.extend([at as u32, (at >> 32) as u32, u32::from(key.step)]);
                placed(&key.outline, &mut w.words);
                floats(&key.paint, &mut w.words);
            }
            w.segment(s.from, kind::KEYS, at, Some(*timing));
        }
    }
}

/// Writes segment `s` of a view.
fn view_segment(w: &mut Writer, s: &ViewSegment) {
    let at = w.at();
    let view = |v: &View, out: &mut Vec<u32>| {
        floats(&v.centre, out);
        float(&v.width, out);
        float(&v.height, out);
    };
    match &s.kind {
        ViewKind::Hold(v) => {
            view(v, &mut w.words);
            w.segment(s.from, kind::VIEW_HOLD, at, None);
        }
        ViewKind::Move { ends, timing } => {
            ends.iter().for_each(|v| view(v, &mut w.words));
            w.segment(s.from, kind::VIEW_MOVE, at, Some(*timing));
        }
        ViewKind::Keys { keys, timing } => {
            w.words.push(keys.len() as u32);
            for key in keys {
                let at = key.at.to_bits();
                w.words.extend([at as u32, (at >> 32) as u32]);
                view(&key.view, &mut w.words);
            }
            w.segment(s.from, kind::VIEW_KEYS, at, Some(*timing));
        }
    }
}

/// Appends the segments and the data of `layer` to `out`, with no outline and no index.
pub(crate) fn layer_bytes(layer: &Layer, out: &mut Vec<u8>) {
    let mut w = Writer::default();
    content(&mut w, &layer.content);
    out.extend(&w.segments);
    out.extend(w.words.iter().flat_map(|x| x.to_le_bytes()));
}

/// Writes the segments of a layer; its flags, and its cap and join, its picture or its clock.
fn content(w: &mut Writer, content: &Content) -> (u32, u32) {
    for seg in content.segments() {
        segment(w, seg);
    }
    match content {
        Content::Shape(s) => (0, u32::from(s.cap) | u32::from(s.join) << 8),
        Content::Picture(p) => (PICTURE, p.picture),
        Content::Loop(l) => (LOOP, l.clock),
        Content::Area(area) => match area.effect {
            CameraEffect::Light => (LIGHT, 0),
            CameraEffect::Focus => (FOCUS, 0),
        },
    }
}

/// The buffer of a scene with `head`, `ambient_motion`, the camera frame and the small frame of the zoomed camera, the layers, the `pools` and the `pictures` ([the module](self)).
pub(crate) fn bytes_of(
    head: &Head,
    ambient_motion_keys: &[AmbientMotionKey],
    views: [&[ViewSegment]; 2],
    all: impl Iterator<Item = impl std::borrow::Borrow<Layer>>,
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
    // The layers of each node of the tree over the seconds ([`SceneView::nodes`]).
    let leaves = (head.seconds.ceil() as usize).max(1).next_power_of_two();
    let mut in_node: Vec<Vec<u32>> = vec![Vec::new(); 2 * leaves];
    for layer in all {
        let layer: &Layer = layer.borrow();
        let first = w.segment_count;
        let (flags, extra) = content(&mut w, &layer.content);
        let flags = flags
            | match layer.space {
                Space::World => 0,
                Space::ZoomedMember => ZOOMED_MEMBER,
                Space::ZoomedDisplay => ZOOMED_DISPLAY,
                Space::Screen => FIXED_IN_FRAME,
            };
        let parent = layer.parent.unwrap_or(NO_LOOP);
        layers.extend(layer.start.to_le_bytes());
        layers.extend(layer.stop.to_le_bytes());
        for x in [flags, extra, first, w.segment_count - first, parent] {
            layers.extend(x.to_le_bytes());
        }
        if layer.stop > layer.start {
            // The fewest nodes whose seconds are the seconds of the layer: at most two on each
            // level, so the index grows with the layers, not with their length.
            let (mut l, mut r) =
                (leaves + layer.start as usize, leaves + (layer.stop.ceil() as usize).min(leaves));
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
    let [camera, zoomed] = views.map(|segments| {
        let first = w.segment_count;
        segments.iter().for_each(|s| view_segment(&mut w, s));
        [first, segments.len() as u32]
    });
    let mut index: Vec<u32> = Vec::with_capacity(4 * leaves);
    let mut list: Vec<u32> = Vec::new();
    for ids in &in_node {
        index.extend([list.len() as u32, ids.len() as u32]);
        list.extend(ids);
    }
    index.extend(list);
    let mut ambient_motion: Vec<u8> =
        Vec::with_capacity(ambient_motion_keys.len() * AMBIENT_MOTION);
    for k in ambient_motion_keys {
        let xs = [k.at, k.position[0], k.position[1], k.scale];
        for x in xs.iter().chain(&k.ease) {
            ambient_motion.extend(x.to_le_bytes());
        }
    }
    let mut pictures: Vec<u8> = Vec::with_capacity(pictures_of.len() * PICTURE_SIZE);
    for p in pictures_of {
        pictures.extend(p.file.width.to_le_bytes());
        pictures.extend(p.file.height.to_le_bytes());
        pictures.extend(p.hash);
        // The largest scale: `save_reach` writes it when the scene is complete.
        pictures.extend([0; PICTURE_SIZE - REACH]);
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
    let sections: [&[Piece<'_>]; 9] = [
        &[Piece::Bytes(&layers)],
        &[Piece::Bytes(&ambient_motion)],
        &[Piece::Bytes(&pictures)],
        &words,
        &[Piece::Bytes(&w.segments)],
        &[Piece::Bytes(&clocks)],
        &[Piece::Words(pools.outline_starts)],
        &[Piece::Words(&index)],
        &[Piece::Bytes(&rates)],
    ];
    let mut offsets = [0u32; 9];
    let mut at = HEADER;
    for (k, section) in sections.iter().enumerate() {
        at = align(at);
        offsets[k] = at as u32;
        at += section.iter().map(Piece::len).sum::<usize>();
    }
    let header = [
        MAGIC,
        head.width,
        head.height,
        head.seconds.to_bits() as u32,
        (head.seconds.to_bits() >> 32) as u32,
        head.background[0].to_bits(),
        head.background[1].to_bits(),
        head.background[2].to_bits(),
        count,
        ambient_motion_keys.len() as u32,
        pictures_of.len() as u32,
        w.at(),
        w.segment_count,
        pools.clocks.len() as u32,
        pools.outline_starts.len().saturating_sub(1) as u32,
        index.len() as u32,
        pools.rates.len() as u32,
        camera[0],
        camera[1],
        zoomed[0],
        zoomed[1],
        head.end_fade.to_bits() as u32,
        (head.end_fade.to_bits() >> 32) as u32,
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

/// A key of a `keys` segment, read in place.
#[derive(Clone, Copy, Debug)]
pub struct KeyRef {
    /// The progress of the segment.
    pub at: f64,
    /// The shape changes in one step after it.
    pub step: bool,
    /// The word of its placed outline.
    pub outline: u32,
    /// The word of its paint.
    pub paint: u32,
}

/// A layer, read in place.
#[derive(Clone, Copy, Debug)]
pub struct LayerRef {
    /// It shows from this time.
    pub start: f64,
    /// It shows to just before this time.
    pub stop: f64,
    /// [`FIXED_IN_FRAME`], [`PICTURE`], `ZOOMED_MEMBER`, `ZOOMED_DISPLAY`, [`LIGHT`], [`FOCUS`] and [`LOOP`].
    pub flags: u32,
    /// The cap and the join of a shape (`cap | join << 8`), the picture of a picture layer, or the
    /// clock of a loop layer.
    pub(crate) extra: u32,
    /// Its first segment.
    pub first: u32,
    /// Its number of segments.
    pub segments: u32,
    /// The loop layer that it is in, or [`NO_LOOP`].
    pub(crate) parent: u32,
}

impl LayerRef {
    /// Where it is.
    pub(crate) fn space(&self) -> Space {
        match self.flags {
            flags if flags & FIXED_IN_FRAME != 0 => Space::Screen,
            flags if flags & ZOOMED_DISPLAY != 0 => Space::ZoomedDisplay,
            flags if flags & ZOOMED_MEMBER != 0 => Space::ZoomedMember,
            _ => Space::World,
        }
    }

    /// The effect of the camera that it is an area of; none for a layer that draws an object.
    pub(crate) fn effect(&self) -> Option<CameraEffect> {
        match self.flags {
            flags if flags & LIGHT != 0 => Some(CameraEffect::Light),
            flags if flags & FOCUS != 0 => Some(CameraEffect::Focus),
            _ => None,
        }
    }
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
    pub(crate) clock: u32,
    /// The rate of an animation.
    pub(crate) rate: u32,
    /// The factor of the clock.
    pub(crate) a: f64,
    /// The offset of the clock.
    pub(crate) b: f64,
}

/// A clock, read in place.
#[derive(Clone, Copy, Debug)]
pub(crate) struct ClockRef {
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
    /// The size in pixels.
    pub width: u32,
    /// The size in pixels.
    pub height: u32,
    /// The SHA-256 of the file.
    pub hash: &'a [u8; 32],
    /// The largest scale across and down at which the picture shows in the scene, with the ambient motion: it is never shown larger
    /// than `width × reach[0]` by `height × reach[1]` pixels of the frame. Zeros for a picture that never shows.
    pub(crate) reach: [f64; 2],
}

impl PictureRef<'_> {
    /// The name of the file: its SHA-256 in lowercase hexadecimal.
    pub fn name(&self) -> String {
        hex(self.hash)
    }
}

/// `bytes` in lowercase hexadecimal.
pub(crate) fn hex(bytes: &[u8]) -> String {
    bytes.iter().map(|byte| format!("{byte:02x}")).collect()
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

/// Finds the largest scale of each picture of the scene `bytes`, and writes it in them.
pub(crate) fn save_reach(bytes: &mut [u8]) {
    let head = header_of(bytes);
    let reach = picture_reach(&SceneView { bytes, head });
    for (i, most) in reach.iter().enumerate() {
        let at = head[at::PICTURES] as usize + i * PICTURE_SIZE + REACH;
        bytes[at..at + 8].copy_from_slice(&most[0].to_le_bytes());
        bytes[at + 8..at + 16].copy_from_slice(&most[1].to_le_bytes());
    }
}

/// The words of the header.
fn header_of(bytes: &[u8]) -> [u32; HEADER_WORDS] {
    std::array::from_fn(|k| u32_at(bytes, k * 4))
}

/// The places in the header of the offsets of the sections.
mod at {
    pub(super) const LAYERS: usize = 23;
    pub(super) const AMBIENT_MOTION: usize = 24;
    pub(super) const PICTURES: usize = 25;
    pub(super) const WORDS: usize = 26;
    pub(super) const SEGMENTS: usize = 27;
    pub(super) const CLOCKS: usize = 28;
    pub(super) const OUTLINES: usize = 29;
    pub(super) const INDEX: usize = 30;
    pub(super) const RATES: usize = 31;
}

impl<'a> SceneView<'a> {
    /// A view of `bytes`, or why it is not a scene of this build.
    pub fn new(bytes: &'a [u8]) -> Result<SceneView<'a>, String> {
        if bytes.len() < HEADER {
            return Err("the scene is shorter than its header".into());
        }
        if u32_at(bytes, 0) != MAGIC {
            return Err("the bytes are not an aula scene".into());
        }
        let head = header_of(bytes);
        let n = |k: usize| head[k] as usize;
        let sizes = [
            n(8) * LAYER,
            n(9) * AMBIENT_MOTION,
            n(10) * PICTURE_SIZE,
            n(11) * 4,
            n(12) * SEGMENT,
            n(13) * CLOCK,
            (n(14) + 1) * 4,
            n(15) * 4,
            n(16) * 4,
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
        self.head[1]
    }

    /// The height of the frame in pixels.
    pub fn height(&self) -> u32 {
        self.head[2]
    }

    /// The length in seconds.
    pub fn seconds(&self) -> f64 {
        f64_at(self.bytes, 3 * 4)
    }

    /// The number of its frames in the export and in a still, at [`FPS`].
    pub fn frames(&self) -> usize {
        (self.seconds() * FPS).round() as usize
    }

    /// The seconds of the fade of world space at the end; 0: no fade.
    pub(crate) fn end_fade(&self) -> f64 {
        f64_at(self.bytes, 21 * 4)
    }

    /// The colour behind everything.
    pub fn background(&self) -> [f32; 3] {
        [5, 6, 7].map(|k| f32::from_bits(self.head[k]))
    }

    /// The number of layers.
    pub fn layers(&self) -> usize {
        self.head[8] as usize
    }

    /// The number of ambient motion keys.
    pub(crate) fn ambient_motion_keys(&self) -> usize {
        self.head[9] as usize
    }

    /// The number of pictures.
    pub fn pictures(&self) -> usize {
        self.head[10] as usize
    }

    /// The number of words.
    pub(crate) fn words(&self) -> usize {
        self.head[11] as usize
    }

    /// The number of outlines.
    pub(crate) fn outlines(&self) -> u32 {
        self.head[14]
    }

    /// The number of clocks.
    pub(crate) fn clocks(&self) -> usize {
        self.head[13] as usize
    }

    /// Layer `i`, from the bottom.
    pub fn layer(&self, i: usize) -> LayerRef {
        let at = self.head[at::LAYERS] as usize + i * LAYER;
        let w = |k: usize| u32_at(self.bytes, at + 16 + 4 * k);
        LayerRef {
            start: f64_at(self.bytes, at),
            stop: f64_at(self.bytes, at + 8),
            flags: w(0),
            extra: w(1),
            first: w(2),
            segments: w(3),
            parent: w(4),
        }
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

    /// The segments of the camera frame: the first one, and their number.
    pub(crate) fn camera_frame(&self) -> (u32, u32) {
        (self.head[17], self.head[18])
    }

    /// True when the scene has a zoomed display.
    pub(crate) fn zoomed_displays(&self) -> bool {
        (0..self.layers()).any(|i| self.layer(i).space() == Space::ZoomedDisplay)
    }

    /// The segments of the small frame of the zoomed camera: the first one, and their number.
    pub(crate) fn zoomed_frame(&self) -> (u32, u32) {
        (self.head[19], self.head[20])
    }

    /// Clock `i`.
    pub(crate) fn clock(&self, i: u32) -> ClockRef {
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
    pub(crate) fn rate_table(&self, k: u32) -> u32 {
        u32_at(self.bytes, self.head[at::RATES] as usize + 4 * k as usize)
    }

    /// The layers that can show at the time `t`, as ranges of [`SceneView::indexed`], each from the
    /// bottom. The index is a tree over the seconds of the scene (node 1 is the root, and
    /// node `n` has the children `2n` and `2n + 1`; leaf `k` is the time from `k` to `k + 1`). A
    /// layer is in the fewest nodes whose seconds are its seconds. So the layers of a time are those
    /// of the leaf of its second and of each node above it: one range for each level of the tree.
    pub(crate) fn nodes(&self, t: f64) -> impl Iterator<Item = std::ops::Range<u32>> + '_ {
        let seconds = (self.seconds().ceil() as u32).max(1);
        let leaves = seconds.next_power_of_two();
        let list = 4 * leaves;
        let mut node = leaves + (t as u32).min(seconds - 1);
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
    pub(crate) fn indexed(&self, i: u32) -> usize {
        u32_at(self.bytes, self.head[at::INDEX] as usize + 4 * i as usize) as usize
    }

    /// Ambient motion key `i`: the time, the position, the scale and the ease.
    pub(crate) fn ambient_motion_key(&self, i: usize) -> [f64; 8] {
        let at = self.head[at::AMBIENT_MOTION] as usize + i * AMBIENT_MOTION;
        let mut out = [0.0; 8];
        for (k, x) in out.iter_mut().enumerate() {
            *x = f64_at(self.bytes, at + 8 * k);
        }
        out
    }

    /// Picture `i`.
    pub fn picture(&self, i: usize) -> PictureRef<'a> {
        let at = self.head[at::PICTURES] as usize + i * PICTURE_SIZE;
        PictureRef {
            width: u32_at(self.bytes, at),
            height: u32_at(self.bytes, at + 4),
            hash: self.bytes[at + 8..at + REACH].try_into().expect("32 bytes"),
            reach: [REACH, REACH + 8].map(|k| f64_at(self.bytes, at + k)),
        }
    }

    /// The bytes of the words section: the outlines, the rate tables and the data of the
    /// segments, `u32` little-endian.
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

    /// Key `k` of the `keys` segment whose data starts at word `data`.
    pub fn key(&self, data: u32, k: u32) -> KeyRef {
        let first = data + 1 + KEY * k;
        KeyRef {
            at: f64_at(self.bytes, self.head[at::WORDS] as usize + 4 * first as usize),
            step: self.word(first + 2) != 0,
            outline: first + 3,
            paint: first + 6,
        }
    }

    /// Key `k` of the `view-keys` segment whose data starts at word `data`: its progress, and the word
    /// of its view.
    pub(crate) fn view_key(&self, data: u32, k: u32) -> (f64, u32) {
        let first = data + 1 + VIEW_KEY * k;
        (f64_at(self.bytes, self.head[at::WORDS] as usize + 4 * first as usize), first + 2)
    }

    /// The number of words of the outline that starts at word `at`.
    pub(crate) fn outline_words(&self, at: u32) -> u32 {
        let paths = self.word(at);
        let mut k = at + 1;
        for _ in 0..paths {
            let points = self.word(k);
            k += 2 + 2 * points;
        }
        k - at
    }
}
