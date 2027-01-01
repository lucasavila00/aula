//! The scene of a chapter: typed Rust structs that the recording becomes
//! ([`Recording::scene`]), and that [`Scene::to_bytes`] writes as one flat buffer.
//!
//! The scene is in the pixels of the engine's frame (854 × 480, y down). It has:
//!
//! - its length, and the colour of the frame behind everything;
//! - the ambient motion keys (each eases to the next with the ease of its key), which move each layer
//!   that is not in screen space;
//! - where the camera frame is, when the chapter moves it ([`Scene::camera_frame`]): the part of
//!   the scene that the frame of the picture shows;
//! - where the small frame of the zoomed camera is ([`Scene::zoomed_frame`]): the part of the scene that
//!   the zoomed display ([`Space::ZoomedDisplay`]) shows larger;
//! - the layers, from bottom to top. A layer is one leaf on screen: it shows when
//!   `start <= time < stop`. A layer has its segments in time order ([`Segment`]). A
//!   loop layer draws nothing: it places the layers that are in it ([`LoopLayer`]). A picture
//!   layer has the segments of the rectangle of the picture: the picture is on its
//!   corners, with the opacity of its fill;
//! - the outline pool ([`Scene::outlines`]): each outline of the chapter one time;
//! - the clocks ([`RateClock`]) and the tables of the rates that are not built in;
//! - the pictures: the size and the hash of each file (PNG, JPEG, WebP, GIF or SVG), one time
//!   each. The files are not in the bytes of the scene: who draws it gets them by their hash.
//!
//! Each time is in seconds from the start of the chapter: the scene has no frame rate.
//!
//! **Segments.** A segment draws its layer after its time `from`, up to the `from` of the next
//! one (the first one also before its `from`). Its kind says what it stores, and what the sampler
//! computes ([`SegmentKind`]):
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
//! - `keys`: the key shapes of a leaf that code changes (an updater, `alwaysRedraw`, an animation
//!   that JS drives, or a second writer of a declared leaf): each has its progress, an outline with
//!   its place, and a paint ([`ShapeKey`]). Between two keys, each point and the paint go on a
//!   line, as in a `morph`. Where the shape changes in one step (another number of points, another
//!   letter), there is no line: the first key draws until the middle of that step, then the second.
//!   The recorder keeps only the keys that the movement needs (`keys.rs`).
//!
//! A segment of an animation has a clock and the lag of its leaf: its progress `u` at a time is
//! `rate(clamp(a × clock − b))`. The clock of a `keys` segment is the time of its play, and its rate
//! is the curve that all the animations of the play share, if they have one.
//!
//! **Outlines.** An outline is stored one time for the whole chapter, relative to its first
//! point, and a segment keeps the place of that point ([`Placed`]). So equal dots, or a letter
//! that shows many times, are one outline.

use std::collections::HashMap;
use std::rc::Rc;

use aula_mobject::camera_effect::CameraEffect;
use aula_mobject::declare::Window;
use aula_mobject::declare::{DeclaredKind, DeclaredSegment};
use aula_mobject::rate::Rate;
use aula_mobject::{FRAME_HEIGHT, ImageFile, Mob, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_timing::FPS;
use sha2::{Digest, Sha256};

use crate::keys::{fit, r3};
use crate::record::{Bez, Look, Recording, Span, bez_paths, cap, join, px};

/// One path of an outline, in pixels: the start point, then three points (two handles and the
/// end) for each cubic. A closed path ends with the cubic back to its start.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct OutlinePath {
    /// Whether the path is closed.
    pub closed: bool,
    /// The start, then the handles and the end of each cubic.
    pub points: Vec<[f32; 2]>,
}

/// The paths of a shape: a fill fills them all with the non-zero rule, and a stroke strokes each.
pub type Outline = Vec<OutlinePath>;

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

/// The ends of the lines of a stroke: 1 butt, 2 round, 3 square.
pub type Cap = u8;
/// The joins of the lines of a stroke: 1 miter (limit 10), 2 round, 3 bevel.
pub type Join = u8;

/// The progress of a segment of an animation: `u = rate(clamp(a × clock − b))`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Timing {
    /// The clock, in [`Scene::clocks`].
    pub clock: u32,
    /// The factor of the clock.
    pub a: f64,
    /// The offset.
    pub b: f64,
    /// The rate (`RATE_TABLE`).
    pub rate: u32,
}

/// A rate of a scene that has this bit is the table of that number in [`Scene::rates`]; else it
/// is a built-in rate ([`aula_mobject::rate::Named::id`]).
pub(crate) const RATE_TABLE: u32 = 1 << 31;

/// The rate of the clock of a loop: the value of the clock is the part after the point of
/// `a × parent − b`, which has no limits. So it goes from 0 to 1 again and again.
pub(crate) const RATE_LOOP: u32 = 1 << 30;

/// The place of an outline of a `transform` segment at one end: the points of the frame are
/// `turn(angle about centre) · (scale × point + position)`.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct OutlinePlace {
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
pub enum SegmentKind {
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
        ends: [OutlinePlace; 2],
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
    /// The key shapes of a leaf that code changes, in the order of their progress: two or more.
    Keys {
        /// The keys.
        keys: Vec<ShapeKey>,
        /// Its progress.
        timing: Timing,
    },
}

/// A key shape of a `keys` segment. The outline is relative to its first point, so the keys of a
/// shape that only moves have the same outline.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ShapeKey {
    /// The progress of the segment where the shape is this one.
    pub at: f64,
    /// The shape changes in one step after this key: there is no line to the next one.
    pub step: bool,
    /// The outline.
    pub outline: Placed,
    /// The paint.
    pub paint: Paint,
}

impl SegmentKind {
    /// The outlines that it names in the pool, to change.
    pub(crate) fn outlines_mut(&mut self) -> Vec<&mut u32> {
        match self {
            SegmentKind::Hold { outline, .. }
            | SegmentKind::Partial { outline, .. }
            | SegmentKind::BorderFill { outline, .. } => vec![&mut outline.outline],
            SegmentKind::Transform { outline, .. } => vec![outline],
            SegmentKind::Morph { ends, .. } => ends.iter_mut().map(|p| &mut p.outline).collect(),
            SegmentKind::Along { outline, route, .. } => {
                vec![&mut outline.outline, &mut route.outline]
            }
            SegmentKind::Keys { keys, .. } => {
                keys.iter_mut().map(|k| &mut k.outline.outline).collect()
            }
        }
    }

    /// Its progress, to change; none for a hold.
    pub(crate) fn timing_mut(&mut self) -> Option<&mut Timing> {
        match self {
            SegmentKind::Hold { .. } => None,
            SegmentKind::Transform { timing, .. }
            | SegmentKind::Morph { timing, .. }
            | SegmentKind::Partial { timing, .. }
            | SegmentKind::BorderFill { timing, .. }
            | SegmentKind::Along { timing, .. }
            | SegmentKind::Keys { timing, .. } => Some(timing),
        }
    }
}

/// A segment of a layer: it draws the layer after its time `from`.
#[derive(Clone, Debug, PartialEq)]
pub struct Segment {
    /// The time after which it draws the layer (the first segment of a layer
    /// also before it).
    pub from: f64,
    /// What it stores.
    pub kind: SegmentKind,
}

/// A shape layer: its segments, and the ends and joins of its stroke.
#[derive(Clone, Debug, PartialEq)]
pub struct ShapeLayer {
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
    /// The clock of the loop, in [`Scene::clocks`]; its rate is `RATE_LOOP`.
    pub(crate) clock: u32,
    /// The segments of the three points, in time order: no `partial` and no `border-fill`.
    segments: Vec<Segment>,
}

/// An area of the light or of the focus of the camera ([`aula_mobject::camera_effect`]): the sampler
/// gives all the areas of a time to the painter as one effect. The outline is the area. The opacity of
/// the fill is how strong the effect is, 0 to 1, and the width of the stroke is that of the soft edge.
#[derive(Clone, Debug, PartialEq)]
pub struct AreaLayer {
    /// The effect.
    pub(crate) effect: CameraEffect,
    /// The segments of the area, in time order.
    segments: Vec<Segment>,
}

/// What a layer draws.
#[derive(Clone, Debug, PartialEq)]
pub enum Content {
    /// An outline, filled and stroked.
    Shape(ShapeLayer),
    /// A picture.
    Picture(PictureLayer),
    /// The place of a loop.
    Loop(LoopLayer),
    /// An area of an effect of the camera.
    Area(AreaLayer),
}

impl Content {
    /// The segments of the layer, in time order.
    pub(crate) fn segments(&self) -> &[Segment] {
        match self {
            Content::Shape(shape) => &shape.segments,
            Content::Picture(picture) => &picture.segments,
            Content::Loop(l) => &l.segments,
            Content::Area(area) => &area.segments,
        }
    }

    /// The segments of the layer, to change.
    pub(crate) fn segments_mut(&mut self) -> &mut Vec<Segment> {
        match self {
            Content::Shape(shape) => &mut shape.segments,
            Content::Picture(picture) => &mut picture.segments,
            Content::Loop(l) => &mut l.segments,
            Content::Area(area) => &mut area.segments,
        }
    }
}

/// Where a layer is. A frame draws the world, then the zoomed display, then screen space.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Space {
    /// The world: the camera and the ambient motion move it. The zoomed display shows it a second
    /// time, also the small frame.
    World,
    /// A member of the zoomed display, which does not show it.
    ZoomedMember,
    /// The zoomed display (`s.zoomedDisplay`). The first three vertices of its outline are its top
    /// right, its top left and its bottom left corner. After its fill, the part of the world in
    /// [`Scene::zoomed_frame`] is drawn between these corners and in the outline, with the opacity of
    /// the fill.
    ZoomedDisplay,
    /// The screen: nothing moves it, and no effect changes it.
    Screen,
}

/// One layer: what it draws, and when.
#[derive(Clone, Debug, PartialEq)]
pub struct Layer {
    /// It shows from this time.
    pub start: f64,
    /// It shows to just before this time.
    pub stop: f64,
    /// Where it is. Of an area of the light or of the focus, where the area is: the effect is always on
    /// the world.
    pub space: Space,
    /// The loop layer that it is in, by its place in [`Scene::layers`]; none for a layer of the
    /// frame. The two show at the same times.
    pub parent: Option<u32>,
    /// What it draws.
    pub content: Content,
}

/// A picture of the scene. The scene has its size and the hash of its file, and not the file.
#[derive(Clone, Debug, PartialEq)]
pub struct Picture {
    /// The SHA-256 of the bytes of `file`.
    pub(crate) hash: [u8; 32],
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

/// A key of the ambient motion: at the time `at`, the anchor (the centre of the frame) goes to
/// `position` and the content is scaled by `scale`; it eases to the next key on the cubic
/// Bézier `ease` ([`aula_stage::ambient_motion::ease`]).
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AmbientMotionKey {
    /// The time.
    pub(crate) at: f64,
    /// Where the centre of the frame goes, in pixels.
    pub(crate) position: [f64; 2],
    /// The scale of the content.
    pub(crate) scale: f64,
    /// The ease to the next key: `x1`, `y1`, `x2`, `y2`.
    pub(crate) ease: [f64; 4],
}

/// A rectangle of the scene that the camera or the zoomed display shows, in the pixels of the full picture.
/// That of the camera has the shape of the frame.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct View {
    /// Its centre.
    pub(crate) centre: [f32; 2],
    /// Its width.
    pub width: f32,
    /// Its height.
    pub(crate) height: f32,
}

impl View {
    /// The full picture.
    pub(crate) const FULL: View = View {
        centre: [PIXEL_WIDTH as f32 / 2.0, PIXEL_HEIGHT as f32 / 2.0],
        width: PIXEL_WIDTH as f32,
        height: (FRAME_HEIGHT * SCALE) as f32,
    };
}

/// A key of a view.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct ViewKey {
    /// The progress of the segment where the view is this one.
    pub(crate) at: f64,
    /// The view.
    pub(crate) view: View,
}

/// How a view moves in a segment ([`ViewSegment`]). The centre, the width and the height go on a line.
#[derive(Clone, Debug, PartialEq)]
pub enum ViewKind {
    /// It stays.
    Hold(View),
    /// It goes from the first view to the second one.
    Move {
        /// Where it is at `u` = 0 and at `u` = 1.
        ends: [View; 2],
        /// Its progress.
        timing: Timing,
    },
    /// Code moves it (an updater, or an animation with another way than a line): its keys, in the
    /// order of their progress.
    Keys {
        /// The keys.
        keys: Vec<ViewKey>,
        /// Its progress.
        timing: Timing,
    },
}

/// A segment of the view of the camera or of the zoomed camera: it says where the view is after the time
/// `from` (the first one also before it).
#[derive(Clone, Debug, PartialEq)]
pub struct ViewSegment {
    /// The time.
    pub(crate) from: f64,
    /// How the view moves.
    pub kind: ViewKind,
}

/// The parent of a root clock: the time.
pub const TIME: u32 = u32::MAX;

/// A clock: its value at a time is `rate(clamp(a × parent − b))`, where `parent` is the value of
/// clock `parent`, or the time ([`TIME`]). The clock of a loop has the rate
/// `RATE_LOOP` and the parent [`TIME`], also in another loop: a round is real time.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct RateClock {
    /// The clock that it follows, or [`TIME`].
    pub parent: u32,
    /// The factor.
    pub a: f64,
    /// The offset.
    pub b: f64,
    /// The rate (`RATE_TABLE`).
    pub rate: u32,
}

/// The scene of one chapter ([the module](self)).
#[derive(Clone, Debug, PartialEq)]
pub struct Scene {
    /// The width of the frame in pixels.
    pub width: u32,
    /// The height of the frame in pixels.
    pub height: u32,
    /// The length.
    pub seconds: f64,
    /// The seconds of the fade of world space at the end ([`crate::Sampler::frame`]); 0: no fade.
    pub end_fade: f64,
    /// The colour behind everything: red, green, blue, 0 to 1.
    pub background: [f32; 3],
    /// The keys of the ambient motion; none: no ambient motion.
    pub ambient_motion: Vec<AmbientMotionKey>,
    /// Where the camera frame is, in time order; none: the full picture for the whole chapter.
    pub camera_frame: Vec<ViewSegment>,
    /// Where the small frame of the zoomed camera is, in time order; none: the full picture for the whole
    /// chapter, or no zoomed camera.
    pub zoomed_frame: Vec<ViewSegment>,
    /// The layers, from bottom to top.
    pub layers: Vec<Layer>,
    /// The outline pool: each outline of the chapter one time, relative to its first point.
    pub outlines: Vec<Outline>,
    /// The clocks.
    pub clocks: Vec<RateClock>,
    /// The tables of the rates that are not built in ([`aula_mobject::rate::TABLE`] values each).
    pub rates: Vec<Vec<f32>>,
    /// The pictures.
    pub pictures: Vec<Picture>,
}

/// The outlines of a chapter, each one time, in the words of the scene ([`Scene::outlines`]).
#[derive(Clone, Default)]
pub(crate) struct Outlines {
    /// The words of the outlines, one after another (the form of [`crate::binary`]).
    words: Vec<u32>,
    /// Where each outline starts in `words`, and the end of the last.
    starts: Vec<u32>,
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
        for b in paths {
            words.push(if b.v.is_empty() { 0 } else { (1 + 3 * b.curves()) as u32 });
            words.push(u32::from(b.closed));
            b.points(|p| point(p, words));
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
            out.push(OutlinePath { closed, points: pts });
        }
        out
    }
}

/// The fill (r, g, b, opacity) and the stroke (r, g, b, opacity, width in pixels) of `style`, as
/// the paint of a segment. The sampler takes an opacity at most 1, and draws a stroke when its
/// opacity and its width are above 0, as the look of a leaf does.
fn style_paint(s: &aula_mobject::Style) -> Paint {
    let (fill, stroke) = (s.fill, s.stroke);
    let width = s.stroke_width * 0.01 * SCALE;
    let stroke = [stroke.r, stroke.g, stroke.b, s.stroke_opacity, width];
    let fill = [fill.r, fill.g, fill.b, s.fill_opacity];
    std::array::from_fn(|k| if k < 4 { fill[k] } else { stroke[k - 4] } as f32)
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
        letter: 0,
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
    pub(crate) fn segment_of(&mut self, seg: &DeclaredSegment) -> (SegmentKind, Look) {
        let timing = Timing { clock: seg.clock, a: seg.a, b: seg.b, rate: self.rate_id(&seg.rate) };
        let (kind, mut look) = match &seg.kind {
            DeclaredKind::Morph { start, end, from, to, arc } => {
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
                        SegmentKind::Hold { outline: self.outlines.add(&a), paint: paint[0] }
                    }
                    Some(m) => {
                        let placed = self.outlines.add(&a);
                        let at = placed.at.map(f64::from);
                        let end = [m[0] * at[0] + m[2], m[1] * at[1] + m[3]];
                        SegmentKind::Transform {
                            outline: placed.outline,
                            centre: [0.0, 0.0],
                            ends: [
                                OutlinePlace { position: placed.at, scale: [1.0, 1.0], angle: 0.0 },
                                OutlinePlace {
                                    position: end.map(|x| x as f32),
                                    scale: [m[0] as f32, m[1] as f32],
                                    angle: 0.0,
                                },
                            ],
                            paint,
                            timing,
                        }
                    }
                    None => SegmentKind::Morph {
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
            DeclaredKind::Rotate { path, style, about, angle } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let placed = self.outlines.add(&a);
                let start = OutlinePlace { position: placed.at, scale: [1.0, 1.0], angle: 0.0 };
                let kind = SegmentKind::Transform {
                    outline: placed.outline,
                    centre: px(*about).map(|x| x as f32),
                    // The frame has y up and the pixels y down: a turn goes the other way.
                    ends: [start, OutlinePlace { angle: -*angle as f32, ..start }],
                    paint: [style_paint(style); 2],
                    timing,
                };
                (kind, look_of_style(a, style))
            }
            DeclaredKind::Partial { path, style, window } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let kind = SegmentKind::Partial {
                    outline: self.outlines.add(&a),
                    window: *window,
                    paint: style_paint(style),
                    timing,
                };
                (kind, look_of_style(a, style))
            }
            DeclaredKind::BorderFill { path, border, fill } => {
                let mut a = Vec::new();
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                let kind = SegmentKind::BorderFill {
                    outline: self.outlines.add(&a),
                    paint: [style_paint(border), style_paint(fill)],
                    timing,
                };
                (kind, look_of_style(a, border))
            }
            DeclaredKind::Along { path, style, route, centre } => {
                let (mut a, mut r) = (Vec::new(), Vec::new());
                bez_paths(&path.subpaths, &mut self.pool, &mut a);
                bez_paths(&route.subpaths, &mut self.pool, &mut r);
                let kind = SegmentKind::Along {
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
        look.image = seg.leaf.image_file();
        look.letter = seg.leaf.letter();
        (kind, look)
    }

    /// Gives the vectors of `paths` back to the pool of looks.
    fn give_paths(&mut self, paths: Vec<Bez>) {
        self.pool.give_paths(paths);
    }

    /// The layers of the recording, from bottom to top, with their times in output frames
    /// ([`in_seconds`] gives those of the scene), each with its leaf
    /// ([`aula_mobject::Mob::id`]), the pictures that they name, and the outlines of the scene: those
    /// that a layer draws, in the order of the layers. A span that is open ends at the end of the
    /// recording. The pictures are in the order of the layers that name them first.
    pub(crate) fn layers(&self) -> (Vec<(Layer, usize)>, Vec<Picture>, Outlines) {
        let mut layers: Vec<(Layer, usize)> = Vec::new();
        let mut pictures: Vec<Picture> = Vec::new();
        for s in self.order.iter() {
            let span = &self.spans[s];
            if self.is_view(span.leaf) {
                continue;
            }
            // The recorded step after its last one, and the frame after its last one.
            let (end, stop) = match self.open.get(&span.leaf) == Some(&s) {
                true => (self.times.len(), self.end.max(1)),
                false => (span.end, self.shown(span.end)),
            };
            let start = self.shown(span.start);
            if stop <= start {
                continue;
            }
            let layer = Layer {
                start: start as f64,
                stop: stop as f64,
                space: self.space(span.leaf),
                parent: None,
                content: self.content(span, end, &mut pictures),
            };
            layers.push((layer, span.leaf));
            self.round_of(span, &mut layers, &mut pictures);
        }
        let mut outlines = Outlines::default();
        let mut places: Vec<Option<u32>> = vec![None; self.outlines.len()];
        let segments = layers.iter_mut().flat_map(|(layer, _)| layer.content.segments_mut());
        for id in segments.flat_map(|segment| segment.kind.outlines_mut()) {
            *id = *places[*id as usize]
                .get_or_insert_with(|| outlines.intern(self.outlines.words_of(*id).0));
        }
        (layers, pictures, outlines)
    }

    /// The content of the layer of `span`, whose last recorded step is before `end`.
    fn content(&self, span: &Span, end: usize, pictures: &mut Vec<Picture>) -> Content {
        let shown = span.parts.partition_point(|part| part.start < end);
        let segments = span.parts[..shown]
            .iter()
            .enumerate()
            .map(|(k, part)| Segment {
                from: if k == 0 { f64::NEG_INFINITY } else { self.times[part.start - 1] },
                kind: part.kind.clone(),
            })
            .collect();
        let [cap, join] = span.ends;
        if let Some(effect) = span.effect {
            return Content::Area(AreaLayer { effect, segments });
        }
        match (&span.image, span.run) {
            (Some(file), _) => {
                Content::Picture(PictureLayer { picture: picture_of(pictures, file), segments })
            }
            (None, Some(run)) => Content::Loop(LoopLayer { clock: self.runs[run].clock, segments }),
            (None, None) => Content::Shape(ShapeLayer { segments, cap, join }),
        }
    }

    /// Adds the layers of the round of the loop of `span` after its own layer, the last one of
    /// `layers`.
    fn round_of(&self, span: &Span, layers: &mut Vec<(Layer, usize)>, pictures: &mut Vec<Picture>) {
        let Some(run) = span.run else { return };
        let at = layers.len() as u32 - 1;
        let Layer { start, stop, space, .. } = layers[at as usize].0;
        for layer in &self.runs[run].layers {
            let mut layer = Layer {
                start,
                stop,
                space,
                parent: Some(layer.parent.map_or(at, |p| at + 1 + p)),
                content: layer.content.clone(),
            };
            if let Content::Picture(p) = &mut layer.content {
                p.picture = picture_of(pictures, &self.files[p.picture as usize]);
            }
            layers.push((layer, span.leaf));
        }
    }

    /// Where the leaf `id` is.
    fn space(&self, id: usize) -> Space {
        match &self.zoomed {
            _ if self.fixed_in_frame.contains(&id) => Space::Screen,
            Some(zoomed) if zoomed.display.id() == id => Space::ZoomedDisplay,
            _ if self.zoomed_members.contains(&id) => Space::ZoomedMember,
            _ => Space::World,
        }
    }

    /// Where the camera frame is ([`Recording::view_segments`]).
    fn camera_frame(&self) -> Vec<ViewSegment> {
        self.view_segments(self.camera_frame.as_ref())
    }

    /// Where the view of the zoomed camera is ([`Recording::view_segments`]).
    fn zoomed_frame(&self) -> Vec<ViewSegment> {
        self.view_segments(self.zoomed.as_ref().map(|zoomed| &zoomed.view))
    }

    /// Where the view `frame` is, in seconds; none when it stays at the full picture.
    fn view_segments(&self, frame: Option<&Mob>) -> Vec<ViewSegment> {
        let Some(frame) = frame else { return Vec::new() };
        let mut segments = Vec::new();
        for span in self.spans.iter().filter(|span| span.leaf == frame.id()) {
            for part in &span.parts {
                // Before the first use of the camera frame, the screen shows the full picture.
                if segments.is_empty() && part.start > 0 {
                    let kind = ViewKind::Hold(View::FULL);
                    segments.push(ViewSegment { from: f64::NEG_INFINITY, kind });
                }
                let before = part.start.checked_sub(1);
                let from = before.map_or(f64::NEG_INFINITY, |step| self.times[step] / FPS);
                segments.push(ViewSegment { from, kind: self.view_kind(&part.kind) });
            }
        }
        segments.dedup_by(|b, a| a.kind == b.kind && matches!(a.kind, ViewKind::Hold(_)));
        if segments.iter().all(|s| s.kind == ViewKind::Hold(View::FULL)) {
            segments.clear();
        }
        segments
    }

    /// The way of a view in a part of its span: the parts of a leaf have its corners.
    fn view_kind(&self, kind: &SegmentKind) -> ViewKind {
        let view = |outline: &Placed| {
            let at = outline.at;
            self.view(outline.outline, |p| [p[0] + at[0], p[1] + at[1]])
        };
        match kind {
            SegmentKind::Hold { outline, .. } => ViewKind::Hold(view(outline)),
            SegmentKind::Transform { outline, ends, timing, .. } => {
                let ends = ends.map(|OutlinePlace { position, scale, .. }| {
                    self.view(*outline, |p| [0, 1].map(|k| scale[k] * p[k] + position[k]))
                });
                ViewKind::Move { ends, timing: *timing }
            }
            SegmentKind::Morph { ends, timing, .. } => {
                ViewKind::Move { ends: [view(&ends[0]), view(&ends[1])], timing: *timing }
            }
            SegmentKind::Keys { keys, timing } => {
                let keys =
                    keys.iter().map(|k| ViewKey { at: k.at, view: view(&k.outline) }).collect();
                ViewKind::Keys { keys, timing: *timing }
            }
            SegmentKind::Partial { .. }
            | SegmentKind::BorderFill { .. }
            | SegmentKind::Along { .. } => {
                unreachable!("an animation declares only the straight moves of a view")
            }
        }
    }

    /// The view between the corners of outline `id`, each placed by `place`: its first three vertices
    /// are the top right, the top left and the bottom left corner.
    fn view(&self, id: u32, place: impl Fn([f32; 2]) -> [f32; 2]) -> View {
        // The number of paths, the points and the closed flag of the first path, then its points.
        // The vertices are three points apart.
        let words = self.outlines.words_of(id).0;
        let corner = |k: usize| {
            let at = 3 + 6 * k;
            place([f32::from_bits(words[at]), f32::from_bits(words[at + 1])])
        };
        let (right, below) = (corner(0), corner(2));
        let centre = [(right[0] + below[0]) / 2.0, (right[1] + below[1]) / 2.0];
        let view = View { centre, width: right[0] - below[0], height: below[1] - right[1] };
        // An outline has its points to 0.001 px: a frame on the full picture is the full picture.
        let close = |a: f32, b: f32| (a - b).abs() <= 0.002;
        let full = View::FULL;
        if close(centre[0], full.centre[0])
            && close(centre[1], full.centre[1])
            && close(view.width, full.width)
            && close(view.height, full.height)
        {
            return full;
        }
        view
    }

    /// The keys of the ambient motion, in pixels.
    fn ambient_motion_keys(&self) -> Vec<AmbientMotionKey> {
        let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
        self.ambient_motion
            .iter()
            .map(|k| AmbientMotionKey {
                at: k.frame as f64 / FPS,
                position: [cx + k.view.shift[0] * SCALE, cy - k.view.shift[1] * SCALE],
                scale: 1.0 + k.view.zoom,
                ease: k.ease,
            })
            .collect()
    }

    /// The clocks of the scene: a root clock goes from 0 to 1 over the output times of the
    /// steps of its animation.
    fn scene_clocks(&self) -> Vec<RateClock> {
        use crate::record::ClockParent;
        self.clocks
            .iter()
            .map(|c| match c.parent {
                ClockParent::Clock(parent) => RateClock { parent, a: c.a, b: c.b, rate: c.rate },
                ClockParent::Loop { first, seconds, start_at } => {
                    // The loop comes onto the screen at the end of the step before, or at the start
                    // of the chapter: output frame 0 shows the end of the first 1/60 second.
                    let start = first.checked_sub(1).map_or(-1.0, |before| self.times[before]);
                    let frames = seconds * FPS;
                    let b = start / frames - start_at;
                    RateClock { parent: TIME, a: 1.0 / seconds, b, rate: RATE_LOOP }
                }
                ClockParent::Root { first, count } => {
                    // Step `first + k` shows the progress `(k + 1) / count`, and the times of
                    // the steps of one play are on a line.
                    let time = |f: usize| self.times.get(f).copied().unwrap_or(f64::NAN);
                    let last = time(first + count - 1);
                    let before = if count >= 2 {
                        time(first) - (last - time(first)) / (count - 1) as f64
                    } else if first > 0 {
                        time(first - 1)
                    } else {
                        time(first) - 1.0
                    };
                    let span = last - before;
                    if span.is_finite() && span > 0.0 {
                        RateClock { parent: TIME, a: FPS / span, b: before / span, rate: c.rate }
                    } else {
                        // A play that drew no frame: it is at its end.
                        RateClock { parent: TIME, a: 0.0, b: -1.0, rate: c.rate }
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
            seconds: self.end.max(1) as f64 / FPS,
            end_fade: self.end_fade as f64 / FPS,
            background: background.map(|c| c as f32),
            ambient_motion: self.ambient_motion_keys(),
            camera_frame: self.camera_frame(),
            zoomed_frame: self.zoomed_frame(),
            layers: layers.into_iter().map(|(layer, _)| in_seconds(layer)).collect(),
            outlines: (0..pool.len() as u32).map(|k| pool.outline(k)).collect(),
            clocks: self.scene_clocks(),
            rates: self.tables.clone(),
            pictures,
        }
    }

    /// The bytes of [`Recording::scene`] ([`Scene::to_bytes`]).
    pub fn scene_bytes(&self, background: [f64; 3]) -> Vec<u8> {
        self.scene_file(background).0
    }

    /// The bytes of [`Recording::scene`], and its pictures: the bytes have only their hashes.
    pub fn scene_file(&self, background: [f64; 3]) -> (Vec<u8>, Vec<Picture>) {
        let (mut bytes, pictures) = self.scene_without_reach(background);
        crate::binary::save_reach(&mut bytes);
        (bytes, pictures)
    }

    /// [`Recording::scene_file`] with zeros for the largest scale of each picture: the search of the scale takes time, and
    /// a check does not read it.
    pub(crate) fn scene_without_reach(&self, background: [f64; 3]) -> (Vec<u8>, Vec<Picture>) {
        let (layers, pictures, pool) = self.layers();
        let head = crate::binary::Head {
            width: PIXEL_WIDTH,
            height: PIXEL_HEIGHT,
            seconds: self.end.max(1) as f64 / FPS,
            end_fade: self.end_fade as f64 / FPS,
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
            &self.ambient_motion_keys(),
            [&self.camera_frame(), &self.zoomed_frame()],
            // Each layer is freed when it is written.
            layers.into_iter().map(|(layer, _)| in_seconds(layer)),
            &pools,
            &pictures,
        );
        (bytes, pictures)
    }
}

/// `layer` of [`Recording::layers`] with its times in seconds. The layers in a loop have the times of
/// their round, which are parts of it.
fn in_seconds(mut layer: Layer) -> Layer {
    (layer.start, layer.stop) = (layer.start / FPS, layer.stop / FPS);
    if layer.parent.is_none() {
        layer.content.segments_mut().iter_mut().for_each(|segment| segment.from /= FPS);
    }
    layer
}

/// The place of the picture of `file` in `pictures`, which gets it when it is a new one.
fn picture_of(pictures: &mut Vec<Picture>, file: &Rc<ImageFile>) -> u32 {
    let at = pictures.iter().position(|p| *p.file == **file).unwrap_or_else(|| {
        pictures.push(Picture::of(file.clone()));
        pictures.len() - 1
    });
    at as u32
}

#[cfg(test)]
mod tests {

    use aula_mobject::shapes::rectangle;
    use aula_mobject::{Color, Mob};

    use super::*;

    fn scene(r: &Recording) -> Scene {
        r.scene([0.0, 0.0, 0.0])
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
    fn a_picture_is_a_picture_layer_with_its_file() {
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
        let view = crate::SceneView::new(&bytes).unwrap();
        let picture = view.picture(0);
        assert_eq!((picture.width, picture.height), (200, 100));
        assert_eq!(
            picture.name(),
            "039058c6f2c0cb492c533b0a4d14ef77cc0f78abccced5287d84a1a2011cfb81"
        );
        assert_eq!([picture.reach], *crate::sample::picture_reach(&view));
        assert!(picture.reach[0] > 0.0 && picture.reach[1] > 0.0, "{:?}", picture.reach);
        let Content::Picture(p) = &s.layers[0].content else { panic!("a picture layer") };
        assert_eq!(p.picture, 0);
        // One outline, at two places.
        assert_eq!((p.segments.len(), s.outlines.len()), (2, 1));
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

    /// The bytes of a scene: a moving, stroked and filled rectangle that morphs into a circle on a
    /// compressed tape.
    #[test]
    fn the_scene_has_these_exact_bytes() {
        use aula_mobject::anim::{Stage, replacement_transform};
        use aula_mobject::shapes::circle;
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 0.5).set_stroke(
            Color::hex("#EBB24C"),
            4.0,
            1.0,
        );
        let round = circle(0.5).set_fill(Color::hex("#00FF00"), 1.0).shift([1.0, 0.5]);
        let mut stage = Stage::of(vec![rect.clone()]);
        let mut r = Recording::default();
        r.record(stage.mobjects(), Some(0.0));
        let mut anim = replacement_transform(&rect, &round);
        anim.0.begin(&mut stage);
        r.steps(4, None);
        for k in 1..=4 {
            anim.0.interpolate(f64::from(k) / 4.0, &mut stage);
            r.record(stage.mobjects(), None);
        }
        r.played();
        anim.0.finish(&mut stage);
        let times: Vec<f64> = (1..=4).map(|k| 1.0 + f64::from(k) * 0.75).collect();
        r.retime(&times);
        r.record(stage.mobjects(), Some(4.0));
        let bytes = r.scene([0.1, 0.2, 0.3]).to_bytes();
        let fixture = concat!(env!("CARGO_MANIFEST_DIR"), "/fixtures/morph.scene");
        if std::env::var_os("UPDATE_SNAPSHOTS").is_some() {
            std::fs::write(fixture, &bytes).unwrap();
        }
        assert!(bytes == include_bytes!("../fixtures/morph.scene"), "the bytes changed");
    }
}
