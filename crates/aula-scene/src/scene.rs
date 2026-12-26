//! The scene of a chapter: typed Rust structs that the recording becomes
//! ([`Recording::scene`]), and that [`Scene::to_bytes`] writes as one flat buffer.
//!
//! The scene is in the pixels of the engine's frame (854 × 480, y down). It has:
//!
//! - its length in output frames, and the colour of the frame behind everything;
//! - the camera keys (each eases to the next with the ease of its key), which move each layer
//!   that is not chrome;
//! - the layers, from bottom to top. A layer is one leaf on screen: it shows from its frame
//!   `start` to the frame before `stop`. A layer has its segments in time order ([`Segment`]). A
//!   loop layer draws nothing: it places the layers that are in it ([`LoopLayer`]). A picture
//!   layer has the segments of the rectangle of the picture: the picture is on its
//!   corners, with the opacity of its fill;
//! - the outline pool ([`Scene::outlines`]): each outline of the chapter one time;
//! - the clocks ([`Clock`]) and the tables of the rates that are not built in;
//! - the pictures: the size and the hash of each file (PNG, JPEG, WebP, GIF or SVG), one time
//!   each. The files are not in the bytes of the scene: who draws it gets them by their hash.
//!
//! **Segments.** A segment draws its layer after its time `from`, up to the `from` of the next
//! one (the first one also before its `from`). Its kind says what it stores, and what the sampler
//! computes ([`Kind`]):
//!
//! - `hold`: one outline and one paint;
//! - `transform`: one outline, its place (position, scale, turn) and its paint at the two ends;
//! - `morph`: two outlines with the same paths and points, and the paint at the two ends: each
//!   point goes on a line (or on an arc) from one to the other. Between the two, a path is closed
//!   when it is closed in both;
//! - `partial`: one outline, a window on its curves (`Create`, `Uncreate`, `Write`,
//!   `ShowPassingFlash`) and one paint: the sampler draws the part of the outline in the window;
//! - `border-fill`: one outline, the paint of its border and the paint at the end
//!   (`DrawBorderThenFill`);
//! - `along`: one outline and a route: the outline moves with its centre on the route
//!   (`MoveAlongPath`);
//! - `raw`: the looks that the recorder observed, as tracks of keys. Only a leaf that code
//!   changes with no description (an updater, `alwaysRedraw`, an animation that JS drives, or a
//!   second writer of a declared leaf) has this kind.
//!
//! A segment of an animation (the animation declared it, [`aula_mobject::declare`]) has a clock and
//! the lag of its leaf: its progress `u` at a time is `rate(clamp(a × clock − b))`.
//!
//! **Tracks** (`raw`). Each property is a track of keys. A key has a time in output frames (not
//! always whole), and a value. A key holds its value until the next key, or goes in a straight
//! line to it (`hold` false). Before the first key a track has the first value, and after the
//! last key the last value. The keys follow the rules of `keys.rs`: the retime of a move, one key
//! for each output frame at most (#565), and no linear key that the line between its neighbours
//! gives within a small error (#560).
//!
//! **Outlines.** An outline is stored one time for the whole chapter, relative to its first
//! point, and a segment keeps the place of that point ([`Placed`]). So equal dots, or a letter
//! that shows many times, are one outline.

use std::borrow::Cow;
use std::collections::HashMap;
use std::rc::Rc;

use aula_mobject::declare::Window;
use aula_mobject::declare::{Kind as Declared, Segment as DeclaredSegment};
use aula_mobject::rate::Rate;
use aula_mobject::{ImageFile, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use sha2::{Digest, Sha256};

use crate::keys::{
    COLOR_ERROR, Encoding, Keying, OPACITY_ERROR, POINT_ERROR, Row, SCALE_ERROR,
    Timing as KeyTiming, fit, r2, r3, r4,
};
use crate::record::{Bez, Change, Decl, Look, Recording, Span, bez_paths, cap, join, px};

/// One key of a track: its time in output frames, whether it holds, and its value.
#[derive(Clone, Debug, PartialEq)]
pub struct Key<T> {
    /// The time, in output frames.
    pub time: f64,
    /// The value holds until the next key; else it goes in a straight line to it.
    pub hold: bool,
    /// The value.
    pub value: T,
}

/// The keys of one property, in time order. A track has at least one key.
pub type Track<T> = Vec<Key<T>>;

/// One path of an outline, in pixels: the start point, then three points (two handles and the
/// end) for each cubic. A closed path ends with the cubic back to its start.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Path {
    /// Whether the path is closed.
    pub closed: bool,
    /// The start, then the handles and the end of each cubic.
    pub points: Vec<[f32; 2]>,
}

/// The paths of a shape: a fill fills them all with the non-zero rule, and a stroke strokes each.
pub type Outline = Vec<Path>;

/// An outline of the pool ([`Scene::outlines`]), and the place of its first point: the outline
/// is relative to its first point.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Placed {
    /// The outline in [`Scene::outlines`].
    pub outline: u32,
    /// Where its first point is, in pixels.
    pub at: [f32; 2],
}

/// The fill and the stroke of a segment at one time: the fill red, green, blue and opacity,
/// then the stroke red, green, blue, opacity and width (in the pixels of the frame). A fill
/// draws when its opacity is above 0, and a stroke when its opacity and its width are.
pub type Paint = [f32; 9];

/// The colour and the opacity of a fill or a stroke, as tracks.
#[derive(Clone, Debug, PartialEq)]
pub struct PaintTrack {
    /// Red, green and blue, 0 to 1.
    pub color: Track<[f32; 3]>,
    /// 0 to 1.
    pub opacity: Track<f32>,
}

/// A stroke as tracks: its paint and its width, in the pixels of the layer.
#[derive(Clone, Debug, PartialEq)]
pub struct StrokeTrack {
    /// The colour and the opacity.
    pub paint: PaintTrack,
    /// The width, in the pixels of the layer (before its scale).
    pub width: Track<f32>,
}

/// The ends of the lines of a stroke: 1 butt, 2 round, 3 square.
pub type Cap = u8;
/// The joins of the lines of a stroke: 1 miter (limit 10), 2 round, 3 bevel.
pub type Join = u8;

/// Where a raw shape is between its outlines: outline `k`, and the share `w` (0 to 1) of the way
/// to outline `k + 1`. The value `k + w` interpolates as one number.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Morph {
    /// The outline.
    pub k: u32,
    /// The share of the way to the next outline, 0 to 1.
    pub w: f32,
}

impl Morph {
    /// `k + w`.
    pub fn value(self) -> f64 {
        f64::from(self.k) + f64::from(self.w)
    }
}

/// The progress of a segment of an animation: `u = rate(clamp(a × clock − b))`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timing {
    /// The clock, in [`Scene::clocks`].
    pub clock: u32,
    /// The factor of the clock.
    pub a: f64,
    /// The offset.
    pub b: f64,
    /// The rate ([`RATE_TABLE`]).
    pub rate: u32,
}

/// A rate of a scene that has this bit is the table of that number in [`Scene::rates`]; else it
/// is a built-in rate ([`aula_mobject::rate::Named::id`]).
pub const RATE_TABLE: u32 = 1 << 31;

/// The rate of the clock of a loop: the value of the clock is the part after the point of
/// `a × parent − b`, which has no limits. So it goes from 0 to 1 again and again.
pub const RATE_LOOP: u32 = 1 << 30;

/// The place of an outline of a `transform` segment at one end: the points of the frame are
/// `turn(angle about centre) · (scale × point + position)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Place {
    /// The offset, in pixels.
    pub position: [f32; 2],
    /// The scale on each axis.
    pub scale: [f32; 2],
    /// The turn about the centre of the segment, in radians (from x to y in pixels: clockwise
    /// on the screen).
    pub angle: f32,
}

/// What a segment stores ([the module](self)).
#[derive(Clone, Debug, PartialEq)]
pub enum Kind {
    /// One outline and one paint.
    Hold {
        /// The outline.
        outline: Placed,
        /// The paint.
        paint: Paint,
    },
    /// One outline (relative to its first point), moved, scaled and turned.
    Transform {
        /// The outline in the pool.
        outline: u32,
        /// The centre of the turn, in pixels.
        centre: [f32; 2],
        /// The place at `u` = 0 and at `u` = 1.
        ends: [Place; 2],
        /// The paint at `u` = 0 and at `u` = 1 (the stroke width in the pixels of the frame).
        paint: [Paint; 2],
        /// Its progress.
        timing: Timing,
    },
    /// Two outlines with the same paths and points: each point goes from its place in the first
    /// one to its place in the second one, on a line, or on an arc of `arc` radians (in pixels). A
    /// path that is open in one of them is open between them.
    Morph {
        /// The outlines at `u` = 0 and at `u` = 1.
        ends: [Placed; 2],
        /// The angle of the arc; 0 for a line.
        arc: f32,
        /// The paint at `u` = 0 and at `u` = 1.
        paint: [Paint; 2],
        /// Its progress.
        timing: Timing,
    },
    /// A part of one outline: the part in `window` at `u`, counted by curve.
    Partial {
        /// The whole outline.
        outline: Placed,
        /// The part that shows.
        window: Window,
        /// The paint.
        paint: Paint,
        /// Its progress.
        timing: Timing,
    },
    /// Manim's `DrawBorderThenFill`: for `u` < 0.5 the part 0 to 2`u` of the outline with the
    /// paint of the border; then the whole outline, with the paint from that of the border to the
    /// last one (share 2`u` − 1).
    BorderFill {
        /// The whole outline.
        outline: Placed,
        /// The paint of the border and the paint at the end.
        paint: [Paint; 2],
        /// Its progress.
        timing: Timing,
    },
    /// One outline that moves by the point at share `u` of the length of `route`, less `centre`.
    Along {
        /// The outline.
        outline: Placed,
        /// The path that the object follows, in pixels.
        route: Placed,
        /// The centre of the object at the start, in pixels.
        centre: [f32; 2],
        /// The paint.
        paint: Paint,
        /// Its progress.
        timing: Timing,
    },
    /// The observed looks of the leaf.
    Raw(Box<RawShape>),
}

/// The observed looks of a leaf: an outline that its transform places
/// (`translate(position) · scale(scale)`), filled and then stroked.
#[derive(Clone, Debug, PartialEq)]
pub struct RawShape {
    /// The outlines, each one time.
    pub outlines: Vec<Placed>,
    /// The outline that the layer draws ([`Morph`]): `k + w` is the outline at share `w`
    /// between outline `k` and outline `k + 1`, point by point. Two outlines interpolate only
    /// when they have the same paths and points; else `k + w` draws outline `k`.
    pub morph: Track<Morph>,
    /// The offset, in pixels.
    pub position: Track<[f32; 2]>,
    /// The scale, on each axis.
    pub scale: Track<[f32; 2]>,
    /// The fill, if some key fills.
    pub fill: Option<PaintTrack>,
    /// The stroke, if some key strokes.
    pub stroke: Option<StrokeTrack>,
}

/// The bytes of the keys of a layer: its raw segments ([`crate::record::RECORDING_BYTES`]). The
/// outlines are in the pool.
pub(crate) fn key_bytes(content: &Content) -> usize {
    fn track<T>(t: &Track<T>) -> usize {
        t.len() * size_of::<Key<T>>()
    }
    fn paint(p: &PaintTrack) -> usize {
        track(&p.color) + track(&p.opacity)
    }
    content
        .segments()
        .iter()
        .map(|s| match &s.kind {
            Kind::Raw(r) => {
                r.outlines.len() * size_of::<Placed>()
                    + track(&r.morph)
                    + track(&r.position)
                    + track(&r.scale)
                    + r.fill.as_ref().map_or(0, paint)
                    + r.stroke.as_ref().map_or(0, |s| paint(&s.paint) + track(&s.width))
            }
            _ => size_of::<Segment>(),
        })
        .sum()
}

/// A segment of a layer: it draws the layer after its time `from`.
#[derive(Clone, Debug, PartialEq)]
pub struct Segment {
    /// The time in output frames after which it draws the layer (the first segment of a layer
    /// also before it).
    pub from: f64,
    /// What it stores.
    pub kind: Kind,
}

/// A shape layer: its segments, and the ends and joins of its stroke.
#[derive(Clone, Debug, PartialEq)]
pub struct Shape {
    /// The segments, in time order.
    pub segments: Vec<Segment>,
    /// The ends of the stroke.
    pub cap: Cap,
    /// The joins of the stroke.
    pub join: Join,
}

/// A picture layer: picture `picture` of the scene on a rectangle, which moves as a shape does.
/// The first three vertices of the first path of the outline are the top right, the top left and
/// the bottom left corner of the picture. The opacity of the fill is the opacity of the picture.
#[derive(Clone, Debug, PartialEq)]
pub struct PictureLayer {
    /// The place of the picture in [`Scene::pictures`].
    pub picture: u32,
    /// The segments of the rectangle, in time order: no `partial` and no `border-fill`.
    pub segments: Vec<Segment>,
}

/// A loop layer (`m.Loop`): it draws nothing. The layers of its round name it
/// ([`Layer::parent`]), and come after it. The first three vertices of its outline are the point
/// (1, 0), the origin and the point (0, 1) of the frame ([`aula_mobject::looping`]) where the loop
/// is now: they give the map of the round to its place. The opacity of the fill is the opacity of
/// the loop. The time of a segment of a layer of its round is a part of a round (`from`, 0 to 1),
/// and the value of `clock` is the part of the round that is done.
#[derive(Clone, Debug, PartialEq)]
pub struct LoopLayer {
    /// The clock of the loop, in [`Scene::clocks`]; its rate is [`RATE_LOOP`].
    pub clock: u32,
    /// The segments of the three points, in time order: no `partial` and no `border-fill`.
    pub segments: Vec<Segment>,
}

/// What a layer draws.
#[derive(Clone, Debug, PartialEq)]
pub enum Content {
    /// An outline, filled and stroked.
    Shape(Shape),
    /// A picture.
    Picture(PictureLayer),
    /// The place of a loop.
    Loop(LoopLayer),
}

impl Content {
    /// The segments of the layer, in time order.
    pub fn segments(&self) -> &[Segment] {
        match self {
            Content::Shape(shape) => &shape.segments,
            Content::Picture(picture) => &picture.segments,
            Content::Loop(l) => &l.segments,
        }
    }

    /// The segments of the layer, to change.
    pub(crate) fn segments_mut(&mut self) -> &mut Vec<Segment> {
        match self {
            Content::Shape(shape) => &mut shape.segments,
            Content::Picture(picture) => &mut picture.segments,
            Content::Loop(l) => &mut l.segments,
        }
    }
}

/// One layer: what it draws, and when.
#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    /// The first output frame where it shows.
    pub start: u32,
    /// The output frame after the last one where it shows.
    pub stop: u32,
    /// The chrome (the card and the docked heading): the camera does not move it.
    pub chrome: bool,
    /// The notice of the video: chrome too, and every frame draws it, also without the chrome
    /// (#1344).
    pub notice: bool,
    /// The loop layer that it is in, by its place in [`Scene::layers`]; none for a layer of the
    /// frame. The two show on the same frames.
    pub parent: Option<u32>,
    /// What it draws.
    pub content: Content,
}

/// A picture of the scene. The scene has its size and the hash of its file, and not the file.
#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    /// The SHA-256 of the bytes of `file`.
    pub hash: [u8; 32],
    /// The file, with its size in pixels (of an SVG: its own size).
    pub file: Rc<ImageFile>,
}

impl Picture {
    /// The picture of `file`.
    pub fn of(file: Rc<ImageFile>) -> Picture {
        Picture { hash: Sha256::digest(&file.bytes).into(), file }
    }

    /// The name of its file: its SHA-256 in lowercase hexadecimal.
    pub fn name(&self) -> String {
        crate::binary::hex(&self.hash)
    }
}

/// A key of the camera: at output frame `frame`, the anchor (the centre of the frame) goes to
/// `position` and the content is scaled by `scale`; it eases to the next key on the cubic
/// Bézier `ease` ([`aula_stage::camera::ease`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CameraKey {
    /// The output frame.
    pub frame: f64,
    /// Where the centre of the frame goes, in pixels.
    pub position: [f64; 2],
    /// The scale of the content.
    pub scale: f64,
    /// The ease to the next key: `x1`, `y1`, `x2`, `y2`.
    pub ease: [f64; 4],
}

/// The parent of a root clock: the time in output frames.
pub const TIME: u32 = u32::MAX;

/// A clock: its value at a time is `rate(clamp(a × parent − b))`, where `parent` is the value of
/// clock `parent`, or the time in output frames ([`TIME`]). The clock of a loop has the rate
/// [`RATE_LOOP`] and the parent [`TIME`], also in another loop: a round is real time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Clock {
    /// The clock that it follows, or [`TIME`].
    pub parent: u32,
    /// The factor.
    pub a: f64,
    /// The offset.
    pub b: f64,
    /// The rate ([`RATE_TABLE`]).
    pub rate: u32,
}

/// The scene of one chapter ([the module](self)).
#[derive(Clone, Debug, PartialEq)]
pub struct Scene {
    /// The width of the frame in pixels.
    pub width: u32,
    /// The height of the frame in pixels.
    pub height: u32,
    /// Output frames: one more than the last.
    pub frames: u32,
    /// The colour behind everything: red, green, blue, 0 to 1.
    pub background: [f32; 3],
    /// The keys of the camera; none: no camera.
    pub camera: Vec<CameraKey>,
    /// The layers, from bottom to top.
    pub layers: Vec<Layer>,
    /// The outline pool: each outline of the chapter one time, relative to its first point.
    pub outlines: Vec<Outline>,
    /// The clocks.
    pub clocks: Vec<Clock>,
    /// The tables of the rates that are not built in ([`aula_mobject::rate::TABLE`] values each).
    pub rates: Vec<Vec<f32>>,
    /// The pictures.
    pub pictures: Vec<Picture>,
}

/// The layers of a recording, from bottom to top, each with its leaf ([`aula_mobject::Mob::id`])
/// and its chrome and notice flags.
pub(crate) type Layers<'a> = Vec<(Cow<'a, Layer>, usize, bool, bool)>;

/// The outlines of a chapter, each one time, in the words of the scene ([`Scene::outlines`]).
#[derive(Clone, Default)]
pub(crate) struct Outlines {
    /// The words of the outlines, one after another (the form of [`crate::binary`]).
    pub(crate) words: Vec<u32>,
    /// Where each outline starts in `words`, and the end of the last.
    pub(crate) starts: Vec<u32>,
    /// The outlines of each hash of their words.
    index: HashMap<u64, Vec<u32>>,
    /// The words of the outline being made.
    scratch: Vec<u32>,
}

impl Outlines {
    /// The words of outline `id`, and the number of its curves.
    pub(crate) fn words_of(&self, id: u32) -> (&[u32], usize) {
        let (a, b) = (self.starts[id as usize] as usize, self.starts[id as usize + 1] as usize);
        let words = &self.words[a..b];
        // Each path has 2 words and its points of 2 words: a start, then 3 for each curve.
        let paths = words[0] as usize;
        let points = (words.len() - 1 - 2 * paths) / 2;
        (words, points.saturating_sub(paths) / 3)
    }

    /// The outline of `paths` (pixels) in the pool, relative to its first point, with the place
    /// of that point. Each point is rounded to 0.001 px (Cairo's chords of an arc are near their
    /// limit, #470).
    pub(crate) fn add(&mut self, paths: &[Bez]) -> Placed {
        if self.starts.is_empty() {
            self.starts.push(0);
        }
        let first = paths.first().and_then(|b| b.v.first()).copied().unwrap_or([0.0, 0.0]);
        let at = [r3(first[0]), r3(first[1])];
        let words = &mut self.scratch;
        words.clear();
        words.push(paths.len() as u32);
        let point = |p: [f64; 2], words: &mut Vec<u32>| {
            words.push((r3(p[0] - first[0]) as f32).to_bits());
            words.push((r3(p[1] - first[1]) as f32).to_bits());
        };
        let add = |a: [f64; 2], d: [f64; 2]| [a[0] + d[0], a[1] + d[1]];
        for b in paths {
            let n = b.v.len();
            let segments = match n {
                0 => 0,
                _ if b.closed => n,
                _ => n - 1,
            };
            words.push(if n == 0 { 0 } else { (1 + 3 * segments) as u32 });
            words.push(u32::from(b.closed));
            if n == 0 {
                continue;
            }
            point(b.v[0], words);
            for j in 0..segments {
                let next = (j + 1) % n;
                point(add(b.v[j], b.o[j]), words);
                point(add(b.v[next], b.i[next]), words);
                point(b.v[next], words);
            }
        }
        let words = std::mem::take(words);
        let outline = self.intern(&words);
        self.scratch = words;
        Placed { outline, at: [at[0] as f32, at[1] as f32] }
    }

    /// The outline of `words` in the pool.
    pub(crate) fn intern(&mut self, words: &[u32]) -> u32 {
        if self.starts.is_empty() {
            self.starts.push(0);
        }
        let hash = {
            use std::hash::{Hash, Hasher};
            let mut h = std::collections::hash_map::DefaultHasher::new();
            words.hash(&mut h);
            h.finish()
        };
        let (all, starts) = (&self.words, &self.starts);
        let same = self.index.get(&hash).and_then(|ids| {
            ids.iter().copied().find(|&id| {
                let (a, b) = (starts[id as usize] as usize, starts[id as usize + 1] as usize);
                all[a..b] == *words
            })
        });
        same.unwrap_or_else(|| {
            let id = self.starts.len() as u32 - 1;
            self.words.extend_from_slice(words);
            self.starts.push(self.words.len() as u32);
            self.index.entry(hash).or_default().push(id);
            id
        })
    }

    /// The number of outlines.
    pub(crate) fn len(&self) -> usize {
        self.starts.len().saturating_sub(1)
    }

    /// The bytes that the pool keeps.
    pub(crate) fn bytes(&self) -> usize {
        4 * (self.words.capacity() + self.starts.capacity())
    }

    /// Outline `id` as paths, relative to its first point.
    fn outline(&self, id: u32) -> Outline {
        let (a, b) = (self.starts[id as usize] as usize, self.starts[id as usize + 1] as usize);
        let w = &self.words[a..b];
        let mut out = Vec::new();
        let mut i = 1;
        for _ in 0..w[0] {
            let (points, closed) = (w[i] as usize, w[i + 1] == 1);
            i += 2;
            let pts = (0..points)
                .map(|k| [f32::from_bits(w[i + 2 * k]), f32::from_bits(w[i + 2 * k + 1])])
                .collect();
            i += 2 * points;
            out.push(Path { closed, points: pts });
        }
        out
    }
}

/// The paint of a look as the scene stores it.
fn paint_of(fill: [f64; 4], stroke: [f64; 5]) -> Paint {
    let mut paint = [0.0; 9];
    for (to, from) in paint.iter_mut().zip(fill.iter().chain(&stroke)) {
        *to = *from as f32;
    }
    paint
}

/// The fill (r, g, b, opacity) and the stroke (r, g, b, opacity, width in pixels) of `style`, as
/// the paint of a segment. The sampler takes an opacity at most 1, and draws a stroke when its
/// opacity and its width are above 0, as the look of a leaf does.
fn style_paint(s: &aula_mobject::Style) -> Paint {
    paint_of(
        [s.fill.r, s.fill.g, s.fill.b, s.fill_opacity],
        [s.stroke.r, s.stroke.g, s.stroke.b, s.stroke_opacity, s.stroke_width * 0.01 * SCALE],
    )
}

/// The look of a leaf with paths `paths` and style `s`, as [`crate::record::look`] makes it.
fn look_of_style(paths: Vec<Bez>, s: &aula_mobject::Style) -> Look {
    let fill = s.fill_opacity > 0.0;
    let stroke = s.stroke_width > 0.0 && s.stroke_opacity > 0.0;
    Look {
        paths,
        fill: [s.fill.r, s.fill.g, s.fill.b, if fill { s.fill_opacity.min(1.0) } else { 0.0 }],
        stroke: [
            s.stroke.r,
            s.stroke.g,
            s.stroke.b,
            if stroke { s.stroke_opacity.min(1.0) } else { 0.0 },
            s.stroke_width * 0.01 * SCALE,
        ],
        ends: [cap(s.cap), join(s.joint)],
        image: None,
    }
}

/// Whether paint `p` strokes.
fn strokes(p: &Paint) -> bool {
    p[7] > 0.0 && p[8] > 0.0
}

impl Recording {
    /// The number of `rate` in the scene: a built-in rate by its name, another rate by its table
    /// (made at its first use in the chapter).
    pub(crate) fn rate_id(&mut self, rate: &Rate) -> u32 {
        match rate {
            Rate::Named(n) => n.id(),
            Rate::Custom(f) => {
                if let Some((_, id)) = self.custom.iter().find(|(g, _)| Rc::ptr_eq(f, g)) {
                    return *id;
                }
                let id = self.table_id(&rate.table());
                self.custom.push((f.clone(), id));
                id
            }
        }
    }

    /// The number of the rate of `table`: two equal tables are one.
    pub(crate) fn table_id(&mut self, table: &[f32]) -> u32 {
        let at = self.tables.iter().position(|t| t == table).unwrap_or_else(|| {
            self.tables.push(table.to_vec());
            self.bytes += 4 * aula_mobject::rate::TABLE;
            self.tables.len() - 1
        });
        RATE_TABLE | at as u32
    }

    /// The segment of a declared leaf, and its look at `u` = 0.
    pub(crate) fn segment_of(&mut self, seg: &DeclaredSegment) -> (Kind, Look) {
        let timing = Timing { clock: seg.clock, a: seg.a, b: seg.b, rate: self.rate_id(&seg.rate) };
        let before = self.outlines.bytes();
        let (kind, mut look) = match &seg.kind {
            Declared::Morph { start, end, from, to, arc } => {
                let (mut a, mut b) = (Vec::new(), Vec::new());
                bez_paths(&start.subpaths, &mut self.pool, &mut a);
                bez_paths(&end.subpaths, &mut self.pool, &mut b);
                let paint = [style_paint(from), style_paint(to)];
                let stroked = strokes(&paint[0]) || strokes(&paint[1]);
                // A morph that only moves and scales its outline is a transform of one outline
                // (a stroke scales with it, so only by the same scale on both axes).
                let moved = (*arc == 0.0)
                    .then(|| fit(&a, &b))
                    .flatten()
                    .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
                let kind = match moved {
                    Some(m) if m == [1.0, 1.0, 0.0, 0.0] && paint[0] == paint[1] => {
                        Kind::Hold { outline: self.outlines.add(&a), paint: paint[0] }
                    }
                    Some(m) => {
                        let placed = self.outlines.add(&a);
                        let at = placed.at.map(f64::from);
                        let end = [m[0] * at[0] + m[2], m[1] * at[1] + m[3]];
                        Kind::Transform {
                            outline: placed.outline,
                            centre: [0.0, 0.0],
                            ends: [
                                Place { position: placed.at, scale: [1.0, 1.0], angle: 0.0 },
                                Place {
                                    position: end.map(|x| x as f32),
                                    scale: [m[0] as f32, m[1] as f32],
                                    angle: 0.0,
                                },
                            ],
                            paint,
                            timing,
                        }
                    }
                    None => Kind::Morph {
                        ends: [self.outlines.add(&a), self.outlines.add(&b)],
                        // The frame has y up and the pixels y down: an arc turns the other way.
                        arc: -*arc as f32,
                        paint,
                        timing,
                    },
                };
                self.give_paths(b);
                (kind, look_of_style(a, from))
            }
            Declared::Rotate { path, style, about, angle } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let placed = self.outlines.add(&a);
                let start = Place { position: placed.at, scale: [1.0, 1.0], angle: 0.0 };
                let kind = Kind::Transform {
                    outline: placed.outline,
                    centre: px(*about).map(|x| x as f32),
                    // The frame has y up and the pixels y down: a turn goes the other way.
                    ends: [start, Place { angle: -*angle as f32, ..start }],
                    paint: [style_paint(style); 2],
                    timing,
                };
                (kind, look_of_style(a, style))
            }
            Declared::Partial { path, style, window } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let kind = Kind::Partial {
                    outline: self.outlines.add(&a),
                    window: *window,
                    paint: style_paint(style),
                    timing,
                };
                (kind, look_of_style(a, style))
            }
            Declared::BorderFill { path, border, fill } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let kind = Kind::BorderFill {
                    outline: self.outlines.add(&a),
                    paint: [style_paint(border), style_paint(fill)],
                    timing,
                };
                (kind, look_of_style(a, border))
            }
            Declared::Along { path, style, route, centre } => {
                let (mut a, mut r) = (Vec::new(), Vec::new());
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                bez_paths(&route.subpaths, &mut self.pool, &mut r);
                let kind = Kind::Along {
                    outline: self.outlines.add(&a),
                    route: self.outlines.add(&r),
                    centre: px(*centre).map(|x| x as f32),
                    paint: style_paint(style),
                    timing,
                };
                self.give_paths(r);
                (kind, look_of_style(a, style))
            }
        };
        self.bytes += self.outlines.bytes().saturating_sub(before);
        look.image = seg.leaf.image_file();
        (kind, look)
    }

    /// Gives the vectors of `paths` back to the pool of looks.
    fn give_paths(&mut self, paths: Vec<Bez>) {
        self.pool.give(Look { paths, fill: [0.0; 4], stroke: [0.0; 5], ends: [1, 1], image: None });
    }

    /// The layers of the recording, from bottom to top, each with its leaf and its chrome and notice flags, the pictures
    /// that they name, and the outlines of the scene. A written layer is borrowed
    /// ([`Recording::flush`]); the layer of a span that is not written is made now (a span that
    /// is open ends at the end of the recording), with its outlines in a copy of the pool. The
    /// pictures are in the order of the layers that name them first.
    pub(crate) fn layers(&self) -> (Layers<'_>, Vec<Picture>, Cow<'_, Outlines>) {
        let end = self.end.max(1);
        let mut files: Vec<Rc<ImageFile>> = self.files.clone();
        // The place of each file of `files` in `pictures`.
        let mut placed: Vec<Option<u32>> = vec![None; files.len()];
        let mut pictures: Vec<Picture> = Vec::new();
        let mut place = |k: usize, files: &[Rc<ImageFile>], placed: &mut Vec<Option<u32>>| {
            placed.resize(files.len(), None);
            *placed[k].get_or_insert_with(|| {
                pictures.push(Picture::of(files[k].clone()));
                pictures.len() as u32 - 1
            })
        };
        let mut layers: Layers<'_> = Vec::new();
        let mut keying = Keying::default();
        let mut pool = Cow::Borrowed(&self.outlines);
        let prune = !self.full;
        for s in self.order.iter() {
            let span = &self.spans[s];
            let chrome = self.chrome.contains(&span.leaf);
            let notice = self.notice.contains(&span.leaf);
            if span.written {
                let Some(layer) = &span.layer else { continue };
                let layer = match &layer.content {
                    Content::Picture(p) => {
                        let at = place(p.picture as usize, &files, &mut placed);
                        let mut layer = Layer::clone(layer);
                        if let Content::Picture(p) = &mut layer.content {
                            p.picture = at;
                        }
                        Cow::Owned(layer)
                    }
                    Content::Shape(_) | Content::Loop(_) => Cow::Borrowed(&**layer),
                };
                layers.push((layer, span.leaf, chrome, notice));
                self.round_of(span, &mut layers, |k| place(k, &files, &mut placed));
                continue;
            }
            let open = self.open.get(&span.leaf) == Some(&s);
            let (start, stop) =
                (self.shown(span.start), if open { end } else { self.shown(span.end) });
            if stop <= start {
                continue;
            }
            let picture = span.first().image.as_ref().map(|file| {
                let k = files.iter().position(|f| **f == **file).unwrap_or_else(|| {
                    files.push(file.clone());
                    files.len() - 1
                });
                place(k, &files, &mut placed)
            });
            let how = How { prune, every: self.every };
            let to = (&mut keying, pool.to_mut());
            let content = content(to, how, (span, self.drawn(span, picture)), &self.times);
            let (start, stop) = (start as u32, stop as u32);
            let layer = Layer { start, stop, chrome, notice, parent: None, content };
            layers.push((Cow::Owned(layer), span.leaf, chrome, notice));
            self.round_of(span, &mut layers, |k| place(k, &files, &mut placed));
        }
        (layers, pictures, pool)
    }

    /// What the layer of `span` draws: `picture`, a loop, or a shape.
    pub(crate) fn drawn(&self, span: &Span, picture: Option<u32>) -> Drawn {
        match (picture, span.run) {
            (Some(picture), _) => Drawn::Picture(picture),
            (None, Some(run)) => Drawn::Loop(self.runs[run].clock),
            (None, None) => Drawn::Shape,
        }
    }

    /// Adds the layers of the round of the loop of `span` after its own layer, the last one of
    /// `layers`. `place` gives the place in the scene of a picture file of the recording.
    fn round_of<'a>(
        &'a self,
        span: &Span,
        layers: &mut Layers<'a>,
        mut place: impl FnMut(usize) -> u32,
    ) {
        let Some(run) = span.run else { return };
        let at = layers.len() as u32 - 1;
        let (start, stop, chrome, notice) = {
            let (layer, _, chrome, notice) = &layers[at as usize];
            (layer.start, layer.stop, *chrome, *notice)
        };
        for layer in &self.runs[run].layers {
            let mut layer = Layer {
                start,
                stop,
                parent: Some(layer.parent.map_or(at, |p| at + 1 + p)),
                ..layer.clone()
            };
            if let Content::Picture(p) = &mut layer.content {
                p.picture = place(p.picture as usize);
            }
            layers.push((Cow::Owned(layer), span.leaf, chrome, notice));
        }
    }

    /// The keys of the camera, in pixels.
    fn camera_keys(&self) -> Vec<CameraKey> {
        let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
        self.camera
            .iter()
            .map(|k| CameraKey {
                frame: k.frame as f64,
                position: [r4(cx + k.view.shift[0] * SCALE), r4(cy - k.view.shift[1] * SCALE)],
                scale: r4((1.0 + k.view.zoom) * 100.0) / 100.0,
                ease: k.ease,
            })
            .collect()
    }

    /// The clocks of the scene: a root clock goes from 0 to 1 over the output times of the
    /// frames of its animation.
    fn scene_clocks(&self) -> Vec<Clock> {
        use crate::record::ClockParent;
        self.clocks
            .iter()
            .map(|c| match c.parent {
                ClockParent::Clock(parent) => Clock { parent, a: c.a, b: c.b, rate: c.rate },
                ClockParent::Loop { first, seconds, start_at } => {
                    // The loop comes onto the screen at the end of the frame before.
                    let start = match first.checked_sub(1) {
                        Some(before) => self.times[before],
                        None => self.times[first] - 1.0,
                    };
                    let frames = seconds * aula_stage::chapter::FPS;
                    let b = start / frames - start_at;
                    Clock { parent: TIME, a: 1.0 / frames, b, rate: RATE_LOOP }
                }
                ClockParent::Root { first, frames } => {
                    // Frame `first + k` shows the progress `(k + 1) / frames`, and the times of
                    // the frames of one play are on a line.
                    let time = |f: usize| self.times.get(f).copied().unwrap_or(f64::NAN);
                    let last = time(first + frames - 1);
                    let before = if frames >= 2 {
                        time(first) - (last - time(first)) / (frames - 1) as f64
                    } else if first > 0 {
                        time(first - 1)
                    } else {
                        time(first) - 1.0
                    };
                    let span = last - before;
                    if span.is_finite() && span > 0.0 {
                        Clock { parent: TIME, a: 1.0 / span, b: before / span, rate: c.rate }
                    } else {
                        // A play that drew no frame: it is at its end.
                        Clock { parent: TIME, a: 0.0, b: -1.0, rate: c.rate }
                    }
                }
            })
            .collect()
    }

    /// The scene of the recording, with `background` behind everything.
    pub fn scene(&self, background: [f64; 3]) -> Scene {
        let (layers, pictures, pool) = self.layers();
        Scene {
            width: PIXEL_WIDTH,
            height: PIXEL_HEIGHT,
            frames: self.end.max(1) as u32,
            background: background.map(|c| c as f32),
            camera: self.camera_keys(),
            layers: layers
                .into_iter()
                .map(|(layer, _, chrome, notice)| Layer { chrome, notice, ..layer.into_owned() })
                .collect(),
            outlines: (0..pool.len() as u32).map(|k| pool.outline(k)).collect(),
            clocks: self.scene_clocks(),
            rates: self.tables.clone(),
            pictures,
        }
    }

    /// The bytes of [`Recording::scene`] ([`Scene::to_bytes`]), with no copy of the layers
    /// that the recording wrote.
    pub fn scene_bytes(&self, background: [f64; 3]) -> Vec<u8> {
        self.scene_file(background).0
    }

    /// The bytes of [`Recording::scene`], and its pictures: the bytes have only their hashes.
    pub fn scene_file(&self, background: [f64; 3]) -> (Vec<u8>, Vec<Picture>) {
        let (layers, pictures, pool) = self.layers();
        let head = crate::binary::Head {
            width: PIXEL_WIDTH,
            height: PIXEL_HEIGHT,
            frames: self.end.max(1) as u32,
            background: background.map(|c| c as f32),
        };
        let clocks = self.scene_clocks();
        let pools = crate::binary::Pools {
            outline_words: &pool.words,
            outline_starts: &pool.starts,
            clocks: &clocks,
            rates: &self.tables,
        };
        let bytes = crate::binary::bytes_of(
            &head,
            &self.camera_keys(),
            layers.iter().map(|(layer, _, chrome, notice)| (&**layer, *chrome, *notice)),
            &pools,
            &pictures,
        );
        (bytes, pictures)
    }
}

/// A base of a raw shape: a look that is not a move or a scale of the base before it. Its
/// points are at place `w` on line `line` of its span.
struct Base {
    frame: usize,
    line: u32,
    w: f64,
}

/// Copies the paths `from` into `to`, with the vectors that `to` has.
fn copy_paths(to: &mut Vec<Bez>, from: &[Bez]) {
    to.resize_with(from.len(), Bez::default);
    for (t, f) in to.iter_mut().zip(from) {
        t.v.clone_from(&f.v);
        t.i.clone_from(&f.i);
        t.o.clone_from(&f.o);
        t.closed = f.closed;
    }
}

/// The numbers of `paths` (the vertices and the handles, rounded as the pool rounds them), with
/// their structure.
fn numbers_of(paths: &[Bez], out: &mut Vec<f64>, structure: &mut Vec<(usize, bool)>) {
    out.clear();
    structure.clear();
    for p in paths {
        structure.push((p.v.len(), p.closed));
        for pt in p.v.iter().chain(&p.i).chain(&p.o) {
            out.extend([r3(pt[0]), r3(pt[1])]);
        }
    }
}

/// The outlines of the bases of `span` (in the pool), and the place of each base between them.
/// Bases in a row on one line of the span, with places that only grow or only shrink, are one
/// piece: the piece stores the outlines of its first and its last base, and each base between
/// them is a share of the way. A base where the places turn back ends one piece and starts the
/// next, so the two pieces share its outline. A base that is not on the line of the base before
/// it starts a piece with its own outline. Also the most that a point moves from an outline to
/// the next one that it interpolates with, in pixels.
fn outlines(span: &Span, bases: &[Base], pool: &mut Outlines) -> (Vec<Placed>, Vec<Morph>, f64) {
    let mut outlines: Vec<Placed> = Vec::new();
    let mut places = vec![Morph { k: 0, w: 0.0 }; bases.len()];
    let mut scratch = Vec::new();
    let (mut last, mut now) = (Vec::new(), Vec::new());
    let (mut last_form, mut now_form) = (Vec::new(), Vec::new());
    let mut most: f64 = 0.0;
    let mut outline_at = |b: &Base, pool: &mut Outlines, interpolates: bool| {
        let paths = span.lines[b.line as usize].paths(b.w, &mut scratch);
        numbers_of(paths, &mut now, &mut now_form);
        if interpolates && now_form == last_form {
            most = last.iter().zip(&now).map(|(x, y)| (x - y).abs()).fold(most, f64::max);
        }
        std::mem::swap(&mut last, &mut now);
        std::mem::swap(&mut last_form, &mut now_form);
        pool.add(paths)
    };
    let step = |a: &Base, b: &Base| (a.line == b.line && a.w != b.w).then_some(b.w > a.w);
    let (mut i, mut shared) = (0, false);
    while i < bases.len() {
        if !shared {
            outlines.push(outline_at(&bases[i], pool, false));
        }
        let k = (outlines.len() - 1) as u32;
        places[i] = Morph { k, w: 0.0 };
        let Some(up) = bases.get(i + 1).and_then(|next| step(&bases[i], next)) else {
            (i, shared) = (i + 1, false);
            continue;
        };
        let mut j = i + 1;
        while bases.get(j + 1).and_then(|next| step(&bases[j], next)) == Some(up) {
            j += 1;
        }
        outlines.push(outline_at(&bases[j], pool, true));
        let (from, to) = (bases[i].w, bases[j].w);
        for m in i + 1..j {
            places[m] = Morph { k, w: ((bases[m].w - from) / (to - from)) as f32 };
        }
        places[j] = Morph { k: k + 1, w: 0.0 };
        // Places that turn back on the same line: the next piece starts at base `j`.
        shared = bases.get(j + 1).is_some_and(|next| next.line == bases[j].line);
        i = if shared { j } else { j + 1 };
    }
    (outlines, places, most)
}

/// Appends a sample unless it is the value of the sample before it.
fn sample<T: PartialEq>(samples: &mut Vec<(usize, T)>, frame: usize, value: T) {
    if samples.last().is_none_or(|last| last.1 != value) {
        samples.push((frame, value));
    }
}

/// The track of `samples` (recorded frames and values): the keys of [`Keying::place`], pruned with
/// `error` when `prune` (`numbers` gives the numbers of a value, in the unit of `error`).
fn track<T: Clone>(
    keying: &mut Keying,
    samples: &[(usize, T)],
    timing: &KeyTiming,
    prune: Option<(f64, &dyn Fn(&T, &mut Vec<f64>))>,
) -> Track<T> {
    if let [(_, only)] = samples {
        return vec![Key { time: 0.0, hold: true, value: only.clone() }];
    }
    keying.place(|k| samples[k].0, samples.len(), timing);
    if let Some((error, numbers)) = prune {
        keying.prune(|k, out| numbers(&samples[k].1, out), error);
    }
    keying
        .written
        .iter()
        .map(|&(time, hold, k)| Key { time, hold, value: samples[k].1.clone() })
        .collect()
}

/// How the recording writes the observed looks of a layer: it leaves out the keys that a line
/// gives within a small error (`prune`), and it keeps each look as its own outline, with no
/// move or scale of another one (`every`: a recording for the tests that compare two).
#[derive(Clone, Copy)]
pub(crate) struct How {
    pub(crate) prune: bool,
    pub(crate) every: bool,
}

/// What draws the observed looks `changes` of `span` (one stretch between two declared
/// animations): a hold for one look, else the tracks of the looks.
fn observed(
    (keying, pool): (&mut Keying, &mut Outlines),
    how: How,
    span: &Span,
    changes: &[Change],
    times: &[f64],
) -> Kind {
    let mut scratch = Vec::new();
    if let [only] = changes {
        let paths = span.paths(only, &mut scratch);
        let (fill, stroke) = span.paint(only);
        return Kind::Hold { outline: pool.add(paths), paint: paint_of(fill, stroke) };
    }
    Kind::Raw(Box::new(raw_shape((keying, pool), how, span, changes, times)))
}

/// The raw shape of `changes` of `span`: each look is a base outline and a transform of it.
fn raw_shape(
    (keying, pool): (&mut Keying, &mut Outlines),
    How { prune, every }: How,
    span: &Span,
    changes: &[Change],
    times: &[f64],
) -> RawShape {
    const IDENTITY: [f64; 4] = [1.0, 1.0, 0.0, 0.0];
    let mut bases: Vec<Base> = Vec::new();
    // The paths of the last base, and the paths of a change between the ends of its line.
    let (mut base, mut scratch): (Vec<Bez>, Vec<Bez>) = (Vec::new(), Vec::new());
    let mut rows: Vec<Row> = Vec::new();
    let mut last: Option<Encoding> = None;
    for change in changes {
        let paths = span.paths(change, &mut scratch);
        let (fill, stroke) = span.paint(change);
        let stroked = stroke[3] > 0.0;
        let moved = if bases.is_empty() || every { None } else { fit(&base, paths) }
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let moved = moved.unwrap_or_else(|| {
            bases.push(Base { frame: change.frame as usize, line: change.line, w: change.w });
            copy_paths(&mut base, paths);
            IDENTITY
        });
        let encoding = Encoding { base: bases.len() - 1, identity: moved == IDENTITY };
        let joined = last.is_some_and(|prev| {
            prev.joins(&encoding, |b| &span.lines[bases[b].line as usize].first)
        });
        last = Some(encoding);
        let mut stroke = stroke;
        stroke[4] /= moved[0];
        rows.push(Row {
            frame: change.frame as usize,
            before: change.before.map(|b| b as usize),
            joined,
            moved,
            fill,
            stroke,
        });
    }
    let timing = KeyTiming { times, rows: &rows, exact: every };
    let error = |e: f64| prune.then_some(e);
    let of_rows = |get: &dyn Fn(&Row) -> [f64; 4]| -> Vec<(usize, [f64; 4])> {
        let mut samples = Vec::new();
        for row in &rows {
            sample(&mut samples, row.frame, get(row));
        }
        samples
    };
    // A track of `n` numbers from the rows, in the units that the error counts, stored in the
    // scene's units (`unit` divides).
    let mut numbers = |get: &dyn Fn(&Row) -> [f64; 4], e: f64, unit: f64| -> Track<[f32; 4]> {
        let samples = of_rows(get);
        let samples: Vec<(usize, [f32; 4])> =
            samples.iter().map(|(f, v)| (*f, v.map(|x| (x / unit) as f32))).collect();
        let count = |x: &[f32; 4], out: &mut Vec<f64>| out.extend(x.map(|x| f64::from(x) * unit));
        track(keying, &samples, &timing, error(e).map(|e| (e, &count as &dyn Fn(&_, &mut _))))
    };
    let two = |t: Track<[f32; 4]>| -> Track<[f32; 2]> {
        t.into_iter()
            .map(|k| Key { time: k.time, hold: k.hold, value: [k.value[0], k.value[1]] })
            .collect()
    };
    let three = |t: Track<[f32; 4]>| -> Track<[f32; 3]> {
        t.into_iter()
            .map(|k| Key {
                time: k.time,
                hold: k.hold,
                value: [k.value[0], k.value[1], k.value[2]],
            })
            .collect()
    };
    let one = |t: Track<[f32; 4]>| -> Track<f32> {
        t.into_iter().map(|k| Key { time: k.time, hold: k.hold, value: k.value[0] }).collect()
    };
    let position = two(numbers(&|r| [r3(r.moved[2]), r3(r.moved[3]), 0.0, 0.0], POINT_ERROR, 1.0));
    let scale = two(numbers(
        &|r| [r4(r.moved[0] * 100.0), r4(r.moved[1] * 100.0), 0.0, 0.0],
        SCALE_ERROR,
        100.0,
    ));
    let any_stroke = rows.iter().any(|r| r.stroke[3] > 0.0);
    let any_fill = rows.iter().any(|r| r.fill[3] > 0.0);
    let stroke = any_stroke.then(|| StrokeTrack {
        paint: PaintTrack {
            color: three(numbers(
                &|r| [r4(r.stroke[0]), r4(r.stroke[1]), r4(r.stroke[2]), 1.0],
                COLOR_ERROR,
                1.0,
            )),
            opacity: one(numbers(
                &|r| [r2(r.stroke[3] * 100.0), 0.0, 0.0, 0.0],
                OPACITY_ERROR,
                100.0,
            )),
        },
        width: one(numbers(&|r| [r3(r.stroke[4]), 0.0, 0.0, 0.0], POINT_ERROR, 1.0)),
    });
    let fill = any_fill.then(|| PaintTrack {
        color: three(numbers(
            &|r| [r4(r.fill[0]), r4(r.fill[1]), r4(r.fill[2]), 1.0],
            COLOR_ERROR,
            1.0,
        )),
        opacity: one(numbers(&|r| [r2(r.fill[3] * 100.0), 0.0, 0.0, 0.0], OPACITY_ERROR, 100.0)),
    });
    let (outlines, places, most) = outlines(span, &bases, pool);
    let mut samples: Vec<(usize, Morph)> = Vec::new();
    for (b, place) in bases.iter().zip(places) {
        sample(&mut samples, b.frame, place);
    }
    // The error of `k + w` in pixels: a change of `d` moves no point more than `d × step`. The
    // morph keeps half of the error of a point: a point between two outlines of the scene is up
    // to 0.001 px from the same point of its own look, rounded.
    let step = 2.0 * most.max(0.5);
    let count = |m: &Morph, out: &mut Vec<f64>| out.push(m.value() * step);
    let morph = track(
        keying,
        &samples,
        &timing,
        error(POINT_ERROR).map(|e| (e, &count as &dyn Fn(&_, &mut _))),
    );
    RawShape { outlines, morph, position, scale, fill, stroke }
}

/// What a layer draws with its segments.
#[derive(Clone, Copy)]
pub(crate) enum Drawn {
    Shape,
    /// The picture of this number.
    Picture(u32),
    /// The place of a loop with this clock.
    Loop(u32),
}

/// The content of the layer of `span`: its segments, from its observed looks and its declared
/// animations.
pub(crate) fn content(
    (keying, pool): (&mut Keying, &mut Outlines),
    how: How,
    (span, drawn): (&Span, Drawn),
    times: &[f64],
) -> Content {
    let mut segments: Vec<Segment> = Vec::new();
    let changes = &span.changes;
    // The first change of the next stretch of observed looks, and the time after which it draws.
    let (mut c, mut from) = (0, f64::NEG_INFINITY);
    let mut stretch = |segments: &mut Vec<Segment>, upto: usize, c: &mut usize, from: f64| {
        let n = changes[*c..].iter().take_while(|ch| (ch.frame as usize) < upto).count();
        if n > 0 {
            let kind = observed((&mut *keying, &mut *pool), how, span, &changes[*c..*c + n], times);
            segments.push(Segment { from, kind });
        }
        *c += n;
    };
    for Decl { start, until, end, kind } in &span.decls {
        stretch(&mut segments, *start, &mut c, from);
        // A declared stretch draws no observed look: the span may open with the look of the
        // start of the animation.
        c += changes[c..].iter().take_while(|ch| (ch.frame as usize) < *end).count();
        let at = if segments.is_empty() { f64::NEG_INFINITY } else { times[start - 1] };
        segments.push(Segment { from: at, kind: kind.clone() });
        from = times[*until];
    }
    stretch(&mut segments, usize::MAX, &mut c, from);
    let [cap, join] = span.first().ends;
    match drawn {
        Drawn::Picture(picture) => Content::Picture(PictureLayer { picture, segments }),
        Drawn::Loop(clock) => Content::Loop(LoopLayer { clock, segments }),
        Drawn::Shape => Content::Shape(Shape { segments, cap, join }),
    }
}

#[cfg(test)]
mod tests {
    use std::collections::HashSet;

    use aula_mobject::shapes::rectangle;
    use aula_mobject::{Color, Mob};

    use super::*;

    fn scene(r: &Recording) -> Scene {
        r.scene([0.0, 0.0, 0.0])
    }

    /// The observed looks of a shape layer with one segment of them.
    fn shape(layer: &Layer) -> &RawShape {
        match &layer.content {
            Content::Shape(Shape { segments, .. }) => match &segments[..] {
                [Segment { kind: Kind::Raw(raw), .. }] => raw,
                other => panic!("not one raw segment: {other:?}"),
            },
            _ => panic!("not a shape layer"),
        }
    }

    /// The intervals of output time where `track` goes in a line between two other values.
    fn segments<T: PartialEq>(track: &Track<T>) -> Vec<(f64, f64)> {
        track
            .windows(2)
            .filter(|w| !w[0].hold && w[0].value != w[1].value)
            .map(|w| (w[0].time, w[1].time))
            .collect()
    }

    fn cup(w: f64) -> Mob {
        aula_mobject::shapes::polyline(&[
            [-w / 2.0, 1.1],
            [-w / 2.0, 0.0],
            [w / 2.0, 0.0],
            [w / 2.0, 1.1],
        ])
        .set_stroke(Color::hex("#EBB24C"), 4.0, 1.0)
    }

    /// #338: `GrowFromCenter` is a pure scale, which the layer keeps as a transform of a small
    /// path. A later morph into another shape goes back to keys of the path at scale 1. A segment
    /// where both change draws a picture that neither frame has, so no segment of a layer may go
    /// in a line in its path and its transform together.
    #[test]
    fn a_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_mobject::anim::{Stage, grow_from_center, replacement_transform};
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage::of(vec![]);
        let mut r = Recording::default();
        let play = |mut anim: aula_mobject::anim::Anim, stage: &mut Stage, r: &mut Recording| {
            anim.0.begin(stage);
            for k in 1..=8 {
                anim.0.interpolate(k as f64 / 8.0, stage);
                r.frame(stage.mobjects());
            }
            anim.0.finish(stage);
            for _ in 0..4 {
                r.frame(stage.mobjects());
            }
        };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        assert_no_overlap(&scene(&r));
    }

    /// The layer whose scale has keys: no interval of its path overlaps one of its transform.
    fn assert_no_overlap(scene: &Scene) {
        let cup = scene
            .layers
            .iter()
            .filter_map(|l| match &l.content {
                Content::Shape(s) => Some(&s.segments),
                _ => None,
            })
            .flatten()
            .filter_map(|s| match &s.kind {
                Kind::Raw(raw) => Some(raw),
                _ => None,
            })
            .find(|s| s.scale.len() > 1)
            .unwrap();
        let path = segments(&cup.morph);
        let transform = [segments(&cup.position), segments(&cup.scale)].concat();
        assert!(!path.is_empty() && !transform.is_empty());
        for &(a, b) in &path {
            for &(c, d) in &transform {
                assert!(b.min(d) - a.max(c) <= 1e-9, "path {a}..{b} and transform {c}..{d}");
            }
        }
    }

    /// #340 on a compressed tape: the growth and the morph above, each frame at half an output
    /// frame.
    #[test]
    fn a_compressed_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_mobject::anim::{Stage, grow_from_center, replacement_transform};
        let none = HashSet::new();
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage::of(vec![]);
        let mut r = Recording::default();
        let mut frames = 0;
        let mut play =
            |mut anim: aula_mobject::anim::Anim, stage: &mut Stage, r: &mut Recording| {
                anim.0.begin(stage);
                for k in 1..=8 {
                    anim.0.interpolate(f64::from(k) / 8.0, stage);
                    r.record(stage.mobjects(), None, &none);
                    frames += 1;
                }
                anim.0.finish(stage);
            };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        let times: Vec<f64> = (0..frames).map(|k| f64::from(k + 1) * 0.5).collect();
        r.retime(&times);
        for at in 9..12 {
            r.record(stage.mobjects(), Some(at), &none);
        }
        assert_no_overlap(&scene(&r));
    }

    /// A part of a move: 17 frames on the tape, compressed to the output frames 2 to 6 after the
    /// whole frames 0 and 1. A rectangle moves on each tape frame.
    #[test]
    fn a_compressed_part_keeps_its_keys_between_whole_frames() {
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let mut r = Recording::new(false);
        r.record(std::slice::from_ref(&rect), Some(0), &none);
        r.record(std::slice::from_ref(&rect), Some(1), &none);
        for _ in 0..17 {
            rect.shift([2.0 / 17.0, 0.0]);
            r.record(std::slice::from_ref(&rect), None, &none);
        }
        let times: Vec<f64> = (0..17).map(|k| 1.0 + f64::from(k + 1) * 5.0 / 17.0).collect();
        r.retime(&times);
        r.record(std::slice::from_ref(&rect), Some(7), &none);
        let s = scene(&r);
        assert_eq!(s.frames, 8);
        assert_eq!((s.layers[0].start, s.layers[0].stop), (0, 8));
        let keys = &shape(&s.layers[0]).position;
        let t: Vec<f64> = keys.iter().map(|k| k.time).collect();
        // A hold at 0, the start of the motion at frame 1, the samples of the tape between whole
        // frames, and the last sample of the part on frame 6.
        assert_eq!(&t[..2], [0.0, 1.0]);
        assert!(t.iter().any(|t| t.fract() != 0.0), "{t:?}");
        assert!(t.windows(2).all(|w| w[0] < w[1]), "{t:?}");
        assert_eq!(keys.last().unwrap().time, 6.0);
        // Two units to the right (60 pixels a unit), on the last frame of the part.
        let x = keys.last().unwrap().value[0];
        assert!((x - 120.1).abs() < 0.02, "{x}");
        // One key for each output frame, not four.
        for frame in 1..6 {
            let inside = t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
            assert!(inside.count() <= 1, "frame {frame}: {t:?}");
        }
    }

    #[test]
    fn a_pruned_move_has_a_few_keys_and_the_full_one_has_each() {
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let make = |prune: bool| {
            let mut r = Recording::new(prune);
            r.record(std::slice::from_ref(&rect), Some(0), &none);
            for _ in 0..20 {
                rect.shift([0.1, 0.0]);
                r.record(std::slice::from_ref(&rect), None, &none);
            }
            let times: Vec<f64> = (0..20).map(|k| f64::from(k + 1) * 5.0 / 20.0).collect();
            r.retime(&times);
            r.record(std::slice::from_ref(&rect), Some(6), &none);
            shape(&scene(&r).layers[0]).position.clone()
        };
        let (full, pruned) = (make(false), make(true));
        assert!(full.len() >= 5, "{}", full.len());
        assert!(pruned.len() <= 3, "{}", pruned.len());
        assert_eq!(full.last(), pruned.last());
    }

    /// #565: many layers move on a part whose tape frames are half an output frame apart. Each
    /// property has one key for each output frame, so the scene grows with the frame count, not
    /// with the tape.
    #[test]
    fn a_move_with_many_layers_has_one_key_for_each_output_frame() {
        let none = HashSet::new();
        let layers = 40;
        let rects: Vec<Mob> = (0..layers)
            .map(|k| {
                rectangle(0.5, 0.5)
                    .set_fill(Color::hex("#00FF00"), 1.0)
                    .move_to([f64::from(k) * 0.1 - 2.0, 0.0])
            })
            .collect();
        let frames = 30;
        let keys = |step: f64| {
            let mut r = Recording::new(false);
            r.record(&rects, Some(0), &none);
            let tape = (f64::from(frames) / step) as i64;
            for _ in 0..tape {
                for rect in &rects {
                    rect.shift([0.01, 0.0]);
                }
                r.record(&rects, None, &none);
            }
            let times: Vec<f64> = (0..tape).map(|k| (k + 1) as f64 * step).collect();
            r.retime(&times);
            r.record(&rects, Some(frames as usize + 1), &none);
            let mut counts = Vec::new();
            for layer in &scene(&r).layers {
                let position = &shape(layer).position;
                let t: Vec<f64> = position.iter().map(|k| k.time).collect();
                for frame in 0..frames {
                    let inside =
                        t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
                    assert!(inside.count() <= 1, "step {step}, frame {frame}: {t:?}");
                }
                counts.push(position.len());
            }
            counts
        };
        let whole = keys(1.0);
        assert_eq!(whole.len(), layers as usize);
        assert_eq!(keys(0.5), whole);
        assert_eq!(keys(0.25), whole);
    }

    fn picture(width: u32, height: u32) -> Mob {
        aula_mobject::shapes::image(aula_mobject::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width,
            height,
            bytes: vec![1, 2, 3],
        })
    }

    #[test]
    fn a_picture_is_a_picture_layer_with_its_file_and_a_picture_that_moves_is_keys() {
        let mut r = Recording::default();
        let pic = picture(200, 100);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&pic));
        }
        pic.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&pic));
        let s = scene(&r);
        assert_eq!(s.pictures.len(), 1);
        assert_eq!((s.pictures[0].file.width, s.pictures[0].file.height), (200, 100));
        assert_eq!(s.pictures[0].file.bytes, [1, 2, 3]);
        // The scene has the name of the file, and not the file.
        let bytes = s.to_bytes();
        let picture = crate::SceneView::new(&bytes).unwrap().picture(0);
        assert_eq!((picture.width, picture.height), (200, 100));
        assert_eq!(
            picture.name(),
            "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81"
        );
        let Content::Picture(p) = &s.layers[0].content else { panic!("a picture layer") };
        assert_eq!(p.picture, 0);
        let [Segment { kind: Kind::Raw(raw), .. }] = &p.segments[..] else {
            panic!("not one raw segment: {:?}", p.segments)
        };
        assert_eq!((raw.outlines.len(), raw.position.len()), (1, 3));
    }

    #[test]
    fn two_pictures_of_one_file_share_it() {
        let mut r = Recording::default();
        let (a, b) = (picture(2, 2), picture(2, 2));
        b.shift([2.0, 0.0]);
        r.frame(&[a, b]);
        let s = scene(&r);
        assert_eq!(s.pictures.len(), 1);
        assert_eq!(s.layers.len(), 2);
    }

    /// The (start, stop) of each layer that fills.
    fn fills(s: &Scene) -> Vec<(u32, u32)> {
        s.layers
            .iter()
            .filter(|l| {
                let Content::Shape(s) = &l.content else { return false };
                s.segments.iter().any(|s| match &s.kind {
                    Kind::Hold { paint, .. } => paint[3] > 0.0,
                    Kind::Raw(raw) => raw.fill.is_some(),
                    _ => false,
                })
            })
            .map(|l| (l.start, l.stop))
            .collect()
    }

    #[test]
    fn real_clock_replaced_children_are_recorded_during_a_move() {
        use aula_mobject::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Tape of a 2-frame move (frames 1 and 2) while `holder` is on the real clock.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(std::slice::from_ref(&holder), None, &held);
        r.retime(&[1.0, 2.0]);
        // On each move frame, the real-clock updater replaces `holder`'s child.
        for at in 1..=2 {
            let fresh = circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0).shift([at as f64, 0.0]);
            holder.remove(&holder.children()[0]);
            holder.add(&fresh);
            r.real(at, &holder.family());
        }
        r.frame(std::slice::from_ref(&holder));
        // One layer for each dot: the first [0, 1), the child of frame 1 [1, 2), of frame 2 [2, 4).
        let dots = fills(&scene(&r));
        assert_eq!(dots.len(), 3, "{dots:?}");
        for span in [(0, 1), (1, 2), (2, 4)] {
            assert!(dots.contains(&span), "{span:?} in {dots:?}");
        }
    }

    #[test]
    fn real_clock_replaced_children_close_when_parent_leaves_mid_move() {
        use aula_mobject::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Part 0 (frame 1): the holder is on stage. Part 1 (frame 2): it was removed.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(&[], None, &HashSet::new());
        r.retime(&[1.0, 2.0]);
        let fresh = circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0).shift([1.0, 0.0]);
        holder.remove(&holder.children()[0]);
        holder.add(&fresh);
        r.real(1, &holder.family());
        r.real(2, &[]);
        r.frame(&[]);
        let dots = fills(&scene(&r));
        assert_eq!(dots.len(), 2, "{dots:?}");
        assert!(dots.contains(&(0, 1)) && dots.contains(&(1, 2)), "{dots:?}");
    }

    /// The bytes of a scene: a moving, stroked and filled rectangle that morphs into a circle on a
    /// compressed tape.
    #[test]
    fn the_scene_has_these_exact_bytes() {
        use aula_mobject::anim::{Stage, replacement_transform};
        use aula_mobject::shapes::circle;
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 0.5).set_stroke(
            Color::hex("#EBB24C"),
            4.0,
            1.0,
        );
        let round = circle(0.5).set_fill(Color::hex("#00FF00"), 1.0).shift([1.0, 0.5]);
        let mut stage = Stage::of(vec![rect.clone()]);
        let mut r = Recording::default();
        r.record(stage.mobjects(), Some(0), &none);
        let mut anim = replacement_transform(&rect, &round);
        anim.0.begin(&mut stage);
        for k in 1..=4 {
            anim.0.interpolate(f64::from(k) / 4.0, &mut stage);
            r.record(stage.mobjects(), None, &none);
        }
        anim.0.finish(&mut stage);
        let times: Vec<f64> = (1..=4).map(|k| 1.0 + f64::from(k) * 0.75).collect();
        r.retime(&times);
        r.record(stage.mobjects(), Some(4), &none);
        let bytes = r.scene([0.1, 0.2, 0.3]).to_bytes();
        let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/morph.scene");
        if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
            std::fs::write(fixture, &bytes).unwrap();
        }
        assert!(bytes == include_bytes!("../fixtures/morph.scene"), "the bytes changed");
    }
}
