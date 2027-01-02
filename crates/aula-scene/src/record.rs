//! Recording a chapter step by step.
//!
//! The [`Recorder`] is the engine's frame sink: on every step it reads each drawn
//! family member (a "leaf": a node with points) and its look (outline in pixels, fill, stroke). A
//! leaf on screen for a stretch of steps is one span, and one layer of the scene
//! ([`crate::scene`]). A span is a list of [`Part`]s, in time order: each one is a segment of the
//! scene.
//!
//! - **An animation** that the engine can describe declares the segments of its leaves when it
//!   begins ([`FrameSink::declare`]). The recorder reads no look of a declared leaf in its
//!   animation. When another writer changes the leaf (its owner mark is not the animation's), the
//!   segment ends at the step before.
//! - **Code** that changes a leaf (an updater, `alwaysRedraw`, an animation of the host, a second
//!   writer of a declared leaf) runs in the steps of its play ([`FrameSink::steps`]). Each new look
//!   goes to the thinning of the leaf ([`crate::keys`]), which keeps the key shapes that the
//!   movement needs. The place of a key is the progress of the play on the speed curve that all
//!   its animations share, when they have one and it only rises; else on the time of the play. So
//!   a shape that follows an object needs two keys.
//! - **Between plays**, a new look is a new outline and paint from the frame that shows it.
//!
//! Layers keep the engine's drawing order. Text is already glyph outlines, so there are no text
//! layers or fonts. A picture is a rectangle with the bytes of its
//! file: its layer has the segments of a shape, and the painter places the picture on the corners.
//! A loop is a leaf of three points. When it comes onto the screen,
//! the recording takes the layers of its round and gives them a clock that starts there
//! ([`Run`]); the layers come after the layer of each span of the loop.
//!
//! **Times.** Each recorded step has its time in output frames. A move runs once and records each
//! of its parts on a tape that is never shorter than the part. When the move ends, the engine
//! compresses each part to its final length ([`FrameSink::retime`]), and the last step of each
//! part lands on the last whole frame of the part. A segment draws after the time of the step
//! before its first one. The keys have no time of their own, only a place in their play. Layer in
//! and out points round up to the next whole frame. The scene that the recording becomes has each
//! of these times in seconds ([`crate::scene`]).
//!
//! **Limit.** [`RECORDING_BYTES`] bounds what the recording keeps: the outline pool, the keys and
//! the rate tables.
//!
//! **Lifetime.** A leaf is known by its serial number ([`Mob::id`]): the recording keeps no
//! node, and one look of each leaf on screen.
//!
//! **Cost.** A step reads only the nodes written since the step before it
//! ([`aula_mobject::take_written`]): a leaf that no one wrote looks as it did. The recording walks
//! the stage only when its list or the children of a node changed ([`aula_mobject::structure`]),
//! or when a written leaf starts or stops to draw or changes its place in the drawing order. So
//! a step where few leaves move costs those leaves, not the stage. The drawing order of the
//! spans is a linked list ([`Order`]).
//!
//! **The ambient motion** of a chapter ([`aula_stage::ambient_motion`]) moves the content over
//! the chapter. The engine gives its keys ([`FrameSink::ambient_motion`]), and the leaves of the
//! objects in screen space ([`FrameSink::fixed_in_frame`]), which the ambient motion does not move.

use std::collections::HashMap;
use std::rc::Rc;

use aula_diagnostic::{GIGABYTE, Location, Memory, count, memory, plural};
use aula_mobject::camera_effect::CameraEffect;
use aula_mobject::declare::{DeclaredClock, DeclaredSegment, Parent};
use aula_mobject::limits::Breach;
use aula_mobject::rate::{Named, Rate, table_at};
use aula_mobject::zoomed::Zoomed;
use aula_mobject::{ImageFile, Mob, P, SCALE};
use aula_stage::FrameSink;
use aula_stage::ambient_motion::Key;

use crate::ids::{IdMap, IdSet};
use crate::keys::{POINT_ERROR, Thinning, VIEW_ERROR, stored};
use crate::scene::{Layer, RATE_TABLE, SegmentKind, ShapeKey, Timing};

/// The most shapes in world space (not of the objects in screen space) in one frame. A frame of 854 × 480 pixels
/// cannot show more marks than this as separate shapes.
const SHAPES: usize = 20_000;
/// The most bytes that the recording of one chapter keeps. The engine is wasm32: 4 GB for the
/// recording, the scene and its copy.
const RECORDING_BYTES: usize = GIGABYTE as usize;

/// One closed or open bezier path (pixels, y down; tangents relative to
/// their vertex).
#[derive(Clone, Debug, Default, PartialEq)]
pub(crate) struct Bez {
    pub(crate) v: Vec<P>,
    pub(crate) i: Vec<P>,
    pub(crate) o: Vec<P>,
    pub(crate) closed: bool,
}

impl Bez {
    /// The number of its curves: a closed path ends with the curve back to its start.
    pub(crate) fn curves(&self) -> usize {
        if self.closed { self.v.len() } else { self.v.len().saturating_sub(1) }
    }

    /// Gives `to` each point as the scene stores it ([`crate::scene::OutlinePath`]): the start, then the
    /// two handles and the end of each curve.
    pub(crate) fn points(&self, mut to: impl FnMut(P)) {
        let add = |a: P, d: P| [a[0] + d[0], a[1] + d[1]];
        self.v.first().into_iter().for_each(|&start| to(start));
        for j in 0..self.curves() {
            let next = (j + 1) % self.v.len();
            to(add(self.v[j], self.o[j]));
            to(add(self.v[next], self.i[next]));
            to(self.v[next]);
        }
    }
}

/// What a leaf looks like on one step.
#[derive(Clone, Debug, PartialEq)]
pub(crate) struct Look {
    pub(crate) paths: Vec<Bez>,
    /// Its paint ([`paint_of_style`]).
    pub(crate) paint: [f64; 9],
    /// The line cap and the line join (`cap` and `join`).
    ends: [u8; 2],
    /// The file of a picture: its path has the four corners that place it.
    pub(crate) image: Option<Rc<ImageFile>>,
    /// The letter of a glyph ([`Mob::letter`]).
    pub(crate) letter: u64,
}

pub(crate) fn px(p: P) -> P {
    aula_mobject::declare::pixel(p)
}

fn sub(a: P, b: P) -> P {
    [a[0] - b[0], a[1] - b[1]]
}

fn near(a: P, b: P) -> bool {
    (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
}

/// The look of `m`, or none when it draws nothing.
fn look(m: &Mob, pool: &mut Pool) -> Option<Look> {
    let n = m.node();
    if n.path.is_empty() {
        return None;
    }
    let s = n.style;
    let image = m.image_file();
    let camera = m.is_camera_frame();
    if s.fill_opacity <= 0.0 && !strokes(&s, image.is_some()) && !camera {
        return None;
    }
    let mut paths = pool.paths();
    if m.is_points() {
        point_blocks(&m.points(), pool, &mut paths);
    } else {
        bez_paths(&n.path.subpaths, pool, &mut paths);
    }
    // A picture needs the three corners that place it.
    if paths.is_empty() || (image.is_some() && paths[0].v.len() < 3) {
        pool.give_paths(paths);
        return None;
    }
    if camera {
        // It draws nothing: only its corners count.
        return Some(Look { paths, paint: [0.0; 9], ends: [1, 1], image: None, letter: 0 });
    }
    Some(look_of_style(m, paths, &s))
}

/// Whether a leaf with style `s` has a stroke. A picture (`image`) has none.
pub(crate) fn strokes(s: &aula_mobject::Style, image: bool) -> bool {
    !image && s.stroke_width > 0.0 && s.stroke_opacity > 0.0
}

/// The fill (r, g, b, opacity) and the stroke (r, g, b, opacity, width in pixels) of `s`, with the
/// opacities of the author: the sampler draws an opacity above 1 as 1, and says what shows.
pub(crate) fn paint_of_style(s: &aula_mobject::Style) -> [f64; 9] {
    let (fill, stroke, width) = (s.fill, s.stroke, s.stroke_width * 0.01 * SCALE);
    [fill.r, fill.g, fill.b, s.fill_opacity, stroke.r, stroke.g, stroke.b, s.stroke_opacity, width]
}

/// The look of leaf `m` with paths `paths` and style `s`. With no stroke ([`strokes`]), the stroke has
/// the opacity 0: a change of a stroke that nobody sees is then no change of the scene.
pub(crate) fn look_of_style(m: &Mob, paths: Vec<Bez>, s: &aula_mobject::Style) -> Look {
    let image = m.image_file();
    let mut paint = paint_of_style(s);
    if !strokes(s, image.is_some()) {
        paint[7] = 0.0;
    }
    Look { paths, paint, ends: [cap(s.cap), join(s.joint)], image, letter: m.letter() }
}

/// The paths of `subpaths` in pixels, after `out`: a subpath with no curve draws nothing, and the
/// closing curve of a closed subpath that ends on its start folds into its start vertex.
pub(crate) fn bez_paths(subpaths: &[aula_mobject::Subpath], pool: &mut Pool, out: &mut Vec<Bez>) {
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
        out.push(b);
    }
}

/// The squares of a point cloud (16 control points each, [`aula_mobject::shapes::point_squares`])
/// as Manim's camera draws its points (`Camera.display_point_cloud`): it truncates the centre
/// to its pixel `p` (`points_to_pixel_coords`, `astype(int64)`), and fills the pixels from
/// `p - 1` to `p + 2` for a width of 4 (`get_thickening_nudges`: `range(-w // 2 + 1, w // 2 + 1)`,
/// with `w` the width truncated to a whole number of pixels). So the block has whole-pixel
/// edges and no antialiasing.
fn point_blocks(points: &[P], pool: &mut Pool, out: &mut Vec<Bez>) {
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

/// The vectors of looks that did not change. A step takes them from here instead of
/// allocating, so only a look that is new allocates, and only until the pool has enough.
#[derive(Default)]
pub(crate) struct Pool {
    bezs: Vec<Bez>,
    paths: Vec<Vec<Bez>>,
}

impl Pool {
    fn bez(&mut self) -> Bez {
        self.bezs.pop().unwrap_or_default()
    }

    fn paths(&mut self) -> Vec<Bez> {
        self.paths.pop().unwrap_or_default()
    }

    fn give(&mut self, look: Look) {
        self.give_paths(look.paths);
    }

    /// Takes `paths` back, with nothing in it: the next look starts with no path.
    pub(crate) fn give_paths(&mut self, mut paths: Vec<Bez>) {
        for mut b in paths.drain(..) {
            b.v.clear();
            b.i.clear();
            b.o.clear();
            self.bezs.push(b);
        }
        self.paths.push(paths);
    }
}

/// A stretch of recorded steps `[start, end)` during which a leaf is on screen.
pub(crate) struct Span {
    /// The leaf ([`Mob::id`]).
    pub(crate) leaf: usize,
    pub(crate) start: usize,
    pub(crate) end: usize,
    /// The leaf's `z_index`: a new value starts a new span, in its new place.
    z: f64,
    /// The cap and the join of its stroke: a new value starts a new span.
    pub(crate) ends: [u8; 2],
    /// The file of a picture.
    pub(crate) image: Option<Rc<ImageFile>>,
    /// The run of a loop, in [`Recording::runs`].
    pub(crate) run: Option<usize>,
    /// The effect of the camera that the leaf is an area of.
    pub(crate) effect: Option<CameraEffect>,
    /// What draws the leaf, in time order.
    pub(crate) parts: Vec<Part>,
    /// The look of the leaf now, while no declared animation draws it.
    last: Look,
    /// The next look starts a new part, also when it is the last look: a declared animation drew
    /// the leaf until now.
    restart: bool,
    /// The key shapes of the leaf in the play that runs, from the recorded step of the first one.
    thinning: Option<(usize, Box<Thinning>)>,
}

/// A part of a span: `kind` draws the leaf after the time of the step before recorded step
/// `start`, up to the next part (the first part from the start of the span).
pub(crate) struct Part {
    pub(crate) start: usize,
    pub(crate) kind: SegmentKind,
}

impl Span {
    /// Adds the part `kind` from recorded step `start`. It takes the place of a part that starts
    /// on the same step.
    fn put(&mut self, start: usize, kind: SegmentKind) {
        if self.parts.last().is_some_and(|part| part.start == start) {
            self.parts.pop();
        }
        self.parts.push(Part { start, kind });
    }
}

/// The steps of the play or the wait that runs ([`FrameSink::steps`]).
pub(crate) struct Steps {
    /// The recorded step of the first one.
    first: usize,
    count: usize,
    /// The speed curve of all the animations of the play, when they have the same one.
    curve: Option<Rate>,
    /// Where the keys of the play are, from the first shape that code changes in it.
    course: Option<Course>,
    /// The spans with key shapes in the play.
    changed: Vec<usize>,
}

/// The place of each step of a play for its keys: its progress on the curve of the play, or its
/// part of the time of the play.
struct Course {
    /// The place before the first step (0), then the place of each step. They only rise.
    places: Vec<f64>,
    timing: Timing,
}

/// Everything recorded about one chapter.
#[derive(Default)]
pub struct Recording {
    /// Whether each step where a leaf changes is a key, with its place on the time of its play, and
    /// no animation is declared ([`Recording::oracle`]).
    every: bool,
    /// The output time of each recorded step, in frames (NaN on the tape of a move until
    /// its retime).
    pub(crate) times: Vec<f64>,
    /// The output frames: one more than the last.
    pub(crate) end: usize,
    pub(crate) spans: Vec<Span>,
    /// Open span of each leaf on screen at the last frame.
    pub(crate) open: IdMap<usize>,
    /// The picture files of the rounds of the loops: a picture layer of a round names its file by
    /// its place here.
    pub(crate) files: Vec<Rc<ImageFile>>,
    /// The steps of the play that runs, when code can change a shape in it.
    steps: Option<Steps>,
    /// Spans from bottom to top: a list linked by `next` and `prev` ([`Recording::order`]).
    pub(crate) order: Order,
    /// The place of each open span in the drawing order of the last frame.
    rank: Vec<usize>,
    /// The serial numbers of the top-level objects of the stage at the last walk.
    tops: Vec<usize>,
    /// The serial numbers of every member of the stage at the last walk.
    on_stage: IdSet,
    /// The count of the changes of children at the last frame ([`aula_mobject::structure`]).
    structure: u64,
    /// The count of the reads of the written nodes after the last one of this recording
    /// ([`aula_mobject::drains`]).
    drain: u64,
    /// The stage was walked at least once.
    walked: bool,
    /// The next frame reads every leaf: a play that declared ended ([`Recording::played`]).
    dirty: bool,
    /// The leaves of the objects in screen space: the ambient motion does not move them.
    pub(crate) fixed_in_frame: IdSet,
    /// The camera frame of the chapter, from its first use: a leaf that no layer draws.
    pub(crate) camera_frame: Option<Mob>,
    /// The leaves of the light and of the focus of the camera, as one group, from their first use.
    camera_effects: Option<Mob>,
    /// The zoomed camera of the chapter, from its first use. Its view is a leaf that no layer draws.
    pub(crate) zoomed: Option<Zoomed>,
    /// The leaves of the zoomed display, with the members that it had.
    pub(crate) zoomed_members: IdSet,
    /// The keys of the ambient motion ([`aula_stage::ambient_motion`]): with keys, the file
    /// has an ambient motion layer, and it is the parent of each layer that is not in screen space.
    pub(crate) ambient_motion: Vec<Key>,
    /// The frames of the fade of world space at the end of the chapter; 0: no fade.
    pub(crate) end_fade: i64,
    pub(crate) pool: Pool,
    scratch: Scratch,
    /// The bytes that the recording keeps for the limit [`RECORDING_BYTES`], without the outline
    /// pool: the keys and the rate tables.
    pub(crate) bytes: usize,
    /// The first limit that the frames went over: the recording keeps no more looks.
    pub(crate) breach: Option<Breach>,
    /// True after a breach, also when the engine took it.
    stopped: bool,
    /// The leaves that a declared animation of the play that runs draws, by their serial
    /// number ([`aula_mobject::declare`]).
    active: IdMap<Active>,
    /// The leaves that two animations of the play that runs declared from the same step: the
    /// recording reads their looks.
    observed: IdSet,
    /// The clocks of the scene, in the order of their making.
    pub(crate) clocks: Vec<SceneClock>,
    /// The place in `clocks` of each clock of the engine.
    clock_ids: HashMap<u32, u32>,
    /// The run of each loop that is on the stage, in `runs`.
    loops: IdMap<usize>,
    /// The runs of the loops of the chapter.
    pub(crate) runs: Vec<Run>,
    /// The outlines of the scene, each one time.
    pub(crate) outlines: crate::scene::Outlines,
    /// The tables of the rates that are not built in ([`crate::scene::Scene::rates`]).
    pub(crate) tables: Vec<Vec<f32>>,
    /// The rate functions of `tables`, and their numbers in the scene.
    pub(crate) custom: Vec<(Rc<dyn Fn(f64) -> f64>, u32)>,
    /// The lines of the calls of the chapter that show an object first, in order.
    pub(crate) places: Vec<Location>,
    /// The line of the call that runs.
    place: Location,
    /// The line that first showed each leaf, in `places` ([`Recording::weigh`]).
    pub(crate) place_of: IdMap<u32>,
    /// The declarations of the chapter so far.
    declarations: usize,
}

/// What a clock of the scene follows.
#[derive(Clone, Copy, Debug)]
pub(crate) enum ClockParent {
    /// Another clock of the scene.
    Clock(u32),
    /// The time: the clock goes from 0 to 1 over `count` recorded steps from step `first`.
    Root { first: usize, count: usize },
    /// The time, for a loop that comes onto the screen at recorded frame `first`: rounds of
    /// `seconds`, from the part `start_at` of the first one.
    Loop { first: usize, seconds: f64, start_at: f64 },
}

/// A loop from the frame where it comes onto the stage to the frame where it leaves: its clock
/// and the layers of its round.
pub(crate) struct Run {
    pub(crate) clock: u32,
    /// The layers of the round ([`crate::looping::Round`]) with the numbers of the clocks, the
    /// rates, the outlines and the picture files of this recording.
    pub(crate) layers: Vec<Layer>,
}

/// A clock of the scene, before the frames have their output times.
#[derive(Clone, Copy, Debug)]
pub(crate) struct SceneClock {
    pub(crate) parent: ClockParent,
    pub(crate) a: f64,
    pub(crate) b: f64,
    pub(crate) rate: u32,
}

/// A leaf that a declared animation draws: the animation's mark, its segment, and the part of
/// the leaf's frames that it draws so far.
pub(crate) struct Active {
    /// The leaf.
    mob: Mob,
    /// The mark of the animation ([`Mob::owner`]).
    token: u32,
    /// The count of the writes of the leaf at the declaration ([`Mob::writes`]).
    writes: u32,
    /// The recorded frame of the declaration: the first frame of the animation.
    declared: usize,
    /// The place of the declaration among those of the chapter.
    order: usize,
    /// The first recorded frame of the part in `span`.
    start: usize,
    /// The span that the part is in: the open span of the leaf when it was declared, or the span
    /// where the recording first saw it on screen. An animation that adds nothing to the stage
    /// (`Uncreate`) has no walk of the stage, and its leaf can leave the stage at its end.
    span: Option<usize>,
    /// The segment.
    kind: SegmentKind,
    /// The look of the leaf at the start of the segment: a span that the animation opens
    /// starts with it.
    look: Look,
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
}

/// One leaf drawn on a frame: its node, its new look (none when it did not change: its span
/// has it), its `z_index`, and its cap and join.
pub(crate) type Drawn = (Mob, Option<Look>, f64, [u8; 2]);

/// The buffers of one frame, kept for the next one.
#[derive(Default)]
pub(crate) struct Scratch {
    drawn: Vec<Drawn>,
    /// The `z_index` and the cap and join of each leaf drawn.
    present: IdMap<(f64, [u8; 2])>,
    staying: Vec<usize>,
    ranks: Vec<usize>,
}

impl Recording {
    /// The recording that the tests compare the frames against: it takes no description of an
    /// animation, and each step where a leaf changes is a key.
    pub fn oracle() -> Self {
        Recording { every: true, ..Recording::default() }
    }

    /// Records a frame of the stage at the next whole output frame.
    pub fn frame(&mut self, mobjects: &[Mob]) {
        self.record(mobjects, Some(self.end as f64));
    }

    /// The output frame where recorded frame `f` shows first: its time rounded up.
    pub(crate) fn shown(&self, f: usize) -> usize {
        self.times[f].ceil() as usize
    }

    /// Records a step of the stage at the time `at` in output frames, or on the tape of a move
    /// (`None`).
    ///
    /// The recording reads only the nodes written since the last frame
    /// ([`aula_mobject::take_written`]): a node that is not written looks as it did. It walks the
    /// stage only when the list of the stage or the children of a node changed, or a written
    /// leaf starts or stops to draw or changes its place in the drawing order. It reads every
    /// leaf on the first frame, when another reader took written nodes, after a play that
    /// declared ([`Recording::played`]), and when it takes no declaration.
    pub(crate) fn record(&mut self, mobjects: &[Mob], at: Option<f64>) {
        let (written, fresh) = if self.every {
            (Vec::new(), false)
        } else {
            let fresh = self.walked && aula_mobject::drains() == self.drain;
            let written = aula_mobject::take_written();
            self.drain = aula_mobject::drains();
            (written, fresh)
        };
        let f = self.times.len();
        self.times.push(at.unwrap_or(f64::NAN));
        if let Some(at) = at {
            self.end = self.end.max(at as usize + 1);
        }
        if self.stopped {
            return;
        }
        let structure = aula_mobject::structure();
        let all = !fresh || std::mem::take(&mut self.dirty);
        let same = !all
            && structure == self.structure
            && self.tops.len() == mobjects.len()
            && self.tops.iter().zip(mobjects).all(|(&id, m)| id == m.id());
        self.structure = structure;
        if !(same && self.calm(f, &written)) {
            self.tops.clear();
            self.tops.extend(mobjects.iter().map(Mob::id));
            let written: IdSet = written.iter().map(Mob::id).collect();
            self.walk(f, mobjects, &written, all);
        }
        if self.bytes + self.outlines.bytes() > RECORDING_BYTES {
            self.stop(Breach {
                message: format!(
                    "the recording of this chapter is over {} at this move: {}",
                    memory(RECORDING_BYTES as u64, Memory::Has),
                    self.stored()
                ),
                hint: "use fewer objects or fewer points in this move, or make the move shorter; an animation of `m` stores no outline for each step",
                code: "limit-recording",
            });
        }
    }

    /// What the recording keeps, for the error of its limit: the shapes that code changes in the play that runs, and
    /// their outlines. Outside such a play, the outlines of the chapter.
    fn stored(&self) -> String {
        let changed = self.spans.iter().filter_map(|s| s.thinning.as_ref()).map(|(_, t)| t.keys());
        let (shapes, outlines) = changed
            .filter(|&keys| keys > 1)
            .fold((0, 0), |(shapes, outlines), keys| (shapes + 1, outlines + keys));
        if shapes == 0 {
            return format!(
                "the chapter has {}",
                plural(self.outlines.len(), "outline", "outlines")
            );
        }
        format!(
            "code changes {}, and the move keeps {}",
            plural(shapes, "shape", "shapes"),
            plural(outlines, "outline", "outlines")
        )
    }

    /// Records frame `f` of a stage whose structure did not change from only the `written`
    /// nodes: each written leaf that is drawn gets its new look. False, with no change, when a
    /// written leaf starts or stops to draw, or changes its `z_index` or its cap or join: the
    /// frame walks the stage.
    fn calm(&mut self, f: usize, written: &[Mob]) -> bool {
        let mut seen: Vec<(usize, Look)> = Vec::new();
        let mut walk = false;
        for m in written {
            let id = m.id();
            if self.drawn_by_declaration(m, f) {
                match self.open.get(&id) {
                    Some(&s) => {
                        self.bind(id, s, f);
                        continue;
                    }
                    None => {
                        walk = true;
                        break;
                    }
                }
            }
            if let Some(&s) = self.open.get(&id) {
                let span = &self.spans[s];
                match look(m, &mut self.pool) {
                    Some(l) if m.z_index() == span.z && l.ends == span.ends => {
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
            return false;
        }
        for (s, l) in seen {
            self.see(s, f, l);
        }
        true
    }

    /// Records frame `f` by a walk of the stage. With `all`, it reads every leaf; else only
    /// the leaves in `written` and those that did not draw on the last frame. A frame with more
    /// shapes than [`SHAPES`] stops the recording.
    fn walk(&mut self, f: usize, mobjects: &[Mob], written: &IdSet, all: bool) {
        self.walked = true;
        self.on_stage.clear();
        let mut drawn = std::mem::take(&mut self.scratch.drawn);
        let views = [self.camera_frame.clone(), self.zoomed.as_ref().map(|z| z.view.clone())];
        let effects = self.camera_effects.clone();
        for top in mobjects.iter().chain(views.iter().flatten()).chain(&effects) {
            for m in top.family() {
                let id = m.id();
                // A leaf that is twice on the stage draws one time, at its first place.
                if !self.on_stage.insert(id) {
                    continue;
                }
                self.run_of(&m, f);
                let declared = self.drawn_by_declaration(&m, f);
                let open = self.open.get(&id).map(|&s| &self.spans[s]);
                if let Some(span) = open.filter(|_| declared || (!all && !written.contains(&id))) {
                    let (z, ends) = (span.z, span.ends);
                    drawn.push((m, None, z, ends));
                    continue;
                }
                let l = if declared {
                    self.active.get(&id).map(|a| a.look.clone())
                } else {
                    look(&m, &mut self.pool)
                };
                if let Some(l) = l {
                    let (z, ends) = (m.z_index(), l.ends);
                    drawn.push((m, Some(l), z, ends));
                }
            }
        }
        self.loops.retain(|id, _| self.on_stage.contains(id));
        let shapes: usize = drawn
            .iter()
            .filter(|d| d.0.camera_effect().is_none())
            .map(|d| d.0.id())
            .filter(|id| !self.fixed_in_frame.contains(id))
            .filter(|id| !self.is_view(*id))
            .map(|id| self.loops.get(&id).map_or(1, |&run| self.runs[run].layers.len()))
            .sum();
        if shapes > SHAPES {
            self.stop(Breach {
                message: format!(
                    "this move shows {} shapes at one time; the limit is {}",
                    count(shapes),
                    count(SHAPES)
                ),
                hint: "draw many small marks as one object: one path (m.VMobject().setPointsAsCorners(points)), or one path with many parts",
                code: "limit-shapes",
            });
            for (_, l, _, _) in drawn.drain(..) {
                l.into_iter().for_each(|l| self.pool.give(l));
            }
            self.scratch.drawn = drawn;
            return;
        }
        // Manim draws the members sorted by `z_index` (a stable sort). A layer has one cap and
        // one join: a change of them starts a new span, as a change of `z_index` does.
        drawn.sort_by(|a, b| a.2.total_cmp(&b.2));
        // Close the spans of leaves that left or changed their `z_index`.
        let present = &mut self.scratch.present;
        present.clear();
        present.extend(drawn.iter().map(|d| (d.0.id(), (d.2, d.3))));
        let mut closed = Vec::new();
        self.open.retain(|id, span| {
            let s = &self.spans[*span];
            let keep = present.get(id).is_some_and(|(z, ends)| *z == s.z && *ends == s.ends);
            if !keep {
                closed.push(*span);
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
            let ranks = &mut self.scratch.ranks;
            ranks.clear();
            ranks.extend(staying.iter().map(|id| self.rank[self.open[id]]));
            if !ranks.is_sorted_by(|a, b| a < b) {
                let kept = longest_increasing(ranks);
                for (k, id) in staying.iter().enumerate() {
                    if !kept[k]
                        && let Some(span) = self.open.remove(id)
                    {
                        closed.push(span);
                    }
                }
            }
        }
        for s in closed {
            self.close(s, f);
        }
        let mut previous: Option<usize> = None;
        for (rank, (m, l, z, _)) in drawn.drain(..).enumerate() {
            let id = m.id();
            let span = match self.open.get(&id) {
                Some(&s) => {
                    if let Some(l) = l {
                        self.see(s, f, l);
                    }
                    s
                }
                None => {
                    // A leaf whose span closed for its new order has no new look: it did not
                    // change, or a declared animation draws it.
                    let l = l.or_else(|| match self.active.get(&id) {
                        Some(a) => Some(a.look.clone()),
                        None => look(&m, &mut self.pool),
                    });
                    let Some(l) = l else { continue };
                    let s = self.spans.len();
                    let hold = self.hold(&l);
                    self.spans.push(Span {
                        leaf: id,
                        start: f,
                        end: 0,
                        z,
                        ends: l.ends,
                        image: l.image.clone(),
                        run: self.loops.get(&id).copied(),
                        effect: m.camera_effect(),
                        parts: vec![Part { start: f, kind: hold }],
                        last: l,
                        restart: false,
                        thinning: None,
                    });
                    self.first_shown(id);
                    self.open.insert(id, s);
                    // Above the leaf drawn just before it on this frame.
                    self.order.insert(previous, s);
                    s
                }
            };
            self.bind(id, span, f);
            if self.rank.len() <= span {
                self.rank.resize(span + 1, 0);
            }
            self.rank[span] = rank;
            previous = Some(span);
        }
        self.scratch.drawn = drawn;
    }

    /// What draws one look.
    fn hold(&mut self, look: &Look) -> SegmentKind {
        SegmentKind::Hold { outline: self.outlines.add(&look.paths), paint: stored(look.paint) }
    }

    /// The leaf of open span `s` has look `l` at recorded step `f`.
    fn see(&mut self, s: usize, f: usize, l: Look) {
        let span = &mut self.spans[s];
        let restart = std::mem::take(&mut span.restart);
        if !restart && span.last == l {
            self.pool.give(l);
            return;
        }
        if self.steps.is_some() {
            self.key_step(s, f, &l, restart);
        } else {
            let hold = self.hold(&l);
            self.spans[s].put(f, hold);
        }
        self.pool.give(std::mem::replace(&mut self.spans[s].last, l));
    }

    /// True for the leaf of the camera frame and for that of the view of the zoomed camera.
    pub(crate) fn is_view(&self, id: usize) -> bool {
        let is = |view: &Mob| view.id() == id;
        self.camera_frame.as_ref().is_some_and(is)
            || self.zoomed.as_ref().is_some_and(|zoomed| is(&zoomed.view))
    }

    /// Code gives the leaf of span `s` the look `l` at step `f` of the play that runs. After a
    /// declared animation (`restart`), the first key is on this step; else the leaf goes from its
    /// last look, on the step before.
    fn key_step(&mut self, s: usize, f: usize, l: &Look, restart: bool) {
        self.make_course();
        let is_view = self.is_view(self.spans[s].leaf);
        let steps = self.steps.as_mut().expect("the steps of a play");
        let course = steps.course.as_ref().expect("made above");
        let error = if is_view { VIEW_ERROR } else { POINT_ERROR };
        let (before, at) = (course.places[f - steps.first], course.places[f - steps.first + 1]);
        let (span, pool) = (&mut self.spans[s], &mut self.outlines);
        let last = &span.last;
        let kept = span.thinning.as_ref().map_or(0, |(_, thinning)| thinning.bytes());
        let (_, thinning) = span.thinning.get_or_insert_with(|| {
            steps.changed.push(s);
            let thinning = match restart {
                true => Thinning::new(at, l, error, self.every, pool),
                false => Thinning::new(before, last, error, self.every, pool),
            };
            (f, Box::new(thinning))
        });
        if thinning.at() < before {
            thinning.step(before, last, last, pool);
        }
        if thinning.at() < at {
            thinning.step(at, l, last, pool);
        }
        self.bytes = self.bytes - kept + thinning.bytes();
    }

    /// Makes the places of the steps of the play that runs, once: on its curve when that rises on
    /// each step, else on its time.
    fn make_course(&mut self) {
        let Some(steps) = self.steps.as_ref().filter(|steps| steps.course.is_none()) else {
            return;
        };
        let (first, count, curve) = (steps.first, steps.count, steps.curve.clone());
        let curve = curve.filter(|_| !self.every).map(|curve| self.rate_id(&curve));
        let linear = Named::Linear.id();
        let places_on = |tables: &[Vec<f32>], rate: u32| -> Vec<f64> {
            let at = |x: f64| match rate & RATE_TABLE {
                0 => Named::of(rate).map_or(x, |n| n.function()(x)),
                _ => table_at(|k| tables[(rate & !RATE_TABLE) as usize][k], x),
            };
            (0..=count).map(|k| at(k as f64 / count as f64)).collect()
        };
        let on_curve = curve
            .map(|rate| (rate, places_on(&self.tables, rate)))
            .filter(|(_, places)| places.is_sorted_by(|a, b| a < b));
        let (rate, places) = on_curve.unwrap_or_else(|| (linear, places_on(&[], linear)));
        let clock = self.clocks.len() as u32;
        let parent = ClockParent::Root { first, count };
        self.clocks.push(SceneClock { parent, a: 1.0, b: 0.0, rate: linear });
        let timing = Timing { clock, a: 1.0, b: 0.0, rate };
        self.steps.as_mut().expect("the steps of a play").course = Some(Course { places, timing });
    }

    /// The code of the play that runs changes the leaf of span `s` no more: its key shapes are a
    /// part of the span.
    fn end_keys(&mut self, s: usize) {
        let span = &mut self.spans[s];
        let Some((start, thinning)) = span.thinning.take() else { return };
        self.bytes -= thinning.bytes();
        let mut keys = thinning.end(&span.last, &mut self.outlines);
        self.bytes += keys.len() * size_of::<ShapeKey>();
        let course = self.steps.as_ref().and_then(|steps| steps.course.as_ref());
        let timing = course.expect("the keys have places").timing;
        let kind = match keys.pop() {
            Some(only) if keys.is_empty() => {
                SegmentKind::Hold { outline: only.outline, paint: only.paint }
            }
            last => {
                keys.extend(last);
                SegmentKind::Keys { keys, timing }
            }
        };
        span.put(start, kind);
    }

    /// Span `s` ends before recorded step `f`.
    fn close(&mut self, s: usize, f: usize) {
        self.end_keys(s);
        let span = &mut self.spans[s];
        span.end = f;
        span.parts.shrink_to_fit();
        span.last.paths = Vec::new();
    }

    /// The run of `m` when it is a loop: the one that it has since it came onto the stage, or a new
    /// one from recorded frame `f`.
    fn run_of(&mut self, m: &Mob, f: usize) {
        if self.loops.contains_key(&m.id()) {
            return;
        }
        let Some(body) = m.loop_body() else { return };
        let run = self.start_round(&body, f);
        self.runs.push(run);
        self.loops.insert(m.id(), self.runs.len() - 1);
    }

    /// Leaf `id` shows: when it is the first time, the call that runs showed it.
    fn first_shown(&mut self, id: usize) {
        if let std::collections::hash_map::Entry::Vacant(e) = self.place_of.entry(id) {
            if self.places.last() != Some(&self.place) {
                self.places.push(self.place.clone());
            }
            e.insert(self.places.len() as u32 - 1);
        }
    }

    /// Whether a declared animation draws leaf `m` at recorded frame `f`: no one wrote the leaf
    /// since the declaration, or the animation wrote it last. When another writer wrote it, the
    /// animation stops to draw it: the recording keeps its looks from `f`.
    fn drawn_by_declaration(&mut self, m: &Mob, f: usize) -> bool {
        let id = m.id();
        let Some(a) = self.active.get(&id) else { return false };
        if m.writes() == a.writes || m.owner() == a.token {
            return true;
        }
        let a = self.active.remove(&id).expect("an active leaf");
        if let Some(s) = a.span.or_else(|| self.open.get(&id).copied()) {
            self.end_part(s, a.start, f, a.kind);
            self.spans[s].restart = true;
        }
        self.pool.give(a.look);
        false
    }

    /// The part of a declared leaf in span `s` from recorded frame `start` ends before frame
    /// `f` (or where the span ended): the span keeps it, unless it has no frame.
    fn end_part(&mut self, s: usize, start: usize, f: usize, kind: SegmentKind) {
        let span = &mut self.spans[s];
        let f = if self.open.get(&span.leaf) == Some(&s) { f } else { f.min(span.end) };
        if f > start {
            span.put(start, kind);
        }
    }

    /// Declared leaf `id` shows in span `s` at recorded frame `f`: when it showed in another
    /// span before, its part there ends, and a new part starts in `s`.
    fn bind(&mut self, id: usize, s: usize, f: usize) {
        let Some(a) = self.active.get_mut(&id) else { return };
        match a.span {
            Some(old) if old == s => {}
            Some(old) => {
                let (start, kind) = (a.start, a.kind.clone());
                a.span = Some(s);
                a.start = f;
                self.end_part(old, start, f, kind);
            }
            None => {
                a.span = Some(s);
                a.start = a.start.max(self.spans[s].start);
            }
        }
    }

    /// The animations of the play that runs declared `clocks` and `segments`, from the next
    /// recorded frame ([`aula_mobject::declare`]).
    pub(crate) fn declare(&mut self, clocks: Vec<DeclaredClock>, segments: Vec<DeclaredSegment>) {
        let now = self.times.len();
        for c in clocks {
            let parent = match c.parent {
                Parent::Steps(count) => ClockParent::Root { first: now, count },
                Parent::Clock(p) => ClockParent::Clock(self.clock_ids[&p]),
            };
            let rate = self.rate_id(&c.rate);
            self.clock_ids.insert(c.id, self.clocks.len() as u32);
            self.clocks.push(SceneClock { parent, a: c.a, b: c.b, rate });
        }
        if self.every || self.stopped {
            return;
        }
        for mut seg in segments {
            let id = seg.leaf.id();
            if self.observed.contains(&id) {
                continue;
            }
            if let Some(old) = self.active.remove(&id) {
                if old.declared == now {
                    // Two animations from the same step: the recording reads the looks.
                    self.observed.insert(id);
                    self.pool.give(old.look);
                    continue;
                }
                // An animation after another one (a succession): the first one ends.
                if let Some(s) = old.span.or_else(|| self.open.get(&id).copied()) {
                    self.end_part(s, old.start, now, old.kind);
                }
                self.pool.give(old.look);
            }
            // An animation after code that changed the leaf.
            if let Some(&s) = self.open.get(&id) {
                self.end_keys(s);
            }
            seg.clock = self.clock_ids[&seg.clock];
            let (kind, look) = self.segment_of(&seg);
            let active = Active {
                mob: seg.leaf,
                token: seg.token,
                writes: seg.writes,
                declared: now,
                order: self.declarations,
                start: now,
                span: self.open.get(&id).copied(),
                kind,
                look,
            };
            self.declarations += 1;
            self.active.insert(id, active);
        }
    }

    /// The next `count` steps are those of one play or one wait ([`FrameSink::steps`]).
    pub(crate) fn steps(&mut self, count: usize, curve: Option<Rate>) {
        let first = self.times.len();
        self.steps = Some(Steps { first, count, curve, course: None, changed: Vec::new() });
    }

    /// The play whose animations declared, or whose steps were given, ended at the last recorded
    /// step: the key shapes of its leaves are complete, each declared leaf that shows gets its look
    /// after that step, and the next step reads every leaf when an animation declared.
    pub(crate) fn played(&mut self) {
        let changed = self.steps.as_mut().map(|steps| std::mem::take(&mut steps.changed));
        for s in changed.into_iter().flatten() {
            self.end_keys(s);
        }
        self.steps = None;
        self.observed.clear();
        if self.active.is_empty() {
            return;
        }
        self.dirty = true;
        let next = self.times.len();
        // In the order of the declarations: the clocks of the scene have the same numbers on each
        // run.
        let mut leaves: Vec<(usize, usize)> =
            self.active.iter().map(|(&id, a)| (a.order, id)).collect();
        leaves.sort_unstable();
        for (_, id) in leaves {
            let a = self.active.remove(&id).expect("an active leaf");
            if let Some(s) = a.span.or_else(|| self.open.get(&id).copied()) {
                self.end_part(s, a.start, next, a.kind);
                if self.open.get(&id) == Some(&s)
                    && !self.stopped
                    && let Some(l) = look(&a.mob, &mut self.pool)
                {
                    self.spans[s].restart = true;
                    self.see(s, next, l);
                }
            }
            self.pool.give(a.look);
        }
    }

    /// The frames went over a limit: keep its error for the engine, and no more looks.
    fn stop(&mut self, breach: Breach) {
        if !self.stopped {
            self.breach = Some(breach);
            self.stopped = true;
        }
    }

    /// The tape of a move ends: its last `times.len()` recorded steps get their output times.
    pub(crate) fn retime(&mut self, times: &[f64]) {
        let from = self.times.len() - times.len();
        self.times[from..].copy_from_slice(times);
        if let Some(last) = times.last() {
            self.end = self.end.max(last.floor() as usize + 1);
        }
    }

    /// Output frames recorded.
    pub fn frames(&self) -> usize {
        self.end
    }
}

/// The place of `file` in `files`, which gets it when it is a new one.
pub(crate) fn file_of(files: &mut Vec<Rc<ImageFile>>, file: &Rc<ImageFile>) -> u32 {
    let at = files.iter().position(|f| **f == **file).unwrap_or_else(|| {
        files.push(file.clone());
        files.len() - 1
    });
    at as u32
}

/// Marks the members of one longest strictly increasing subsequence of `xs`.
fn longest_increasing(xs: &[usize]) -> Vec<bool> {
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
    fn call(&mut self, place: &Location) {
        self.0.borrow_mut().place = place.clone();
    }

    fn declares(&self) -> bool {
        !self.0.borrow().every
    }

    fn declare(&mut self, clocks: Vec<DeclaredClock>, segments: Vec<DeclaredSegment>) {
        self.0.borrow_mut().declare(clocks, segments);
    }

    fn played(&mut self) {
        self.0.borrow_mut().played();
    }

    fn steps(&mut self, count: usize, curve: Option<Rate>) {
        self.0.borrow_mut().steps(count, curve);
    }

    fn frame(&mut self, mobjects: &[Mob], at: Option<f64>) {
        self.0.borrow_mut().record(mobjects, at);
    }

    fn retime(&mut self, times: &[f64]) {
        self.0.borrow_mut().retime(times);
    }

    fn fixed_in_frame(&mut self, leaves: &[usize]) {
        self.0.borrow_mut().fixed_in_frame.extend(leaves.iter().copied());
    }

    fn camera_frame(&mut self, frame: &Mob) {
        let mut recording = self.0.borrow_mut();
        if recording.camera_frame.is_none() {
            recording.camera_frame = Some(frame.clone());
            // The next step reads the stage with the frame.
            recording.dirty = true;
        }
    }

    fn camera_effects(&mut self, leaves: &Mob) {
        let mut recording = self.0.borrow_mut();
        if recording.camera_effects.is_none() {
            recording.camera_effects = Some(leaves.clone());
            recording.dirty = true;
        }
    }

    fn zoomed(&mut self, zoomed: &Zoomed) {
        let mut recording = self.0.borrow_mut();
        recording.zoomed_members.extend(zoomed.display.family().iter().map(Mob::id));
        if recording.zoomed.is_none() {
            recording.zoomed = Some(zoomed.clone());
            // The next step reads the stage with the view.
            recording.dirty = true;
        }
    }

    fn ambient_motion(&mut self, keys: &[Key]) {
        self.0.borrow_mut().ambient_motion = keys.to_vec();
    }

    fn end_fade(&mut self, frames: i64) {
        self.0.borrow_mut().end_fade = frames;
    }

    fn over(&mut self) -> Option<Breach> {
        self.0.borrow_mut().breach.take()
    }
}

/// The line cap: 1 butt, 2 round, 3 square.
fn cap(c: aula_mobject::CapStyle) -> u8 {
    match c {
        aula_mobject::CapStyle::Auto | aula_mobject::CapStyle::Butt => 1,
        aula_mobject::CapStyle::Round => 2,
        aula_mobject::CapStyle::Square => 3,
    }
}

/// The line join: 1 miter, 2 round, 3 bevel.
fn join(j: aula_mobject::JointType) -> u8 {
    match j {
        aula_mobject::JointType::Auto | aula_mobject::JointType::Miter => 1,
        aula_mobject::JointType::Round => 2,
        aula_mobject::JointType::Bevel => 3,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn dots(count: usize) -> Vec<Mob> {
        (0..count)
            .map(|i| {
                aula_mobject::shapes::dot(
                    [(i % 200) as f64 * 0.05, (i / 200) as f64 * 0.05],
                    0.01,
                    aula_mobject::color::WHITE,
                )
            })
            .collect()
    }

    #[test]
    fn a_frame_at_the_shape_limit_records_and_one_more_shape_is_an_error() {
        let mut at_limit = Recording::default();
        at_limit.frame(&dots(SHAPES));
        assert_eq!(at_limit.breach, None);
        assert_eq!(at_limit.spans.len(), SHAPES);
        // An object in screen space does not count.
        let logo = dots(1);
        at_limit.fixed_in_frame.extend(logo.iter().map(Mob::id));
        at_limit.frame(&[dots(SHAPES), logo].concat());
        assert_eq!(at_limit.breach, None);

        let mut over = Recording::default();
        over.frame(&dots(SHAPES + 1));
        let breach = over.breach.clone().unwrap();
        assert_eq!(
            breach.message,
            "this move shows 20,001 shapes at one time; the limit is 20,000"
        );
        assert_eq!(breach.code, "limit-shapes");
        assert!(over.spans.is_empty());
    }

    #[test]
    fn a_recording_over_its_limit_is_an_error_and_keeps_no_more_looks() {
        let mut r = Recording::default();
        let points: Vec<aula_mobject::P> = (0..1000).map(|i| [i as f64 * 0.01, 0.0]).collect();
        let line = aula_mobject::shapes::polyline(&points);
        // The recording is near its limit: one more outline of 999 curves goes over it.
        r.bytes = RECORDING_BYTES - 1000;
        r.frame(std::slice::from_ref(&line));
        let breach = r.breach.take().unwrap();
        assert_eq!(
            breach.message,
            "the recording of this chapter is over 1.0 GB at this move: the chapter has 1 outline"
        );
        assert_eq!(breach.code, "limit-recording");
        let spans = r.spans.len();
        line.shift([1.0, 1.0]);
        r.frame(std::slice::from_ref(&line));
        assert_eq!((r.spans.len(), r.breach.is_none(), r.frames()), (spans, true, 2));
    }

    /// The error of a play names the shapes that code changes in it, and how many of their outlines the recording keeps.
    #[test]
    fn a_play_that_goes_over_the_limit_names_the_shapes_that_code_changes() {
        let mut r = Recording::default();
        let points: Vec<aula_mobject::P> = (0..1000).map(|i| [i as f64 * 0.01, 0.0]).collect();
        let line = aula_mobject::shapes::polyline(&points);
        let still = aula_mobject::shapes::circle(1.0);
        let stage = [still, line.clone()];
        r.frame(&stage);
        r.steps(400, None);
        // The recording is near its limit: a hundred more outlines of 999 curves go over it.
        r.bytes = RECORDING_BYTES - 5_000_000;
        for _ in 0..400 {
            line.rotate(0.1);
            r.record(&stage, None);
        }
        let breach = r.breach.take().unwrap();
        let start = "the recording of this chapter is over 1.0 GB at this move: code changes 1 shape, and the move keeps ";
        let outlines =
            breach.message.strip_prefix(start).and_then(|rest| rest.strip_suffix(" outlines"));
        assert!(
            outlines.is_some_and(|n| n.parse::<u32>().is_ok_and(|n| n > 50)),
            "{}",
            breach.message
        );
        assert_eq!(
            breach.hint,
            "use fewer objects or fewer points in this move, or make the move shorter; an animation of `m` stores no outline for each step"
        );
    }

    /// Layers that show for the whole chapter are in a few nodes of the index, not in each
    /// second: the scene of 500 dots that stay grows little with the length of the chapter.
    #[test]
    fn the_index_does_not_grow_with_the_length_of_a_layer() {
        let bytes = |frames: usize| {
            let still = dots(500);
            let mut r = Recording::default();
            for _ in 0..frames {
                r.frame(&still);
            }
            r.scene([0.0; 3]).to_bytes().len()
        };
        let (short, long) = (bytes(640), bytes(6400));
        assert!(long < short + short / 10, "{short} bytes for 640 frames, {long} for 6 400");
    }

    /// A leaf in two groups on the stage draws one time, at its first place, in one span: not
    /// one new span for each frame.
    #[test]
    fn a_leaf_twice_on_the_stage_keeps_one_span() {
        let shared = dots(1).remove(0);
        let below = Mob::group([dots(1).remove(0), shared.clone()]);
        let above = Mob::group([shared.clone(), dots(1).remove(0)]);
        let mut r = Recording::default();
        for _ in 0..10 {
            shared.shift([0.01, 0.0]);
            r.frame(&[below.clone(), above.clone()]);
        }
        assert_eq!(r.spans.len(), 3);
        let order: Vec<usize> = r.order.iter().map(|s| r.spans[s].leaf).collect();
        assert_eq!(order, [below.child(0).id(), shared.id(), above.child(1).id()]);
    }

    #[test]
    fn longest_increasing_keeps_the_most_in_order() {
        assert_eq!(longest_increasing(&[1, 0, 2, 3]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[3, 0, 1, 2]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[]), Vec::<bool>::new());
    }
}
