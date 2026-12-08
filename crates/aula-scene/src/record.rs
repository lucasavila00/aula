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
//! **The camera.** The camera mode of a chapter ([`aula_engine::camera`]) moves the content over
//! the chapter. The engine gives its keys ([`FrameSink::camera`]), and the leaves of the chrome
//! ([`FrameSink::chrome`]), which the camera does not move.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use aula_core::limits::{Breach, grouped};
use aula_core::{ImageFile, Mob, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_engine::FrameSink;
use aula_engine::camera::Key;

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

/// One change of the look of a leaf: the recorded frame, the recorded frame before it where
/// the leaf was seen (none for the first), and the look.
pub(crate) struct Change {
    pub(crate) frame: usize,
    pub(crate) before: Option<usize>,
    pub(crate) look: Rc<Look>,
}

/// A stretch of recorded frames `[start, end)` during which a leaf is on screen, with its look
/// at each frame where it changed.
pub(crate) struct Span {
    pub(crate) start: usize,
    pub(crate) end: usize,
    /// The leaf's `z_index`: a new value starts a new span, in its new place.
    pub(crate) z: f64,
    pub(crate) changes: Vec<Change>,
    /// The last recorded frame where the leaf was seen.
    pub(crate) seen: usize,
}

impl Span {
    /// The leaf is seen at recorded frame `f` with look `l`.
    pub(crate) fn see(&mut self, f: usize, l: Look, pool: &mut Pool) {
        if *self.changes.last().unwrap().look == l {
            pool.give(l);
        } else {
            self.changes.push(Change { frame: f, before: Some(self.seen), look: Rc::new(l) });
        }
        self.seen = f;
    }
}

/// Everything recorded about one chapter.
#[derive(Default)]
pub struct Recording {
    /// Whether the document keeps every keyframe, with none left out as one that the player can
    /// interpolate (`Writer::property`). Only a test of that rule and the scene turn it on.
    pub(crate) full: bool,
    /// The output time of each recorded frame, in frames (NaN on the tape of a move until
    /// its retime).
    pub(crate) times: Vec<f64>,
    /// The output frames: one more than the last.
    pub(crate) end: usize,
    /// Kept alive so that node ids stay unique.
    pub(crate) mobs: HashMap<usize, Mob>,
    pub(crate) spans: Vec<Span>,
    /// Open span of each leaf on screen at the last frame.
    pub(crate) open: HashMap<usize, usize>,
    /// The spans of each leaf, in order.
    pub(crate) of_leaf: HashMap<usize, Vec<usize>>,
    /// Spans from bottom to top.
    pub(crate) order: Vec<usize>,
    /// The place of each span in `order`; valid unless `rank_valid` is false.
    pub(crate) rank: Vec<usize>,
    pub(crate) rank_valid: bool,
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

/// The buffers of one frame, kept for the next one.
#[derive(Default)]
pub(crate) struct Scratch {
    pub(crate) drawn: Vec<(usize, Look, f64)>,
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
    pub(crate) fn record(&mut self, mobjects: &[Mob], at: Option<usize>, held: &HashSet<usize>) {
        let f = self.times.len();
        self.times.push(at.map_or(f64::NAN, |at| at as f64));
        if let Some(at) = at {
            self.end = self.end.max(at + 1);
            self.move_held.clear();
            self.tape_start = f + 1;
        } else {
            self.move_held.extend(held.iter().copied());
        }
        if self.stopped {
            return;
        }
        let mut drawn = std::mem::take(&mut self.scratch.drawn);
        for top in mobjects {
            for m in top.family() {
                let l = if held.contains(&m.id()) {
                    Some(held_look(&m, &mut self.pool))
                } else {
                    look(&m, &mut self.pool)
                };
                if let Some(l) = l {
                    self.mobs.entry(m.id()).or_insert_with(|| m.clone());
                    drawn.push((m.id(), l, m.z_index()));
                }
            }
        }
        let shapes = drawn.iter().filter(|d| !self.chrome.contains(&d.0)).count();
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
            for (_, l, _) in drawn.drain(..) {
                self.pool.give(l);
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
        present.extend(drawn.iter().map(|d| (d.0, (d.2, d.1.ends))));
        self.open.retain(|id, span| {
            let s = &self.spans[*span];
            let keep = present
                .get(id)
                .is_some_and(|(z, ends)| *z == s.z && *ends == s.changes[0].look.ends);
            if !keep {
                self.spans[*span].end = f;
            }
            keep
        });
        // Leaves that stay but changed their drawing order (`bring_to_back`) get new spans
        // in the new order: all but the longest run that kept its order. One leaf, or none,
        // cannot change its order.
        let staying = &mut self.scratch.staying;
        staying.clear();
        staying.extend(drawn.iter().map(|d| d.0).filter(|id| self.open.contains_key(id)));
        if staying.len() > 1 {
            if !self.rank_valid {
                self.rank.resize(self.spans.len(), 0);
                for (i, &span) in self.order.iter().enumerate() {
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
                    }
                }
            }
        }
        let mut previous: Option<usize> = None;
        // The looks that this frame keeps: their number and their bytes.
        let (mut fresh, mut fresh_bytes) = (0, 0);
        for (id, l, z) in drawn.drain(..) {
            let span = match self.open.get(&id) {
                Some(&s) if held.contains(&id) => {
                    self.pool.give(l);
                    s
                }
                Some(&s) => {
                    let before = self.spans[s].changes.len();
                    self.spans[s].see(f, l, &mut self.pool);
                    if self.spans[s].changes.len() > before {
                        fresh += 1;
                        fresh_bytes += look_bytes(&self.spans[s].changes.last().unwrap().look);
                    }
                    s
                }
                None => {
                    fresh += 1;
                    fresh_bytes += look_bytes(&l);
                    let s = self.spans.len();
                    let change = Change { frame: f, before: None, look: Rc::new(l) };
                    self.spans.push(Span { start: f, end: 0, z, changes: vec![change], seen: f });
                    self.open.insert(id, s);
                    self.of_leaf.entry(id).or_default().push(s);
                    // Above the leaf drawn just before it on this frame.
                    let at = previous
                        .and_then(|p| self.order.iter().position(|&o| o == p))
                        .map_or(0, |i| i + 1);
                    self.order.insert(at, s);
                    self.rank_valid = false;
                    s
                }
            };
            previous = Some(span);
        }
        self.scratch.drawn = drawn;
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

    /// The frames went over a limit: keep its error for the engine, and no more looks.
    fn stop(&mut self, breach: Breach) {
        if !self.stopped {
            self.breach = Some(breach);
            self.stopped = true;
        }
    }

    /// The tape of a move ends: its last `times.len()` recorded frames get their output times.
    pub(crate) fn retime(&mut self, times: &[f64]) {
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
        if self.stopped {
            return;
        }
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
                if m.z_index() == self.spans[s].z && held.ends == self.spans[s].changes[0].look.ends
                {
                    self.spans[s].see(f, held, &mut self.pool);
                    previous = Some(s);
                    continue;
                }
                self.spans[s].end = f;
                if open_id == Some(s) {
                    self.open.remove(&id);
                }
                self.pool.give(held);
            }
            let Some(l) = look(m, &mut self.pool) else { continue };
            let z = m.z_index();
            let s = self.spans.len();
            let change = Change { frame: f, before: None, look: Rc::new(l) };
            self.spans.push(Span { start: f, end: 0, z, changes: vec![change], seen: f });
            self.mobs.entry(id).or_insert_with(|| m.clone());
            self.open.insert(id, s);
            self.of_leaf.entry(id).or_default().push(s);
            self.move_held.insert(id);
            let pos = previous
                .filter(|&p| self.spans[p].z == z)
                .and_then(|p| self.order.iter().position(|&o| o == p))
                .map(|i| i + 1)
                .unwrap_or_else(|| {
                    self.order.iter().rposition(|&o| self.spans[o].z <= z).map_or(0, |i| i + 1)
                });
            self.order.insert(pos, s);
            self.rank_valid = false;
            previous = Some(s);
        }
    }

    /// Output frames recorded.
    pub fn frames(&self) -> usize {
        self.end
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
    fn longest_increasing_keeps_the_most_in_order() {
        assert_eq!(longest_increasing(&[1, 0, 2, 3]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[3, 0, 1, 2]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[]), Vec::<bool>::new());
    }
}
