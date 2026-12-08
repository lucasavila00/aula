//! Recording a chapter frame by frame.
//!
//! The [`Recorder`] is the engine's frame sink: on every frame it reads each drawn
//! family member (a "leaf": a node with points) and keeps its look (outline in pixels,
//! fill, stroke) only when it changes. A leaf on screen for a stretch of frames is one span,
//! and one layer of the scene ([`crate::scene`]):
//!
//! - the outline as bezier paths, the fill and stroke colours and opacities;
//! - a change that only moves or scales the outline becomes keys of the layer transform
//!   (position, scale), so moving text keeps one path per glyph;
//! - any other change keys the path itself. Consecutive frames interpolate linearly only when
//!   both use the same encoding (`Encoding::joins`); else the earlier one holds until the next
//!   frame.
//!
//! A span does not keep each look. Looks with the same paths and points whose points are on one
//! straight line are a [`Line`]: the span keeps the first look and the farthest look of the line,
//! and for each change only its place on the line and its fill and stroke. A look that is not on
//! the line starts a new line. A straight morph (`start + w × (end − start)` for each point, with
//! any rate function and lag) is one line, so the recording of a move does not grow with its
//! frames (#861).
//!
//! Layers keep the engine's drawing order. Text is already glyph outlines, so there are no text
//! layers or fonts. A picture ([`aula_core::Kind::Image`]) is a picture layer with the bytes of
//! its file; its position, rotation, scale and opacity are keys from the four corners of its
//! path.
//!
//! **Times.** Each recorded frame has its time on the output frame grid. Outside a move, it is
//! a whole frame. A move runs once and records each of its parts on a tape that is never
//! shorter than the part. When the move ends, the engine compresses each part to its final
//! length ([`FrameSink::retime`]): the frames of the tape get times between whole frames, and
//! the last frame of each part lands on the last whole frame of the part. A key keeps the
//! time of its frame. Layer in and out points round up to the next whole frame, and so does a
//! hold key when no key follows it before that frame: an instant change stays on the
//! grid. A property keeps one key for each output frame at most, and a second one only
//! where a hold needs it. A linear key that lies within a small error of the line between
//! its kept neighbours is left out ([`crate::keys`]). The leaves of an
//! object on the real clock ([`aula_core::Clock::Real`]) keep their place and their look on the
//! tape; the engine gives their looks at whole frames after the move ([`FrameSink::real`]).
//!
//! **Lifetime.** A leaf is known by its serial number ([`Mob::id`]): the recording keeps no
//! node. When a span is closed and the times of its frames are final (its leaf left the stage,
//! and its move ended), the recording writes its layer ([`crate::scene::Layer`], in `f32`) and
//! frees its looks. So the memory of a long chapter is the layers that it wrote and the looks
//! of the leaves on screen, not every look of the chapter.
//!
//! **Cost.** A frame reads only the nodes written since the frame before it
//! ([`aula_core::take_written`]): a leaf that no one wrote looks as it did. The recording walks
//! the stage only when its list or the children of a node changed ([`aula_core::structure`]),
//! or when a written leaf starts or stops to draw or changes its place in the drawing order. So
//! a frame where few leaves move costs those leaves, not the stage. The drawing order of the
//! spans is a linked list ([`Order`]).
//!
//! **The camera.** The camera mode of a chapter ([`aula_engine::camera`]) moves the content over
//! the chapter. The engine gives its keys ([`FrameSink::camera`]), and the leaves of the chrome
//! ([`FrameSink::chrome`]), which the camera does not move.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use aula_core::limits::{Breach, grouped};
use aula_core::{ImageFile, Mob, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_engine::FrameSink;
use aula_engine::camera::Key;

use crate::keys::Keying;
use crate::scene::{Content, Layer, Picture, PictureKind};

pub(crate) type Pt = [f64; 2];

/// The most shapes of the content (not the chrome) in one frame. A frame of 854 × 480 pixels
/// cannot show more marks than this as separate shapes.
pub const SHAPES: usize = 20_000;
/// The most bytes of the looks that the recording of one chapter keeps. The engine is wasm32:
/// 4 GB for the recording, the scene and its copy.
pub const RECORDING_BYTES: usize = 1 << 30;

/// The bytes that the recording keeps for `look` (an estimate: the points and the vectors).
fn look_bytes(look: &Look) -> usize {
    96 + look.paths.iter().map(|b| 80 + 3 * size_of::<Pt>() * b.v.len()).sum::<usize>()
}

/// One closed or open bezier path (pixels, y down; tangents relative to
/// their vertex).
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Bez {
    pub(crate) v: Vec<Pt>,
    pub(crate) i: Vec<Pt>,
    pub(crate) o: Vec<Pt>,
    pub(crate) closed: bool,
}

/// What a leaf looks like on one frame.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Look {
    pub(crate) paths: Vec<Bez>,
    /// r, g, b, opacity.
    pub(crate) fill: [f64; 4],
    /// r, g, b, opacity, width in pixels.
    pub(crate) stroke: [f64; 5],
    /// The line cap and the line join (`cap` and `join`).
    pub(crate) ends: [u8; 2],
    /// The file of a picture: its path has the four corners that place it.
    pub(crate) image: Option<Rc<ImageFile>>,
}

pub(crate) fn px(p: Pt) -> Pt {
    [PIXEL_WIDTH as f64 / 2.0 + p[0] * SCALE, PIXEL_HEIGHT as f64 / 2.0 - p[1] * SCALE]
}

pub(crate) fn sub(a: Pt, b: Pt) -> Pt {
    [a[0] - b[0], a[1] - b[1]]
}

pub(crate) fn near(a: Pt, b: Pt) -> bool {
    (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
}

pub(crate) fn look(m: &Mob, pool: &mut Pool) -> Option<Look> {
    look_of(m, false, pool)
}

/// The look of a leaf on the real clock: as [`look`], but a leaf that draws nothing now keeps
/// its paths, with no fill and no stroke. Its layer stays, so the looks after its move
/// continue it.
pub(crate) fn held_look(m: &Mob, pool: &mut Pool) -> Look {
    look_of(m, true, pool).unwrap_or_else(|| Look {
        paths: vec![],
        fill: [0.0; 4],
        stroke: [0.0; 5],
        ends: [cap(m.node().style.cap), join(m.node().style.joint)],
        image: m.image_file(),
    })
}

/// The look of `m`; with `hidden`, also when it draws nothing (with no fill and no stroke).
pub(crate) fn look_of(m: &Mob, hidden: bool, pool: &mut Pool) -> Option<Look> {
    let n = m.node();
    if n.path.is_empty() && !hidden {
        return None;
    }
    let s = n.style;
    let image = m.image_file();
    let fill = s.fill_opacity > 0.0;
    let stroke = image.is_none() && s.stroke_width > 0.0 && s.stroke_opacity > 0.0;
    if !fill && !stroke && !hidden {
        return None;
    }
    let mut paths = pool.paths();
    let subpaths = if m.is_points() {
        point_blocks(&m.points(), pool, &mut paths);
        &[][..]
    } else {
        &n.path.subpaths[..]
    };
    for sp in subpaths {
        if sp.curves.is_empty() {
            continue;
        }
        let mut b = pool.bez();
        b.v.push(px(sp.start));
        b.i.push([0.0, 0.0]);
        for c in &sp.curves {
            let last = *b.v.last().unwrap();
            b.o.push(sub(px(c[0]), last));
            let end = px(c[2]);
            b.v.push(end);
            b.i.push(sub(px(c[1]), end));
        }
        b.o.push([0.0, 0.0]);
        if sp.closed && b.v.len() > 1 && near(b.v[0], *b.v.last().unwrap()) {
            // The closing curve ends on the start vertex: fold it into vertex 0.
            b.v.pop();
            let closing = b.i.pop().unwrap();
            b.i[0] = closing;
            b.o.pop();
        }
        b.closed = sp.closed;
        paths.push(b);
    }
    // A picture needs the three corners that place it.
    if paths.is_empty() || (image.is_some() && paths[0].v.len() < 3) {
        pool.paths.push(paths);
        return None;
    }
    let c = |c: aula_core::Color| [c.r, c.g, c.b];
    let [fr, fg, fb] = c(s.fill);
    let [sr, sg, sb] = c(s.stroke);
    Some(Look {
        paths,
        fill: [fr, fg, fb, if fill { s.fill_opacity.min(1.0) } else { 0.0 }],
        stroke: [
            sr,
            sg,
            sb,
            if stroke { s.stroke_opacity.min(1.0) } else { 0.0 },
            s.stroke_width * 0.01 * SCALE,
        ],
        ends: [cap(s.cap), join(s.joint)],
        image,
    })
}

/// The squares of a point cloud (16 control points each, [`aula_core::shapes::point_squares`])
/// as Manim's camera draws its points (`Camera.display_point_cloud`): it truncates the centre
/// to its pixel `p` (`points_to_pixel_coords`, `astype(int64)`), and fills the pixels from
/// `p - 1` to `p + 2` for a width of 4 (`get_thickening_nudges`: `range(-w // 2 + 1, w // 2 + 1)`,
/// with `w` the width truncated to a whole number of pixels). So the block has whole-pixel
/// edges and no antialiasing.
pub(crate) fn point_blocks(points: &[Pt], pool: &mut Pool, out: &mut Vec<Bez>) {
    for sq in points.as_chunks::<16>().0 {
        let (a, b, c) = (sq[0], sq[4], sq[8]);
        let [x, y] = px([(a[0] + c[0]) / 2.0, (a[1] + c[1]) / 2.0]);
        let side = (b[0] - a[0]).hypot(b[1] - a[1]) * SCALE;
        // `int(thickness)`; the side is the width in frame units, so allow for rounding.
        let w = (side + 1e-6).trunc();
        if w < 1.0 {
            continue;
        }
        let lo = (-w / 2.0).floor() + 1.0;
        let hi = (w / 2.0).floor() + 1.0;
        let (x0, y0) = (x.trunc() + lo, y.trunc() + lo);
        let (x1, y1) = (x.trunc() + hi, y.trunc() + hi);
        let mut b = pool.bez();
        b.v.extend([[x0, y0], [x1, y0], [x1, y1], [x0, y1]]);
        b.i.resize(4, [0.0, 0.0]);
        b.o.resize(4, [0.0, 0.0]);
        b.closed = true;
        out.push(b);
    }
}

/// The vectors of looks that did not change. A frame takes them from here instead of
/// allocating, so only a look that is new allocates, and only until the pool has enough.
#[derive(Default)]
pub(crate) struct Pool {
    pub(crate) bezs: Vec<Bez>,
    pub(crate) paths: Vec<Vec<Bez>>,
}

impl Pool {
    pub(crate) fn bez(&mut self) -> Bez {
        self.bezs.pop().unwrap_or_default()
    }

    pub(crate) fn paths(&mut self) -> Vec<Bez> {
        self.paths.pop().unwrap_or_default()
    }

    pub(crate) fn give(&mut self, mut look: Look) {
        for mut b in look.paths.drain(..) {
            b.v.clear();
            b.i.clear();
            b.o.clear();
            self.bezs.push(b);
        }
        self.paths.push(look.paths);
    }
}

/// The error that a look may have from the line of its stretch, in pixels. The engine computes
/// the points of a straight morph as `start + w × (end − start)`, so they are on the line to
/// within the rounding of `f64` (about 1e-13 px). The bound is far below the 0.001 px of the
/// points of the scene ([`crate::keys::r3`]).
pub(crate) const LINE_ERROR: f64 = 1e-5;

/// The error that the paint of a look may have from the line of its stretch. The engine
/// interpolates the colours, the opacities and the width of a straight morph on the same line
/// as its points (`Style::lerp`).
const PAINT_ERROR: f64 = 1e-9;

/// The fill (r, g, b, opacity) and the stroke (r, g, b, opacity, width in pixels) of a look.
pub(crate) type Paint = ([f64; 4], [f64; 5]);

fn paint_of(look: &Look) -> Paint {
    (look.fill, look.stroke)
}

/// A stretch of looks whose points are on one straight line: the look at place `w` has the
/// points `first + (w / reach) × (far − first)`. The places are in the unit of the first step
/// (the second look of the stretch has the place 1). A straight morph records its first look
/// and its farthest look, and one number for each frame between them. The paint of a look on
/// the line is also on a line, most often: `first + (w / tint) × (paint − first)`.
pub(crate) struct Line {
    /// The first look of the stretch (place 0).
    pub(crate) first: Rc<Look>,
    /// The look of the stretch farthest from the first one (place `reach`): it gives the
    /// direction of the line. The first look while the stretch has one place.
    pub(crate) far: Rc<Look>,
    /// The place of `far`; 0 while the stretch has one place.
    pub(crate) reach: f64,
    /// The paint at place `tint`: it gives the direction of the line of the paints.
    pub(crate) paint: Paint,
    /// The place of `paint`; 0 while the paints of the stretch have no direction.
    pub(crate) tint: f64,
}

/// The numbers of the paths of a look: the vertices and the handles.
fn numbers(paths: &[Bez]) -> impl Iterator<Item = f64> + '_ {
    paths.iter().flat_map(|b| b.v.iter().chain(&b.i).chain(&b.o)).flatten().copied()
}

impl Line {
    fn new(look: Rc<Look>) -> Line {
        Line { paint: paint_of(&look), tint: 0.0, first: look.clone(), far: look, reach: 0.0 }
    }

    /// The paint at place `w`.
    pub(crate) fn paint_at(&self, w: f64) -> Paint {
        let first = paint_of(&self.first);
        if self.tint == 0.0 {
            return first;
        }
        let s = w / self.tint;
        let at = |a: f64, b: f64| a + s * (b - a);
        (
            std::array::from_fn(|k| at(first.0[k], self.paint.0[k])),
            std::array::from_fn(|k| at(first.1[k], self.paint.1[k])),
        )
    }

    /// Whether the paint of `look` at place `w` is on the line of the paints. The first paint
    /// that is not the first one, at a place that is not 0, gives the line its direction.
    fn paint_on(&mut self, look: &Look, w: f64) -> bool {
        let paint = paint_of(look);
        let first = paint_of(&self.first);
        if self.tint == 0.0 && paint != first && w != 0.0 {
            (self.paint, self.tint) = (paint, w);
            return true;
        }
        let at = self.paint_at(w);
        let near =
            |a: &[f64], b: &[f64]| a.iter().zip(b).all(|(a, b)| (a - b).abs() <= PAINT_ERROR);
        let on = near(&paint.0, &at.0) && near(&paint.1, &at.1);
        if on && w.abs() > self.tint.abs() {
            (self.paint, self.tint) = (paint, w);
        }
        on
    }

    /// The place of `look` on the line, if its points are on it.
    fn place(&self, look: &Look) -> Option<f64> {
        if look.image.is_some() || !crate::keys::same_structure(&self.first, look) {
            return None;
        }
        if self.first.paths == look.paths {
            return Some(0.0);
        }
        if self.reach == 0.0 {
            // The second place of the stretch gives the direction of its line.
            return Some(1.0);
        }
        let (mut dd, mut de) = (0.0, 0.0);
        for ((a, b), l) in
            numbers(&self.first.paths).zip(numbers(&self.far.paths)).zip(numbers(&look.paths))
        {
            let (d, e) = (b - a, l - a);
            dd += d * d;
            de += d * e;
        }
        let u = de / dd;
        let on = numbers(&self.first.paths)
            .zip(numbers(&self.far.paths))
            .zip(numbers(&look.paths))
            .all(|((a, b), l)| (l - (a + u * (b - a))).abs() <= LINE_ERROR);
        on.then_some(u * self.reach)
    }

    /// The paths at place `w`: those of `first` or `far`, or new ones in `scratch`.
    pub(crate) fn paths<'a>(&'a self, w: f64, scratch: &'a mut Vec<Bez>) -> &'a [Bez] {
        if w == 0.0 {
            return &self.first.paths;
        }
        if w == self.reach {
            return &self.far.paths;
        }
        let s = w / self.reach;
        scratch.resize_with(self.first.paths.len(), Bez::default);
        for ((out, a), b) in scratch.iter_mut().zip(&self.first.paths).zip(&self.far.paths) {
            let at = |p: &[Pt], q: &[Pt], out: &mut Vec<Pt>| {
                out.clear();
                out.extend(
                    p.iter()
                        .zip(q)
                        .map(|(p, q)| [p[0] + s * (q[0] - p[0]), p[1] + s * (q[1] - p[1])]),
                );
            };
            at(&a.v, &b.v, &mut out.v);
            at(&a.i, &b.i, &mut out.i);
            at(&a.o, &b.o, &mut out.o);
            out.closed = a.closed;
        }
        scratch
    }
}

/// The paint of a change that is on the line of its paints ([`Line::paint_at`]).
const ON_LINE: u32 = u32::MAX;

/// One change of the look of a leaf: the recorded frame, the recorded frame before it where
/// the leaf was seen (none for the first), the place of its points (on line `line` of the
/// span, at place `w`), and its fill and stroke: on the line ([`ON_LINE`]), or paint `paint`
/// of the span.
pub(crate) struct Change {
    pub(crate) frame: u32,
    pub(crate) before: Option<u32>,
    pub(crate) line: u32,
    pub(crate) paint: u32,
    pub(crate) w: f64,
}

/// The bytes that [`Span::see`] keeps more: those of new outlines, and those of the change
/// and its paint.
#[derive(Default)]
pub(crate) struct Kept {
    pub(crate) outline: usize,
    pub(crate) other: usize,
}

/// A stretch of recorded frames `[start, end)` during which a leaf is on screen, with its look
/// at each frame where it changed. A change keeps the place of its points on a [`Line`] and
/// its few numbers of paint, not its points: a straight morph keeps its first and its
/// farthest look, whatever its frames.
pub(crate) struct Span {
    /// The leaf ([`Mob::id`]).
    pub(crate) leaf: usize,
    pub(crate) start: usize,
    pub(crate) end: usize,
    /// The leaf's `z_index`: a new value starts a new span, in its new place.
    pub(crate) z: f64,
    pub(crate) changes: Vec<Change>,
    /// The lines of the changes, in order: a look that is not on the last one starts a new one.
    pub(crate) lines: Vec<Line>,
    /// The paints of the changes that are not on the line of their paints, in order: a paint
    /// that is not the last one is added.
    pub(crate) paints: Vec<Paint>,
    /// The look of the last change.
    pub(crate) last: Rc<Look>,
    /// The last recorded frame where the leaf was seen.
    pub(crate) seen: usize,
    /// The span is written ([`Recording::flush`]): its looks are freed, and `layer` is its
    /// layer (none when it shows on no output frame).
    pub(crate) written: bool,
    pub(crate) layer: Option<Box<Layer>>,
}

/// Gives the vectors of `look` back to the pool, unless a line keeps it.
fn recycle(look: Rc<Look>, pool: &mut Pool) {
    if let Ok(look) = Rc::try_unwrap(look) {
        pool.give(look);
    }
}

impl Span {
    /// A span of `leaf` from recorded frame `f` with first look `l`.
    pub(crate) fn new(leaf: usize, f: usize, z: f64, l: Look) -> Span {
        let change = Change { frame: f as u32, before: None, line: 0, paint: ON_LINE, w: 0.0 };
        let l = Rc::new(l);
        Span {
            leaf,
            start: f,
            end: 0,
            z,
            changes: vec![change],
            lines: vec![Line::new(l.clone())],
            paints: Vec::new(),
            last: l,
            seen: f,
            written: false,
            layer: None,
        }
    }

    /// The first look of the span: its cap, join and picture hold for the whole span.
    pub(crate) fn first(&self) -> &Look {
        &self.lines[0].first
    }

    /// The leaf is seen at recorded frame `f` with look `l`. With `every`, each new look starts
    /// a new line (a recording that keeps every look, for tests). `lazy` has the recorded
    /// frames where the recording did not look at the leaves that were not written
    /// ([`Recording::lazy`]): the leaf was seen there too when its span was open. Gives the bytes
    /// that the span keeps more ([`RECORDING_BYTES`]).
    pub(crate) fn see(
        &mut self,
        f: usize,
        l: Look,
        every: bool,
        lazy: &[u32],
        pool: &mut Pool,
    ) -> Kept {
        let mut kept = Kept::default();
        let until = if self.end == 0 { f } else { self.end.min(f) };
        let k = lazy.partition_point(|&x| (x as usize) < until);
        if let Some(&x) = k.checked_sub(1).map(|k| &lazy[k])
            && x as usize >= self.start
        {
            self.seen = self.seen.max(x as usize);
        }
        if *self.last == l {
            pool.give(l);
            self.seen = f;
            return kept;
        }
        let l = Rc::new(l);
        let last = self.lines.last_mut().expect("a span has a line");
        let place = if every { None } else { last.place(&l) };
        let w = match place {
            Some(w) => {
                if w.abs() > last.reach.abs() {
                    // The first far look of a line is a new outline; a farther one takes the
                    // place of the one before it, which has the same size.
                    if last.reach == 0.0 {
                        kept.outline += look_bytes(&l);
                    }
                    let far = std::mem::replace(&mut last.far, l.clone());
                    last.reach = w;
                    recycle(far, pool);
                }
                w
            }
            None => {
                kept.outline += look_bytes(&l) + size_of::<Line>();
                self.lines.push(Line::new(l.clone()));
                0.0
            }
        };
        let line = self.lines.last_mut().expect("a span has a line");
        let paint = if line.paint_on(&l, w) {
            ON_LINE
        } else {
            if self.paints.last() != Some(&paint_of(&l)) {
                self.paints.push(paint_of(&l));
                kept.other += size_of::<Paint>();
            }
            self.paints.len() as u32 - 1
        };
        let line = self.lines.len() as u32 - 1;
        let (frame, before) = (f as u32, Some(self.seen as u32));
        self.changes.push(Change { frame, before, line, paint, w });
        kept.other += size_of::<Change>();
        recycle(std::mem::replace(&mut self.last, l), pool);
        self.seen = f;
        kept
    }

    /// The paths of change `c`, with `scratch` for paths between the ends of its line.
    pub(crate) fn paths<'a>(&'a self, c: &Change, scratch: &'a mut Vec<Bez>) -> &'a [Bez] {
        self.lines[c.line as usize].paths(c.w, scratch)
    }

    /// The fill and the stroke of change `c`.
    pub(crate) fn paint(&self, c: &Change) -> Paint {
        match c.paint {
            ON_LINE => self.lines[c.line as usize].paint_at(c.w),
            k => self.paints[k as usize],
        }
    }
}

/// Everything recorded about one chapter.
#[derive(Default)]
pub struct Recording {
    /// Whether the document keeps every keyframe, with none left out as one that the player can
    /// interpolate (`Writer::property`). Only a test of that rule and the scene turn it on.
    pub(crate) full: bool,
    /// Whether each new look of a leaf starts a new line, so that the recording keeps every
    /// look ([`Span::see`]). Only the tests that compare the two recordings turn it on.
    pub(crate) every: bool,
    /// The output time of each recorded frame, in frames (NaN on the tape of a move until
    /// its retime).
    pub(crate) times: Vec<f64>,
    /// The output frames: one more than the last.
    pub(crate) end: usize,
    pub(crate) spans: Vec<Span>,
    /// Open span of each leaf on screen at the last frame.
    pub(crate) open: HashMap<usize, usize>,
    /// The spans of each leaf that are not written, in order.
    pub(crate) of_leaf: HashMap<usize, Vec<usize>>,
    /// The spans that are closed and not written yet ([`Recording::flush`]).
    pub(crate) closed: Vec<usize>,
    /// The picture files of the written layers, in the order of their writing: a written
    /// picture layer names its file by its place here.
    pub(crate) files: Vec<Rc<ImageFile>>,
    /// The buffers of the keys of the written layers.
    pub(crate) keying: Keying,
    /// A move records its tape, and its retime has not come yet: the recording writes no layer
    /// in the move.
    pub(crate) taping: bool,
    /// Spans from bottom to top: a list linked by `next` and `prev` ([`Recording::order`]).
    pub(crate) order: Order,
    /// The place of each open span in the drawing order of the last frame; valid unless
    /// `rank_valid` is false ([`Recording::real`] adds spans in other places).
    pub(crate) rank: Vec<usize>,
    pub(crate) rank_valid: bool,
    /// The serial numbers of the top-level objects of the stage at the last walk.
    pub(crate) tops: Vec<usize>,
    /// The serial numbers of every member of the stage at the last walk.
    pub(crate) on_stage: HashSet<usize>,
    /// The count of the changes of children at the last frame ([`aula_core::structure`]).
    pub(crate) structure: u64,
    /// The count of the reads of the written nodes after the last one of this recording
    /// ([`aula_core::drains`]).
    pub(crate) drain: u64,
    /// The stage was walked at least once.
    pub(crate) walked: bool,
    /// The next frame reads every leaf: the last one held leaves on the real clock, or
    /// [`Recording::real`] gave looks.
    pub(crate) dirty: bool,
    /// The recorded frames where the recording did not look at the leaves that were not
    /// written: their spans did not see them ([`Span::see`]).
    pub(crate) lazy: Vec<u32>,
    /// Leaves held on the real clock on the current move's tape, or opened by [`Self::real`].
    pub(crate) move_held: HashSet<usize>,
    /// The leaves of the chrome (the card and the docked heading): the camera does not move
    /// them.
    pub(crate) chrome: HashSet<usize>,
    /// The keys of the camera of the camera mode ([`aula_engine::camera`]): with keys, the file
    /// has a camera layer, and it is the parent of each layer that is not chrome.
    pub(crate) camera: Vec<Key>,
    pub(crate) pool: Pool,
    pub(crate) scratch: Scratch,
    /// The bytes of the looks kept so far ([`RECORDING_BYTES`]).
    pub(crate) bytes: usize,
    /// The first recorded frame of the tape of the current move: the frames since it are the
    /// frames of the move in the error of [`RECORDING_BYTES`].
    pub(crate) tape_start: usize,
    /// The first limit that the frames went over: the recording keeps no more looks.
    pub(crate) breach: Option<Breach>,
    /// True after a breach, also when the engine took it.
    pub(crate) stopped: bool,
}

/// The spans from bottom to top, as a linked list: each span has the one after it and the one
/// before it ([`NIL`] for none).
#[derive(Default)]
pub(crate) struct Order {
    next: Vec<usize>,
    prev: Vec<usize>,
    head: Option<usize>,
    tail: Option<usize>,
}

/// No span.
const NIL: usize = usize::MAX;

impl Order {
    /// Puts span `s` (a new one) just above `after`, or at the bottom.
    fn insert(&mut self, after: Option<usize>, s: usize) {
        if self.next.len() <= s {
            self.next.resize(s + 1, NIL);
            self.prev.resize(s + 1, NIL);
        }
        let next = match after {
            Some(a) => std::mem::replace(&mut self.next[a], s),
            None => self.head.replace(s).unwrap_or(NIL),
        };
        self.next[s] = next;
        self.prev[s] = after.unwrap_or(NIL);
        match next {
            NIL => self.tail = Some(s),
            n => self.prev[n] = s,
        }
    }

    /// The spans from bottom to top.
    pub(crate) fn iter(&self) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(self.head, |&s| Some(self.next[s]).filter(|&n| n != NIL))
    }

    /// The spans from top to bottom.
    fn iter_back(&self) -> impl Iterator<Item = usize> + '_ {
        std::iter::successors(self.tail, |&s| Some(self.prev[s]).filter(|&p| p != NIL))
    }
}

/// One leaf drawn on a frame: its node, its new look (none when it did not change: its span
/// has it), its `z_index`, and its cap and join.
pub(crate) type Drawn = (Mob, Option<Look>, f64, [u8; 2]);

/// The buffers of one frame, kept for the next one.
#[derive(Default)]
pub(crate) struct Scratch {
    pub(crate) drawn: Vec<Drawn>,
    /// The `z_index` and the cap and join of each leaf drawn.
    pub(crate) present: HashMap<usize, (f64, [u8; 2])>,
    pub(crate) staying: Vec<usize>,
    pub(crate) ranks: Vec<usize>,
}

impl Recording {
    /// A recording whose document leaves out the linear keyframes that a player interpolates
    /// to within a small error (`prune`), or has every keyframe.
    pub fn new(prune: bool) -> Self {
        Recording { full: !prune, ..Recording::default() }
    }

    /// Records a frame of the stage at the next whole output frame.
    pub fn frame(&mut self, mobjects: &[Mob]) {
        self.record(mobjects, Some(self.end), &HashSet::new());
    }

    /// The output frame where recorded frame `f` shows first: its time rounded up.
    pub(crate) fn shown(&self, f: usize) -> usize {
        self.times[f].ceil() as usize
    }

    /// Records a frame of the stage at output frame `at`, or on the tape of a move (`None`).
    /// The leaves in `held` (on the real clock) keep their place, and their look does not
    /// change.
    ///
    /// The recording reads only the nodes written since the last frame
    /// ([`aula_core::take_written`]): a node that is not written looks as it did. It walks the
    /// stage only when the list of the stage or the children of a node changed, or a written
    /// leaf starts or stops to draw or changes its place in the drawing order. It reads every
    /// leaf on the first frame, when another reader took written nodes, after a frame that held
    /// leaves or after [`Recording::real`], and when it keeps every look.
    pub(crate) fn record(&mut self, mobjects: &[Mob], at: Option<usize>, held: &HashSet<usize>) {
        let (written, fresh) = if self.every {
            (Vec::new(), false)
        } else {
            let fresh = self.walked && aula_core::drains() == self.drain;
            let written = aula_core::take_written();
            self.drain = aula_core::drains();
            (written, fresh)
        };
        let f = self.times.len();
        self.times.push(at.map_or(f64::NAN, |at| at as f64));
        if let Some(at) = at {
            self.end = self.end.max(at + 1);
            self.move_held.clear();
            self.tape_start = f + 1;
        } else {
            self.move_held.extend(held.iter().copied());
            self.taping = true;
        }
        if self.stopped {
            return;
        }
        let structure = aula_core::structure();
        let all = !fresh || self.dirty || !held.is_empty();
        let same = !all
            && structure == self.structure
            && self.tops.len() == mobjects.len()
            && self.tops.iter().zip(mobjects).all(|(&id, m)| id == m.id());
        self.dirty = !held.is_empty();
        self.structure = structure;
        let kept = match same.then(|| self.calm(f, &written)).flatten() {
            Some(kept) => kept,
            None => {
                self.tops.clear();
                self.tops.extend(mobjects.iter().map(Mob::id));
                let written: HashSet<usize> = written.iter().map(Mob::id).collect();
                match self.walk(f, mobjects, held, &written, all) {
                    Some(kept) => kept,
                    None => return,
                }
            }
        };
        if !all {
            self.lazy.push(f as u32);
        }
        if at.is_some() && !self.taping {
            self.flush();
        }
        let (fresh, fresh_bytes) = kept;
        self.bytes += fresh_bytes;
        if self.bytes > RECORDING_BYTES {
            let frames = (f + 1).saturating_sub(self.tape_start).max(1);
            self.stop(Breach {
                message: format!(
                    "the recording of this chapter is over 1 GiB at this move: {} objects change their outline on each of {} frames",
                    grouped(fresh),
                    grouped(frames)
                ),
                hint: "use fewer objects or fewer points in this move, or make the move shorter; a move that only shifts, scales or fades an object stores no outline for each frame",
                code: "limit-recording",
            });
        }
    }

    /// Records frame `f` of a stage whose structure did not change from only the `written`
    /// nodes: each written leaf that is drawn gets its new look. None, with no change, when a
    /// written leaf starts or stops to draw, or changes its `z_index` or its cap or join: the
    /// frame walks the stage. Else the looks that the frame keeps: their number and bytes.
    fn calm(&mut self, f: usize, written: &[Mob]) -> Option<(usize, usize)> {
        let mut seen: Vec<(usize, Look)> = Vec::new();
        let mut walk = false;
        for m in written {
            let id = m.id();
            if let Some(&s) = self.open.get(&id) {
                let span = &self.spans[s];
                match look(m, &mut self.pool) {
                    Some(l) if m.z_index() == span.z && l.ends == span.first().ends => {
                        seen.push((s, l));
                    }
                    other => {
                        other.into_iter().for_each(|l| self.pool.give(l));
                        walk = true;
                        break;
                    }
                }
            } else if self.on_stage.contains(&id)
                && let Some(l) = look(m, &mut self.pool)
            {
                self.pool.give(l);
                walk = true;
                break;
            }
        }
        if walk {
            for (_, l) in seen {
                self.pool.give(l);
            }
            return None;
        }
        let (mut fresh, mut fresh_bytes) = (0, 0);
        for (s, l) in seen {
            let kept = self.spans[s].see(f, l, self.every, &self.lazy, &mut self.pool);
            if kept.outline > 0 {
                fresh += 1;
            }
            fresh_bytes += kept.outline + kept.other;
        }
        Some((fresh, fresh_bytes))
    }

    /// Records frame `f` by a walk of the stage. With `all`, it reads every leaf; else only
    /// the leaves in `written` and those that did not draw on the last frame. None when the
    /// frame shows more shapes than [`SHAPES`]. Else the looks that the frame keeps: their
    /// number and bytes.
    fn walk(
        &mut self,
        f: usize,
        mobjects: &[Mob],
        held: &HashSet<usize>,
        written: &HashSet<usize>,
        all: bool,
    ) -> Option<(usize, usize)> {
        self.walked = true;
        self.on_stage.clear();
        let mut drawn = std::mem::take(&mut self.scratch.drawn);
        for top in mobjects {
            for m in top.family() {
                let id = m.id();
                // A leaf that is twice on the stage draws one time, at its first place.
                if !self.on_stage.insert(id) {
                    continue;
                }
                let open = self.open.get(&id).map(|&s| &self.spans[s]);
                if let Some(span) = open.filter(|_| !all && !written.contains(&id)) {
                    let (z, ends) = (span.z, span.first().ends);
                    drawn.push((m, None, z, ends));
                    continue;
                }
                let l = if held.contains(&id) {
                    Some(held_look(&m, &mut self.pool))
                } else {
                    look(&m, &mut self.pool)
                };
                if let Some(l) = l {
                    let (z, ends) = (m.z_index(), l.ends);
                    drawn.push((m, Some(l), z, ends));
                }
            }
        }
        let shapes = drawn.iter().filter(|d| !self.chrome.contains(&d.0.id())).count();
        if shapes > SHAPES {
            self.stop(Breach {
                message: format!(
                    "this move shows {} shapes at one time; the limit is {}",
                    grouped(shapes),
                    grouped(SHAPES)
                ),
                hint: "draw many small marks as one object: one Polyline, or one path with many parts",
                code: "limit-shapes",
            });
            for (_, l, _, _) in drawn.drain(..) {
                l.into_iter().for_each(|l| self.pool.give(l));
            }
            self.scratch.drawn = drawn;
            return None;
        }
        // Manim draws the members sorted by `z_index` (a stable sort). A layer has one cap and
        // one join: a change of them starts a new span, as a change of `z_index` does.
        drawn.sort_by(|a, b| a.2.total_cmp(&b.2));
        // Close the spans of leaves that left or changed their `z_index`.
        let present = &mut self.scratch.present;
        present.clear();
        present.extend(drawn.iter().map(|d| (d.0.id(), (d.2, d.3))));
        self.open.retain(|id, span| {
            let s = &self.spans[*span];
            let keep =
                present.get(id).is_some_and(|(z, ends)| *z == s.z && *ends == s.first().ends);
            if !keep {
                self.spans[*span].end = f;
                self.closed.push(*span);
            }
            keep
        });
        // Leaves that stay but changed their drawing order (`bring_to_back`) get new spans
        // in the new order: all but the longest run that kept its order. One leaf, or none,
        // cannot change its order.
        let staying = &mut self.scratch.staying;
        staying.clear();
        staying.extend(drawn.iter().map(|d| d.0.id()).filter(|id| self.open.contains_key(id)));
        if staying.len() > 1 {
            if !self.rank_valid {
                self.rank.resize(self.spans.len(), 0);
                for (i, span) in self.order.iter().enumerate() {
                    self.rank[span] = i;
                }
                self.rank_valid = true;
            }
            let ranks = &mut self.scratch.ranks;
            ranks.clear();
            ranks.extend(staying.iter().map(|id| self.rank[self.open[id]]));
            if !ranks.is_sorted_by(|a, b| a < b) {
                let kept = longest_increasing(ranks);
                for (k, id) in staying.iter().enumerate() {
                    if !kept[k]
                        && let Some(span) = self.open.remove(id)
                    {
                        self.spans[span].end = f;
                        self.closed.push(span);
                    }
                }
            }
        }
        let mut previous: Option<usize> = None;
        // The looks that this frame keeps: their number and their bytes.
        let (mut fresh, mut fresh_bytes) = (0, 0);
        for (rank, (m, l, z, _)) in drawn.drain(..).enumerate() {
            let id = m.id();
            let span = match self.open.get(&id) {
                Some(&s) if held.contains(&id) => {
                    l.into_iter().for_each(|l| self.pool.give(l));
                    s
                }
                Some(&s) => {
                    if let Some(l) = l {
                        let kept = self.spans[s].see(f, l, self.every, &self.lazy, &mut self.pool);
                        if kept.outline > 0 {
                            fresh += 1;
                        }
                        fresh_bytes += kept.outline + kept.other;
                    }
                    s
                }
                None => {
                    // A leaf whose span closed for its new order has no new look: it did not
                    // change.
                    let Some(l) = l.or_else(|| look(&m, &mut self.pool)) else { continue };
                    fresh += 1;
                    fresh_bytes += look_bytes(&l);
                    let s = self.spans.len();
                    self.spans.push(Span::new(id, f, z, l));
                    self.open.insert(id, s);
                    self.of_leaf.entry(id).or_default().push(s);
                    // Above the leaf drawn just before it on this frame.
                    self.order.insert(previous, s);
                    s
                }
            };
            if self.rank.len() <= span {
                self.rank.resize(span + 1, 0);
            }
            self.rank[span] = rank;
            previous = Some(span);
        }
        self.scratch.drawn = drawn;
        self.rank_valid = true;
        Some((fresh, fresh_bytes))
    }

    /// The frames went over a limit: keep its error for the engine, and no more looks.
    fn stop(&mut self, breach: Breach) {
        if !self.stopped {
            self.breach = Some(breach);
            self.stopped = true;
        }
    }

    /// The tape of a move ends: its last `times.len()` recorded frames get their output times.
    pub(crate) fn retime(&mut self, times: &[f64]) {
        self.taping = false;
        self.tape_start = self.times.len();
        let from = self.times.len() - times.len();
        self.times[from..].copy_from_slice(times);
        if let Some(last) = times.last() {
            self.end = self.end.max(last.floor() as usize + 1);
        }
    }

    /// The looks of `leaves` (on the real clock) at whole output frame `at`, after the retime
    /// of their move. A leaf that is not on screen at `at` is skipped, and children added or
    /// replaced by a real-clock updater during the move open and close their spans at `at`.
    pub(crate) fn real(&mut self, at: usize, leaves: &[Mob]) {
        let f = self.times.len();
        self.times.push(at as f64);
        self.end = self.end.max(at + 1);
        if self.stopped || (leaves.is_empty() && self.move_held.is_empty()) {
            return;
        }
        self.dirty = true;
        self.rank_valid = false;
        let present: HashSet<usize> = leaves.iter().map(Mob::id).collect();
        for &id in &self.move_held {
            if present.contains(&id) {
                continue;
            }
            let Some(spans) = self.of_leaf.get(&id) else { continue };
            let open_id = self.open.get(&id).copied();
            let covers = |s: usize| {
                let span = &self.spans[s];
                let open = open_id == Some(s);
                self.shown(span.start) <= at && (open || self.shown(span.end) > at)
            };
            if let Some(s) = spans.iter().copied().rev().find(|&s| covers(s)) {
                self.spans[s].end = f;
                self.closed.push(s);
                if open_id == Some(s) {
                    self.open.remove(&id);
                }
            }
        }
        let mut previous: Option<usize> = None;
        for m in leaves {
            let id = m.id();
            let open_id = self.open.get(&id).copied();
            let existing = self.of_leaf.get(&id).and_then(|spans| {
                spans.iter().copied().rev().find(|&s| {
                    let span = &self.spans[s];
                    let open = open_id == Some(s);
                    self.shown(span.start) <= at && (open || self.shown(span.end) > at)
                })
            });
            if let Some(s) = existing {
                let held = held_look(m, &mut self.pool);
                if m.z_index() == self.spans[s].z && held.ends == self.spans[s].first().ends {
                    self.spans[s].see(f, held, self.every, &self.lazy, &mut self.pool);
                    previous = Some(s);
                    continue;
                }
                self.spans[s].end = f;
                self.closed.push(s);
                if open_id == Some(s) {
                    self.open.remove(&id);
                }
                self.pool.give(held);
            }
            let Some(l) = look(m, &mut self.pool) else { continue };
            let z = m.z_index();
            let s = self.spans.len();
            self.spans.push(Span::new(id, f, z, l));
            self.open.insert(id, s);
            self.of_leaf.entry(id).or_default().push(s);
            self.move_held.insert(id);
            let after = previous
                .filter(|&p| self.spans[p].z == z)
                .or_else(|| self.order.iter_back().find(|&o| o != s && self.spans[o].z <= z));
            self.order.insert(after, s);
            previous = Some(s);
        }
    }

    /// Output frames recorded.
    pub fn frames(&self) -> usize {
        self.end
    }

    /// Writes the layer of each closed span whose frames have their final times and whose leaf
    /// is not held on the real clock of a move ([`Recording::real`] can still change it), and
    /// frees its looks.
    pub(crate) fn flush(&mut self) {
        let mut closed = std::mem::take(&mut self.closed);
        closed.retain(|&s| {
            let span = &self.spans[s];
            if span.written {
                return false;
            }
            let ready = self.open.get(&span.leaf) != Some(&s)
                && !self.times[span.start].is_nan()
                && !self.times[span.end].is_nan()
                && !self.move_held.contains(&span.leaf);
            if ready {
                self.write(s);
            }
            !ready
        });
        self.closed = closed;
    }

    /// Writes the layer of closed span `s` and frees its looks.
    fn write(&mut self, s: usize) {
        let (start, stop) = (self.shown(self.spans[s].start), self.shown(self.spans[s].end));
        let layer = (stop > start).then(|| {
            let span = &self.spans[s];
            let content = match &span.first().image {
                Some(file) => {
                    let at = self.files.iter().position(|f| **f == **file).unwrap_or_else(|| {
                        self.files.push(file.clone());
                        self.files.len() - 1
                    });
                    Content::Picture(crate::scene::picture_layer(
                        &mut self.keying,
                        !self.full,
                        at as u32,
                        span,
                        &self.times,
                    ))
                }
                None => Content::Shape(crate::scene::shape_layer(
                    &mut self.keying,
                    !self.full,
                    span,
                    &self.times,
                )),
            };
            Box::new(Layer { start: start as u32, stop: stop as u32, chrome: false, content })
        });
        let span = &mut self.spans[s];
        span.written = true;
        span.layer = layer;
        let ends = span.lines[0].first.ends;
        span.changes = Vec::new();
        span.lines = Vec::new();
        span.paints = Vec::new();
        span.last = Rc::new(Look {
            paths: Vec::new(),
            fill: [0.0; 4],
            stroke: [0.0; 5],
            ends,
            image: None,
        });
        let leaf = span.leaf;
        if let Some(spans) = self.of_leaf.get_mut(&leaf) {
            spans.retain(|&k| k != s);
            if spans.is_empty() {
                self.of_leaf.remove(&leaf);
            }
        }
    }

    /// The picture of a scene for each file of `files`.
    pub(crate) fn picture(file: &Rc<ImageFile>) -> Picture {
        Picture {
            kind: PictureKind::of(&file.mime),
            width: file.width,
            height: file.height,
            bytes: file.clone(),
        }
    }
}

/// Marks the members of one longest strictly increasing subsequence of `xs`.
pub(crate) fn longest_increasing(xs: &[usize]) -> Vec<bool> {
    // `tails[k]`: the index of the smallest last element of an increasing run of length
    // k + 1; `before[i]`: the element before `i` in its run.
    let mut tails: Vec<usize> = Vec::new();
    let mut before: Vec<Option<usize>> = vec![None; xs.len()];
    for (i, &x) in xs.iter().enumerate() {
        let k = tails.partition_point(|&t| xs[t] < x);
        before[i] = k.checked_sub(1).map(|j| tails[j]);
        if k == tails.len() {
            tails.push(i);
        } else {
            tails[k] = i;
        }
    }
    let mut kept = vec![false; xs.len()];
    let mut at = tails.last().copied();
    while let Some(i) = at {
        kept[i] = true;
        at = before[i];
    }
    kept
}

/// The engine's frame sink, sharing its recording.
pub struct Recorder(pub Rc<std::cell::RefCell<Recording>>);

impl FrameSink for Recorder {
    fn frame(&mut self, mobjects: &[Mob], at: Option<i64>, held: &HashSet<usize>) {
        self.0.borrow_mut().record(mobjects, at.map(|at| at as usize), held);
    }

    fn retime(&mut self, times: &[f64]) {
        self.0.borrow_mut().retime(times);
    }

    fn real(&mut self, at: i64, leaves: &[Mob]) {
        self.0.borrow_mut().real(at as usize, leaves);
    }

    fn chrome(&mut self, leaves: &[usize]) {
        self.0.borrow_mut().chrome.extend(leaves.iter().copied());
    }

    fn camera(&mut self, keys: &[Key]) {
        self.0.borrow_mut().camera = keys.to_vec();
    }

    fn over(&mut self) -> Option<Breach> {
        self.0.borrow_mut().breach.take()
    }
}

/// The line cap: 1 butt, 2 round, 3 square.
pub(crate) fn cap(c: aula_core::CapStyle) -> u8 {
    match c {
        aula_core::CapStyle::Auto | aula_core::CapStyle::Butt => 1,
        aula_core::CapStyle::Round => 2,
        aula_core::CapStyle::Square => 3,
    }
}

/// The line join: 1 miter, 2 round, 3 bevel.
pub(crate) fn join(j: aula_core::JointType) -> u8 {
    match j {
        aula_core::JointType::Auto | aula_core::JointType::Miter => 1,
        aula_core::JointType::Round => 2,
        aula_core::JointType::Bevel => 3,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dots(count: usize) -> Vec<Mob> {
        (0..count)
            .map(|i| {
                aula_core::shapes::dot(
                    [(i % 200) as f64 * 0.05, (i / 200) as f64 * 0.05],
                    0.01,
                    aula_core::color::WHITE,
                )
            })
            .collect()
    }

    #[test]
    fn a_frame_at_the_shape_limit_records_and_one_more_shape_is_an_error() {
        let mut at_limit = Recording::new(true);
        at_limit.frame(&dots(SHAPES));
        assert_eq!(at_limit.breach, None);
        assert_eq!(at_limit.spans.len(), SHAPES);
        // The chrome (the docked heading) does not count.
        let heading = dots(1);
        at_limit.chrome.extend(heading.iter().map(Mob::id));
        at_limit.frame(&[dots(SHAPES), heading].concat());
        assert_eq!(at_limit.breach, None);

        let mut over = Recording::new(true);
        over.frame(&dots(SHAPES + 1));
        let breach = over.breach.clone().unwrap();
        assert_eq!(
            breach.message,
            "this move shows 20 001 shapes at one time; the limit is 20 000"
        );
        assert_eq!(breach.code, "limit-shapes");
        assert!(over.spans.is_empty());
    }

    #[test]
    fn a_recording_over_its_limit_is_an_error_and_keeps_no_more_looks() {
        let mut r = Recording::new(true);
        let points: Vec<aula_core::P> = (0..1000).map(|i| [i as f64 * 0.01, 0.0]).collect();
        let line = aula_core::shapes::polyline(&points);
        // The recording is near its limit: one more outline of 999 curves goes over it.
        r.bytes = RECORDING_BYTES - 1000;
        r.frame(std::slice::from_ref(&line));
        let breach = r.breach.take().unwrap();
        assert_eq!(
            breach.message,
            "the recording of this chapter is over 1 GiB at this move: 1 objects change their outline on each of 1 frames"
        );
        assert_eq!(breach.code, "limit-recording");
        let spans = r.spans.len();
        line.shift([1.0, 1.0]);
        r.frame(std::slice::from_ref(&line));
        assert_eq!((r.spans.len(), r.breach.is_none(), r.frames()), (spans, true, 2));
    }

    #[test]
    fn a_straight_morph_counts_two_outlines_and_one_change_for_each_frame() {
        let mut r = Recording::new(true);
        let points: Vec<aula_core::P> = (0..1000).map(|i| [i as f64 * 0.01, 0.0]).collect();
        let line = aula_core::shapes::polyline(&points);
        r.frame(std::slice::from_ref(&line));
        let first = r.bytes;
        for _ in 0..100 {
            line.shift([0.01, 0.02]);
            r.frame(std::slice::from_ref(&line));
        }
        assert_eq!(r.spans[0].lines.len(), 1);
        assert_eq!(r.bytes, 2 * first + 100 * size_of::<Change>());
    }

    /// A leaf in two groups on the stage draws one time, at its first place, in one span: not
    /// one new span for each frame.
    #[test]
    fn a_leaf_twice_on_the_stage_keeps_one_span() {
        let shared = dots(1).remove(0);
        let below = Mob::group([dots(1).remove(0), shared.clone()]);
        let above = Mob::group([shared.clone(), dots(1).remove(0)]);
        let mut r = Recording::new(true);
        for _ in 0..10 {
            shared.shift([0.01, 0.0]);
            r.frame(&[below.clone(), above.clone()]);
        }
        assert_eq!(r.spans.len(), 3);
        let order: Vec<usize> = r.order.iter().map(|s| r.spans[s].leaf).collect();
        assert_eq!(order, [below.child(0).id(), shared.id(), above.child(1).id()]);
    }

    /// Frames where no leaf was written keep no change, and frames where one leaf of many
    /// moves keep a change of that leaf only.
    #[test]
    fn frames_keep_the_changes_of_the_written_leaves_only() {
        let grid = Mob::group(dots(500));
        let mut r = Recording::new(true);
        r.frame(std::slice::from_ref(&grid));
        let moving = grid.child(7);
        for _ in 0..20 {
            r.frame(std::slice::from_ref(&grid));
            moving.shift([0.01, 0.0]);
            r.frame(std::slice::from_ref(&grid));
        }
        let changes: Vec<usize> = r.spans.iter().map(|s| s.changes.len()).collect();
        assert_eq!(changes.iter().filter(|&&c| c == 1).count(), 499);
        assert_eq!(changes[7], 21);
    }

    #[test]
    fn longest_increasing_keeps_the_most_in_order() {
        assert_eq!(longest_increasing(&[1, 0, 2, 3]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[3, 0, 1, 2]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[]), Vec::<bool>::new());
    }
}
