//! Recording a chapter frame by frame and writing it as Lottie JSON.
//!
//! The [`Recorder`] is the engine's frame sink: on every frame it reads each drawn
//! family member (a "leaf": a node with points) and keeps its look (outline in pixels,
//! fill, stroke) only when it changes. [`Recording::lottie`] then writes one shape
//! layer per stretch of frames a leaf is on screen:
//!
//! - the outline as bezier paths (`sh`), the fill (`fl`) and stroke (`st`) colours and
//!   opacities;
//! - a change that only moves or scales the outline becomes keyframes of the layer
//!   transform (position, scale), so moving text keeps one path per glyph;
//! - any other change keyframes the path itself. Consecutive frames interpolate
//!   linearly only when both use the same encoding (`Encoding::joins`); else the
//!   earlier one holds until the next frame.
//!
//! Layers keep the engine's drawing order. Text is already glyph outlines, so the
//! file has no text layers or fonts. A picture ([`aula_core::Kind::Image`]) is an image layer
//! with the file embedded as a data URL in the document's assets; its position, rotation,
//! scale and opacity are keyframed from the four corners of its path.
//!
//! **Times.** Each recorded frame has its time on the output frame grid. Outside a move, it is
//! a whole frame. A move runs once and records each of its parts on a tape that is never
//! shorter than the part. When the move ends, the engine compresses each part to its final
//! length ([`FrameSink::retime`]): the frames of the tape get times between whole frames, and
//! the last frame of each part lands on the last whole frame of the part. A keyframe keeps the
//! time of its frame. Layer in and out points round up to the next whole frame, and so does a
//! hold keyframe when no keyframe follows it before that frame: an instant change stays on the
//! grid. A property keeps one keyframe for each output frame at most, and a second one only
//! where a hold needs it. A linear keyframe that lies within a small error of the line between
//! its kept neighbours is left out (`Writer::property`). The leaves of an
//! object on the real clock ([`aula_core::Clock::Real`]) keep their place and their look on the
//! tape; the engine gives their looks at whole frames after the move ([`FrameSink::real`]).
//!
//! **The camera.** The camera mode of a chapter ([`aula_engine::camera`]) moves the content over
//! the chapter. When the engine gives keys of the camera ([`FrameSink::camera`]), the first layer of
//! the file is a null layer (`ty` 3) with its anchor at the centre of the frame: its position and
//! scale follow the keys, each eased to the next with the ease of its key. Each layer that is not chrome
//! ([`FrameSink::chrome`]) has it as its `parent`, so velato and lottie-web draw the same camera.
//! With no keys (the mode `off`), the file has no camera layer and no `parent`.

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use aula_core::{ImageFile, Mob, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_engine::FrameSink;
use aula_engine::camera::Key;
use aula_engine::chapter::FPS;
use base64::Engine as _;

type Pt = [f64; 2];

/// One closed or open bezier path, in Lottie form (pixels, y down; tangents relative to
/// their vertex).
#[derive(Clone, Debug, Default, PartialEq)]
struct Bez {
    v: Vec<Pt>,
    i: Vec<Pt>,
    o: Vec<Pt>,
    closed: bool,
}

/// What a leaf looks like on one frame.
#[derive(Clone, Debug, PartialEq)]
struct Look {
    paths: Vec<Bez>,
    /// r, g, b, opacity.
    fill: [f64; 4],
    /// r, g, b, opacity, width in pixels.
    stroke: [f64; 5],
    /// Lottie's line cap and line join (`lc`, `lj`).
    ends: [u8; 2],
    /// The file of a picture: its path has the four corners that place it.
    image: Option<Rc<ImageFile>>,
}

fn px(p: Pt) -> Pt {
    [PIXEL_WIDTH as f64 / 2.0 + p[0] * SCALE, PIXEL_HEIGHT as f64 / 2.0 - p[1] * SCALE]
}

fn sub(a: Pt, b: Pt) -> Pt {
    [a[0] - b[0], a[1] - b[1]]
}

fn near(a: Pt, b: Pt) -> bool {
    (a[0] - b[0]).abs() < 1e-6 && (a[1] - b[1]).abs() < 1e-6
}

fn look(m: &Mob, pool: &mut Pool) -> Option<Look> {
    look_of(m, false, pool)
}

/// The look of a leaf on the real clock: as [`look`], but a leaf that draws nothing now keeps
/// its paths, with no fill and no stroke. Its layer stays, so the looks after its move
/// continue it.
fn held_look(m: &Mob, pool: &mut Pool) -> Look {
    look_of(m, true, pool).unwrap_or_else(|| Look {
        paths: vec![],
        fill: [0.0; 4],
        stroke: [0.0; 5],
        ends: [cap(m.node().style.cap), join(m.node().style.joint)],
        image: m.image_file(),
    })
}

/// The look of `m`; with `hidden`, also when it draws nothing (with no fill and no stroke).
fn look_of(m: &Mob, hidden: bool, pool: &mut Pool) -> Option<Look> {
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
fn point_blocks(points: &[Pt], pool: &mut Pool, out: &mut Vec<Bez>) {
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
struct Pool {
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

    fn give(&mut self, mut look: Look) {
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
struct Change {
    frame: usize,
    before: Option<usize>,
    look: Rc<Look>,
}

/// A stretch of recorded frames `[start, end)` during which a leaf is on screen, with its look
/// at each frame where it changed.
struct Span {
    start: usize,
    end: usize,
    /// The leaf's `z_index`: a new value starts a new span, in its new place.
    z: f64,
    changes: Vec<Change>,
    /// The last recorded frame where the leaf was seen.
    seen: usize,
}

impl Span {
    /// The leaf is seen at recorded frame `f` with look `l`.
    fn see(&mut self, f: usize, l: Look, pool: &mut Pool) {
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
    full: bool,
    /// The output time of each recorded frame, in frames (NaN on the tape of a move until
    /// its retime).
    times: Vec<f64>,
    /// The output frames: one more than the last.
    end: usize,
    /// Kept alive so that node ids stay unique.
    mobs: HashMap<usize, Mob>,
    spans: Vec<Span>,
    /// Open span of each leaf on screen at the last frame.
    open: HashMap<usize, usize>,
    /// The spans of each leaf, in order.
    of_leaf: HashMap<usize, Vec<usize>>,
    /// Spans from bottom to top.
    order: Vec<usize>,
    /// The place of each span in `order`; valid unless `rank_valid` is false.
    rank: Vec<usize>,
    rank_valid: bool,
    /// Leaves held on the real clock on the current move's tape, or opened by [`Self::real`].
    move_held: HashSet<usize>,
    /// The leaves of the chrome (the card and the docked heading): the camera does not move
    /// them.
    chrome: HashSet<usize>,
    /// The keys of the camera of the camera mode ([`aula_engine::camera`]): with keys, the file
    /// has a camera layer, and it is the parent of each layer that is not chrome.
    camera: Vec<Key>,
    pool: Pool,
    scratch: Scratch,
}

/// The buffers of one frame, kept for the next one.
#[derive(Default)]
struct Scratch {
    drawn: Vec<(usize, Look, f64)>,
    /// The `z_index` and the cap and join of each leaf drawn.
    present: HashMap<usize, (f64, [u8; 2])>,
    staying: Vec<usize>,
    ranks: Vec<usize>,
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
    fn shown(&self, f: usize) -> usize {
        self.times[f].ceil() as usize
    }

    /// Records a frame of the stage at output frame `at`, or on the tape of a move (`None`).
    /// The leaves in `held` (on the real clock) keep their place, and their look does not
    /// change.
    fn record(&mut self, mobjects: &[Mob], at: Option<usize>, held: &HashSet<usize>) {
        let f = self.times.len();
        self.times.push(at.map_or(f64::NAN, |at| at as f64));
        if let Some(at) = at {
            self.end = self.end.max(at + 1);
            self.move_held.clear();
        } else {
            self.move_held.extend(held.iter().copied());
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
        for (id, l, z) in drawn.drain(..) {
            let span = match self.open.get(&id) {
                Some(&s) if held.contains(&id) => {
                    self.pool.give(l);
                    s
                }
                Some(&s) => {
                    self.spans[s].see(f, l, &mut self.pool);
                    s
                }
                None => {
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
    }

    /// The tape of a move ends: its last `times.len()` recorded frames get their output times.
    fn retime(&mut self, times: &[f64]) {
        let from = self.times.len() - times.len();
        self.times[from..].copy_from_slice(times);
        if let Some(last) = times.last() {
            self.end = self.end.max(last.floor() as usize + 1);
        }
    }

    /// The looks of `leaves` (on the real clock) at whole output frame `at`, after the retime
    /// of their move. A leaf that is not on screen at `at` is skipped, and children added or
    /// replaced by a real-clock updater during the move open and close their spans at `at`.
    fn real(&mut self, at: usize, leaves: &[Mob]) {
        let f = self.times.len();
        self.times.push(at as f64);
        self.end = self.end.max(at + 1);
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

    /// The Lottie document at the engine's [`FPS`], `background` behind everything, as JSON
    /// text. The text is written straight from the recording, with no tree of values in
    /// between: the keys are in the order of their bytes, and a number is written as
    /// `serde_json` writes it.
    pub fn lottie(&self, name: &str, background: [f64; 3]) -> String {
        let end = self.end.max(1);
        let mut w = Writer { prune: !self.full, ..Writer::default() };
        let open_spans: HashSet<usize> = self.open.values().copied().collect();
        let stop_of =
            |s: usize| if open_spans.contains(&s) { end } else { self.shown(self.spans[s].end) };
        let mut files: Vec<Rc<ImageFile>> = Vec::new();
        for &s in self.order.iter().rev() {
            let span = &self.spans[s];
            if stop_of(s) > self.shown(span.start)
                && let Some(file) = &span.changes[0].look.image
                && !files.contains(file)
            {
                files.push(file.clone());
            }
        }
        w.raw(r#"{"assets":["#);
        for (i, file) in files.iter().enumerate() {
            if i > 0 {
                w.raw(",");
            }
            w.raw(&format!(
                r#"{{"e":1,"h":{},"id":"image_{i}","p":"data:{};base64,"#,
                file.height, file.mime
            ));
            w.raw(&base64::engine::general_purpose::STANDARD.encode(&file.bytes));
            w.raw(&format!(r#"","u":"","w":{}}}"#, file.width));
        }
        w.raw(r#"],"ddd":0,"fr":"#);
        w.num(FPS);
        w.raw(&format!(r#","h":{PIXEL_HEIGHT},"ip":0,"layers":["#));
        // The camera layer is the first layer: each layer that is not chrome is its child.
        let camera = (!self.camera.is_empty()).then_some(1);
        let chrome: HashSet<usize> =
            self.chrome.iter().filter_map(|id| self.of_leaf.get(id)).flatten().copied().collect();
        let mut layers = 0;
        if let Some(index) = camera {
            camera_layer(&mut w, index, &self.camera, end);
            w.raw(",");
            layers += 1;
        }
        for &s in self.order.iter().rev() {
            let span = &self.spans[s];
            let start = self.shown(span.start);
            let stop = stop_of(s);
            if stop > start {
                layers += 1;
                let parent = camera.filter(|_| !chrome.contains(&s));
                let at = Place { index: layers, start, stop, parent };
                match &span.changes[0].look.image {
                    Some(file) => {
                        let id = files.iter().position(|f| f == file).expect("collected above");
                        image_layer(&mut w, at, id, span, &self.times);
                    }
                    None => layer(&mut w, at, span, &self.times),
                }
                w.raw(",");
            }
        }
        let (width, height) = (PIXEL_WIDTH as f64, PIXEL_HEIGHT as f64);
        let rect = Bez {
            v: vec![[0.0, 0.0], [width, 0.0], [width, height], [0.0, height]],
            i: vec![[0.0, 0.0]; 4],
            o: vec![[0.0, 0.0]; 4],
            closed: true,
        };
        w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{},"ip":0,"ks":"#, layers + 1));
        w.raw(TRANSFORM_START);
        w.raw(r#"{"a":0,"k":[0.0,0.0]}"#);
        w.raw(TRANSFORM_MIDDLE);
        w.raw(r#"{"a":0,"k":[100.0,100.0]}}"#);
        w.raw(&format!(r#","nm":"background","op":{end},"shapes":[{{"it":["#));
        w.raw(r#"{"ks":{"a":0,"k":"#);
        w.path(&Uniform::of(std::iter::once(&rect)).view(&rect));
        w.raw(r#"},"ty":"sh"},{"c":{"a":0,"k":"#);
        w.floats(&[background[0], background[1], background[2], 1.0]);
        w.raw(r#"},"o":{"a":0,"k":100.0},"r":1,"ty":"fl"},"#);
        w.group_transform();
        w.raw(r#"],"nm":"background","ty":"gr"}],"sr":1,"st":0,"ty":4}],"nm":"#);
        w.string(name);
        w.raw(&format!(r#","op":{end},"v":"5.7.0","w":{PIXEL_WIDTH}}}"#));
        String::from_utf8(w.out).expect("the JSON is UTF-8")
    }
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
}

/// Where a layer is in the file: its index, its first output frame and the frame after its last,
/// and its parent (the camera layer), if any.
#[derive(Clone, Copy)]
struct Place {
    index: usize,
    start: usize,
    stop: usize,
    parent: Option<usize>,
}

impl Place {
    /// The parent of the layer, as the key after `op`.
    fn parent(&self) -> String {
        self.parent.map_or(String::new(), |p| format!(r#","parent":{p}"#))
    }
}

/// Writes the camera layer: a null layer (`ty` 3) with its anchor at the centre of the frame,
/// whose position and scale follow `keys`, from output frame 0 to `end`. Each key eases to the
/// next on the ease of its key, and the last key holds.
fn camera_layer(w: &mut Writer, index: usize, keys: &[Key], end: usize) {
    let (cx, cy) = (PIXEL_WIDTH as f64 / 2.0, PIXEL_HEIGHT as f64 / 2.0);
    let property = |w: &mut Writer, value: &dyn Fn(&Key) -> [f64; 2]| {
        w.raw(r#"{"a":1,"k":["#);
        for (k, key) in keys.iter().enumerate() {
            if k > 0 {
                w.raw(",");
            }
            if k + 1 == keys.len() {
                w.raw(r#"{"h":1,"s":"#);
            } else {
                w.raw(r#"{"i":{"x":"#);
                w.num(key.ease[2]);
                w.raw(r#","y":"#);
                w.num(key.ease[3]);
                w.raw(r#"},"o":{"x":"#);
                w.num(key.ease[0]);
                w.raw(r#","y":"#);
                w.num(key.ease[1]);
                w.raw(r#"},"s":"#);
            }
            w.floats(&value(key));
            w.raw(r#","t":"#);
            w.key_time(key.frame as f64);
            w.raw("}");
        }
        w.raw("]}");
    };
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":0,"ks":{{"a":{{"a":0,"k":"#));
    w.floats(&[cx, cy]);
    w.raw(r#"},"o":{"a":0,"k":100.0},"p":"#);
    property(w, &|k| [r4(cx + k.view.shift[0] * SCALE), r4(cy - k.view.shift[1] * SCALE)]);
    w.raw(r#","r":{"a":0,"k":0.0},"s":"#);
    property(w, &|k| [r4((1.0 + k.view.zoom) * 100.0); 2]);
    w.raw(&format!(r#"}},"nm":"camera","op":{end},"sr":1,"st":0,"ty":3}}"#));
}

/// Lottie's line cap: 1 butt, 2 round, 3 square.
fn cap(c: aula_core::CapStyle) -> u8 {
    match c {
        aula_core::CapStyle::Auto | aula_core::CapStyle::Butt => 1,
        aula_core::CapStyle::Round => 2,
        aula_core::CapStyle::Square => 3,
    }
}

/// Lottie's line join: 1 miter, 2 round, 3 bevel.
fn join(j: aula_core::JointType) -> u8 {
    match j {
        aula_core::JointType::Auto | aula_core::JointType::Miter => 1,
        aula_core::JointType::Round => 2,
        aula_core::JointType::Bevel => 3,
    }
}

/// To 0.001: the points of a path. The player halves a curve until its handles are within
/// 0.1 px of the chord, as Cairo does, and some curves are near that limit: the handles of the
/// halves of Manim's `Arc` are 0.0965 px from their chords. Points rounded to 0.01 px move them
/// past 0.1, and the player draws more chords than Cairo (#470).
fn r3(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0 + 0.0
}
fn r2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0 + 0.0
}
fn r4(x: f64) -> f64 {
    (x * 10000.0).round() / 10000.0 + 0.0
}

/// Two written numbers are the same: equal, or both not a number (`null`).
fn same(a: f64, b: f64) -> bool {
    a == b || (a.is_nan() && b.is_nan())
}

/// The path that a path property holds when it has no path: a point.
static NOTHING: Bez = Bez { v: Vec::new(), i: Vec::new(), o: Vec::new(), closed: false };

/// The paths of one property, as one vertex count and one closed flag.
///
/// lottie-web sizes a path from its first keyframe and never reads the vertex count or
/// closed flag of later ones: a contour that grows from nothing stays empty, and one
/// that gains or loses a vertex is cut or filled with stale points (broken glyphs after
/// a `transform` of text). So every keyframe is padded to the largest count with
/// zero-length curves at its last vertex, an empty one becomes a point, and when the
/// keyframes mix open and closed paths the closed ones are written open with an
/// explicit closing curve. The drawn outline does not change.
///
/// This is the rule; [`Uniform::view`] gives each path as it is written, with no copy.
#[derive(Clone, Copy)]
struct Uniform {
    /// Some path is open: the closed ones are open with a closing curve.
    open: bool,
    /// The vertex count.
    n: usize,
    /// The vertex of an empty path.
    point: Pt,
}

impl Uniform {
    fn of<'a>(paths: impl Iterator<Item = &'a Bez> + Clone) -> Uniform {
        let open = paths.clone().any(|p| !p.closed && !p.v.is_empty());
        let n = paths
            .clone()
            .map(|p| p.v.len() + usize::from(open && p.closed && !p.v.is_empty()))
            .max()
            .unwrap_or(0);
        let point = paths.into_iter().find_map(|p| p.v.first().copied()).unwrap_or([0.0, 0.0]);
        Uniform { open, n, point }
    }

    fn view<'a>(&self, path: &'a Bez) -> Padded<'a> {
        Padded { rule: *self, path, closing: self.open && path.closed && !path.v.is_empty() }
    }
}

/// One path as [`Uniform`] writes it.
#[derive(Clone, Copy)]
struct Padded<'a> {
    rule: Uniform,
    path: &'a Bez,
    /// The closing curve is written: the path is closed and the others are open.
    closing: bool,
}

impl Padded<'_> {
    fn closed(&self) -> bool {
        !self.rule.open
    }

    /// The vertices written before the padding.
    fn own(&self) -> usize {
        self.path.v.len() + usize::from(self.closing)
    }

    fn v(&self, j: usize) -> Pt {
        let p = self.path;
        if p.v.is_empty() {
            self.rule.point
        } else if j < p.v.len() {
            p.v[j]
        } else if self.closing {
            p.v[0]
        } else {
            p.v[p.v.len() - 1]
        }
    }

    fn i(&self, j: usize) -> Pt {
        let p = self.path;
        match j {
            0 if self.closing => [0.0, 0.0],
            _ if j < p.i.len() => p.i[j],
            _ if self.closing && j == p.i.len() => p.i[0],
            _ => [0.0, 0.0],
        }
    }

    fn o(&self, j: usize) -> Pt {
        let p = self.path;
        let own = self.own();
        // The tangent out of the last written vertex moves to the end of the padding.
        let last = if own > 0 && !self.closing { p.o[own - 1] } else { [0.0, 0.0] };
        if j + 1 == self.rule.n {
            last
        } else if j + 1 < own {
            p.o[j]
        } else {
            [0.0, 0.0]
        }
    }

    /// The same outline, to 0.001.
    fn same(&self, other: &Padded) -> bool {
        let close = |a: Pt, b: Pt| same(r3(a[0]), r3(b[0])) && same(r3(a[1]), r3(b[1]));
        self.rule.n == other.rule.n
            && self.closed() == other.closed()
            && (0..self.rule.n).all(|j| {
                close(self.v(j), other.v(j))
                    && close(self.i(j), other.i(j))
                    && close(self.o(j), other.o(j))
            })
    }
}

/// What a property holds at a keyframe.
#[derive(Clone, Copy)]
enum Value<'a> {
    /// A number, which a keyframe writes in an array.
    One(f64),
    /// Two numbers.
    Two([f64; 2]),
    /// Four numbers.
    Four([f64; 4]),
    /// A path, which a keyframe writes in an array.
    Path(Padded<'a>),
}

impl PartialEq for Value<'_> {
    fn eq(&self, other: &Self) -> bool {
        match (self, other) {
            (Value::One(a), Value::One(b)) => same(*a, *b),
            (Value::Two(a), Value::Two(b)) => a.iter().zip(b).all(|(a, b)| same(*a, *b)),
            (Value::Four(a), Value::Four(b)) => a.iter().zip(b).all(|(a, b)| same(*a, *b)),
            (Value::Path(a), Value::Path(b)) => a.same(b),
            _ => false,
        }
    }
}

/// The JSON text of the file.
#[derive(Default)]
struct Writer {
    out: Vec<u8>,
    /// The keyframes of the property that is written: the recorded frame, whether it holds,
    /// and its sample.
    keys: Vec<(usize, bool, usize)>,
    /// The keyframes of the property as written: the time, whether it holds, and its sample.
    written: Vec<(f64, bool, usize)>,
    /// Whether a property leaves out the linear keyframes that a player interpolates.
    prune: bool,
    pruning: Pruning,
}

/// The buffers of [`prune`], kept from one property to the next.
#[derive(Default)]
struct Pruning {
    /// The numbers of every keyframe, one after another.
    numbers: Vec<f64>,
    /// Where the numbers of each keyframe start, and the end of the last.
    starts: Vec<usize>,
    keep: Vec<bool>,
}

impl Writer {
    fn raw(&mut self, text: &str) {
        self.out.extend_from_slice(text.as_bytes());
    }

    fn num(&mut self, x: f64) {
        serde_json::to_writer(&mut self.out, &x).expect("a Vec takes any bytes");
    }

    fn string(&mut self, text: &str) {
        serde_json::to_writer(&mut self.out, text).expect("a Vec takes any bytes");
    }

    fn floats(&mut self, xs: &[f64]) {
        self.raw("[");
        for (k, &x) in xs.iter().enumerate() {
            if k > 0 {
                self.raw(",");
            }
            self.num(x);
        }
        self.raw("]");
    }

    fn pt(&mut self, p: Pt) {
        self.raw("[");
        self.num(r3(p[0]));
        self.raw(",");
        self.num(r3(p[1]));
        self.raw("]");
    }

    /// A path, in the keys' order: `c`, `i`, `o`, `v`.
    fn path(&mut self, p: &Padded) {
        self.raw(r#"{"c":"#);
        self.raw(if p.closed() { "true" } else { "false" });
        for (head, which) in [(r#","i":["#, 0), (r#","o":["#, 1), (r#","v":["#, 2)] {
            self.raw(head);
            for j in 0..p.rule.n {
                if j > 0 {
                    self.raw(",");
                }
                self.pt(match which {
                    0 => p.i(j),
                    1 => p.o(j),
                    _ => p.v(j),
                });
            }
            self.raw("]");
        }
        self.raw("}");
    }

    /// A value, in an array when `wrap` and it is a number or a path.
    fn value(&mut self, v: &Value, wrap: bool) {
        match v {
            Value::One(x) if wrap => self.floats(&[*x]),
            Value::One(x) => self.num(*x),
            Value::Two(xs) => self.floats(xs),
            Value::Four(xs) => self.floats(xs),
            Value::Path(p) if wrap => {
                self.raw("[");
                self.path(p);
                self.raw("]");
            }
            Value::Path(p) => self.path(p),
        }
    }

    fn fixed(&mut self, v: &Value) {
        self.raw(r#"{"a":0,"k":"#);
        self.value(v, false);
        self.raw("}");
    }

    /// A keyframe time: a whole frame as an integer, else rounded to 1/10000 of a frame.
    fn key_time(&mut self, t: f64) {
        if t.fract() == 0.0 {
            use std::io::Write;
            write!(self.out, "{}", t as i64).expect("a Vec takes any bytes");
        } else {
            self.num(r4(t));
        }
    }

    fn group_transform(&mut self) {
        self.raw(r#"{"a":{"a":0,"k":[0.0,0.0]},"o":{"a":0,"k":100.0},"p":{"a":0,"k":[0.0,0.0]},"r":{"a":0,"k":0.0},"s":{"a":0,"k":[100.0,100.0]},"ty":"tr"}"#);
    }
}

/// The start of the transform of a layer, up to its position.
const TRANSFORM_START: &str = r#"{"a":{"a":0,"k":[0.0,0.0]},"o":{"a":0,"k":100.0},"p":"#;
/// The part of the transform of a layer between its position and its scale.
const TRANSFORM_MIDDLE: &str = r#","r":{"a":0,"k":0.0},"s":"#;

/// How a layer writes one look: the path keyframe that it draws (`base`, the place of the
/// look in the layer's paths) and whether the layer transform is the identity.
#[derive(Clone, Copy)]
struct Encoding {
    base: usize,
    identity: bool,
}

/// Whether two looks have the same number of vertices and the same closed flags, path by path.
fn same_structure(a: &Look, b: &Look) -> bool {
    a.paths.len() == b.paths.len()
        && a.paths.iter().zip(&b.paths).all(|(p, q)| p.v.len() == q.v.len() && p.closed == q.closed)
}

impl Encoding {
    /// Whether the frames from `self` to `next` may interpolate. A player interpolates each
    /// property alone, so this holds only when the picture in between is also an interpolation
    /// of the two pictures: the paths keep their structure, and only the transform (one base)
    /// or only the path (identity transforms) changes. Else, for example from a scaled small
    /// path to a full path at scale 1 (#338), the player draws a picture that neither frame
    /// has. Every animated property of a layer obeys this one rule: each one holds where it
    /// does not.
    fn joins(&self, next: &Encoding, bases: &[(usize, Rc<Look>)]) -> bool {
        same_structure(&bases[self.base].1, &bases[next.base].1)
            && (self.base == next.base || (self.identity && next.identity))
    }
}

/// One change of the look of a layer, as the layer writes it.
struct Row {
    /// The recorded frame.
    frame: usize,
    /// The recorded frame before it where the leaf was seen (none for the first).
    before: Option<usize>,
    /// Whether it joins the change before it (`Encoding::joins`).
    joined: bool,
    /// Scale and offset of the base path.
    moved: [f64; 4],
    fill: [f64; 4],
    stroke: [f64; 5],
}

/// Where the samples of one layer are in time.
struct Timing<'a> {
    /// The output time of each recorded frame, in frames.
    times: &'a [f64],
    /// The changes of the layer, by recorded frame.
    rows: &'a [Row],
}

impl Timing<'_> {
    fn row(&self, frame: usize) -> Option<&Row> {
        self.rows.binary_search_by_key(&frame, |r| r.frame).ok().map(|k| &self.rows[k])
    }

    /// The recorded frame before the change at `frame` where the leaf was seen.
    fn before(&self, frame: usize) -> Option<usize> {
        self.row(frame)?.before
    }

    fn joins(&self, frame: usize) -> bool {
        self.row(frame).is_some_and(|r| r.joined)
    }
}

impl Writer {
    /// An animated property from `(frame, value)` samples (recorded frames), written as
    /// JSON: equal neighbours are already merged, and a sample interpolates linearly to the
    /// next one when `joins(next frame)`, else it holds until the frame before the next sample
    /// where the leaf was seen. Each keyframe is at the output time of its frame. A hold
    /// rounds up to the next whole frame when the next keyframe comes after that frame. A
    /// linear keyframe between two linear segments of its neighbouring frames, when the
    /// keyframe after it is in the same output frame (the interval `(n - 1, n]`), is left out
    /// (a compressed part of a move has many samples in each output frame): its two segments
    /// are joined, so the one segment in their place still changes only the path or only the
    /// transform (#340). So a run of linear samples has one keyframe for each output frame,
    /// the last one in it. A keyframe on a whole frame stays (the last sample of each part).
    /// Then [`prune`] leaves out the linear keyframes that lie within `error` of the line
    /// between their neighbours (`error` is in the unit of the property).
    fn property(&mut self, samples: &[(usize, Value)], timing: &Timing, error: f64) {
        if let [(_, only)] = samples {
            return self.fixed(only);
        }
        self.keys.clear();
        for (k, (t, _)) in samples.iter().enumerate() {
            match samples.get(k + 1) {
                None => self.keys.push((*t, true, k)),
                Some((next, _)) => {
                    let last = timing.before(*next).unwrap_or(*t);
                    if last != *t {
                        self.keys.push((*t, true, k));
                        if timing.joins(*next) {
                            self.keys.push((last, false, k));
                        }
                    } else {
                        self.keys.push((*t, !timing.joins(*next), k));
                    }
                }
            }
        }
        let time = |f: usize| timing.times[f];
        self.written.clear();
        for i in 0..self.keys.len() {
            let (f, hold, sample) = self.keys[i];
            let t = time(f);
            let thin = !hold
                && t.fract() != 0.0
                && i > 0
                && !self.keys[i - 1].1
                && timing.before(f) == Some(self.keys[i - 1].0)
                && self
                    .keys
                    .get(i + 1)
                    .is_some_and(|k| timing.before(k.0) == Some(f) && time(k.0).ceil() == t.ceil());
            if thin {
                continue;
            }
            let t = if hold {
                let up = t.ceil();
                if self.keys.get(i + 1).is_none_or(|k| time(k.0) > up) { up } else { t }
            } else {
                t
            };
            self.written.push((if t.fract() == 0.0 { t } else { r4(t) }, hold, sample));
        }
        if self.prune {
            prune(&mut self.written, samples, error, &mut self.pruning);
        }
        self.raw(r#"{"a":1,"k":["#);
        for i in 0..self.written.len() {
            let (t, hold, sample) = self.written[i];
            if i > 0 {
                self.raw(",");
            }
            self.raw(if hold {
                r#"{"h":1,"s":"#
            } else {
                r#"{"i":{"x":1.0,"y":1.0},"o":{"x":0.0,"y":0.0},"s":"#
            });
            self.value(&samples[sample].1, true);
            self.raw(r#","t":"#);
            self.key_time(t);
            self.raw("}");
        }
        self.raw("]}");
    }
}

/// The error that [`prune`] allows, in the unit of each property. A path point, a position and a
/// stroke width are in pixels.
const POINT_ERROR: f64 = 0.01;
/// A scale is in percent: 0.001 % of a 1280 px frame is 0.013 px.
const SCALE_ERROR: f64 = 0.001;
/// A colour channel is 0 to 1: a quarter of one level of an 8-bit channel.
const COLOR_ERROR: f64 = 0.001;
/// An opacity is in percent: 0.1 % is a quarter of one level of an 8-bit channel.
const OPACITY_ERROR: f64 = 0.1;

impl Value<'_> {
    /// Every number that the value writes, in the order it writes them.
    fn numbers(&self, out: &mut Vec<f64>) {
        match self {
            Value::One(x) => out.push(*x),
            Value::Two(xs) => out.extend_from_slice(xs),
            Value::Four(xs) => out.extend_from_slice(xs),
            Value::Path(p) => {
                for j in 0..p.rule.n {
                    for pt in [p.i(j), p.o(j), p.v(j)] {
                        out.extend([r3(pt[0]), r3(pt[1])]);
                    }
                }
            }
        }
    }
}

/// Marks in `keep` the keyframes of `lo..=hi` that stay, with `lo` and `hi` kept: the one
/// that is farthest from the line between the two (more than `error`), then each side.
fn simplify(times: &[f64], numbers: &Pruning, lo: usize, hi: usize, error: f64, keep: &mut [bool]) {
    let at = |k: usize| &numbers.numbers[numbers.starts[k]..numbers.starts[k + 1]];
    let mut worst = (error, None);
    let span = times[hi] - times[lo];
    for i in lo + 1..hi {
        let w = (times[i] - times[lo]) / span;
        let (a, b, v) = (at(lo), at(hi), at(i));
        let miss =
            (0..v.len()).map(|c| (v[c] - (a[c] + w * (b[c] - a[c]))).abs()).fold(0.0, f64::max);
        if miss > worst.0 {
            worst = (miss, Some(i));
        }
    }
    if let Some(i) = worst.1 {
        keep[i] = true;
        simplify(times, numbers, lo, i, error, keep);
        simplify(times, numbers, i, hi, error, keep);
    }
}

/// Leaves out the linear keyframes of one property that a player interpolates to within
/// `error` of the full file: a player draws the line between the two keyframes around them.
/// Every keyframe where a linear stretch starts or ends stays: the first and the last
/// keyframe, a hold keyframe, and the keyframe after it, where the encoding changes. Only the
/// keyframes inside a stretch of linear keyframes go. Their values are the numbers that they
/// write, so a path, a colour and a scale all follow one rule: no number is farther than
/// `error` from its place on the line between the kept keyframes. The error never builds up
/// from one drop to the next: each drop is measured against the keyframes that stay.
fn prune(
    written: &mut Vec<(f64, bool, usize)>,
    samples: &[(usize, Value)],
    error: f64,
    buffers: &mut Pruning,
) {
    buffers.numbers.clear();
    buffers.starts.clear();
    for &(_, _, sample) in written.iter() {
        buffers.starts.push(buffers.numbers.len());
        samples[sample].1.numbers(&mut buffers.numbers);
    }
    buffers.starts.push(buffers.numbers.len());
    let count = written.len();
    let width = |k: usize| buffers.starts[k + 1] - buffers.starts[k];
    let mut keep = std::mem::take(&mut buffers.keep);
    keep.clear();
    keep.resize(count, true);
    let times: Vec<f64> = written.iter().map(|w| w.0).collect();
    let mut start = 0;
    while start < count {
        let mut stop = start;
        while stop + 1 < count && !written[stop].1 {
            stop += 1;
        }
        let same = (start..=stop).all(|k| width(k) == width(start));
        if stop > start + 1 && same && times[stop] > times[start] {
            keep[start + 1..stop].fill(false);
            simplify(&times, buffers, start, stop, error, &mut keep);
        }
        start = stop + 1;
    }
    let mut k = 0;
    written.retain(|_| {
        k += 1;
        keep[k - 1]
    });
    buffers.keep = keep;
}

/// Appends a sample, unless it holds the value of the sample before it.
fn sample<'a>(samples: &mut Vec<(usize, Value<'a>)>, frame: usize, value: Value<'a>) {
    if samples.last().is_none_or(|last| last.1 != value) {
        samples.push((frame, value));
    }
}

/// Per-axis scale and offset that map path `a` onto `b`, if `b` is `a` moved and
/// scaled (positive scales).
/// A base path narrower than this (pixels) on an axis is not scaled on that axis.
const MIN_BASE: f64 = 4.0;
/// The smallest scale of a base path a later look may be written as.
const MIN_SCALE: f64 = 0.05;
/// The largest scale of a base path a later look may be written as.
const MAX_SCALE: f64 = 20.0;

fn fit(a: &[Bez], b: &[Bez]) -> Option<[f64; 4]> {
    if a.len() != b.len()
        || a.iter().zip(b).any(|(p, q)| p.v.len() != q.v.len() || p.closed != q.closed)
    {
        return None;
    }
    let bounds = |paths: &[Bez], axis: usize| {
        let values = paths.iter().flat_map(|p| p.v.iter().map(move |v| v[axis]));
        values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| (lo.min(x), hi.max(x)))
    };
    let mut m = [1.0, 1.0, 0.0, 0.0];
    for axis in 0..2 {
        let (a0, a1) = bounds(a, axis);
        let (b0, b1) = bounds(b, axis);
        // A base only a few pixels across (a shape growing from a point) is rounded in
        // the file; scaling it up would scale the rounding too and misplace the shape.
        let scale = if a1 - a0 > MIN_BASE { (b1 - b0) / (a1 - a0) } else { 1.0 };
        if !(MIN_SCALE..=MAX_SCALE).contains(&scale) {
            return None;
        }
        m[axis] = scale;
        m[2 + axis] = b0 - scale * a0;
    }
    let close = |x: f64, y: f64| (x - y).abs() < 0.01;
    for (p, q) in a.iter().zip(b) {
        for k in 0..p.v.len() {
            for axis in 0..2 {
                let (s, t) = (m[axis], m[2 + axis]);
                if !close(s * p.v[k][axis] + t, q.v[k][axis])
                    || !close(s * p.i[k][axis], q.i[k][axis])
                    || !close(s * p.o[k][axis], q.o[k][axis])
                {
                    return None;
                }
            }
        }
    }
    Some(m)
}

/// Writes the layer of `span` at `at` (shown from output frame `at.start` to `at.stop`); `times`
/// gives the output time of each recorded frame.
fn layer(w: &mut Writer, at: Place, span: &Span, times: &[f64]) {
    let Place { index, start, stop, .. } = at;
    // Split each look into a base path and a transform of it.
    const IDENTITY: [f64; 4] = [1.0, 1.0, 0.0, 0.0];
    let mut paths: Vec<(usize, Rc<Look>)> = Vec::new();
    let mut rows: Vec<Row> = Vec::new();
    let mut last: Option<Encoding> = None;
    for Change { frame, before, look } in &span.changes {
        let stroked = look.stroke[3] > 0.0;
        let moved = paths
            .last()
            .and_then(|(_, base)| fit(&base.paths, &look.paths))
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let moved = moved.unwrap_or_else(|| {
            paths.push((*frame, look.clone()));
            IDENTITY
        });
        let encoding = Encoding { base: paths.len() - 1, identity: moved == IDENTITY };
        let joined = last.is_some_and(|prev| prev.joins(&encoding, &paths));
        last = Some(encoding);
        let mut stroke = look.stroke;
        stroke[4] /= moved[0];
        rows.push(Row { frame: *frame, before: *before, joined, moved, fill: look.fill, stroke });
    }
    let timing = Timing { times, rows: &rows };
    let mut samples: Vec<(usize, Value)> = Vec::new();
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":{start},"ks":"#));
    w.raw(TRANSFORM_START);
    for row in &rows {
        sample(&mut samples, row.frame, Value::Two([r2(row.moved[2]), r2(row.moved[3])]));
    }
    w.property(&samples, &timing, POINT_ERROR);
    w.raw(TRANSFORM_MIDDLE);
    samples.clear();
    for row in &rows {
        let scale = [r4(row.moved[0] * 100.0), r4(row.moved[1] * 100.0)];
        sample(&mut samples, row.frame, Value::Two(scale));
    }
    w.property(&samples, &timing, SCALE_ERROR);
    w.raw(&format!(r#"}},"nm":"leaf {index}","op":{stop}{},"shapes":[{{"it":["#, at.parent()));

    let count = paths.iter().map(|p| p.1.paths.len()).max().unwrap_or(0);
    for k in 0..count {
        let rule = Uniform::of(paths.iter().map(|p| path_of(&p.1, k)));
        samples.clear();
        for (frame, look) in &paths {
            sample(&mut samples, *frame, Value::Path(rule.view(path_of(look, k))));
        }
        w.raw(r#"{"ks":"#);
        w.property(&samples, &timing, POINT_ERROR);
        w.raw(r#","ty":"sh"},"#);
    }
    let any_stroke = rows.iter().any(|r| r.stroke[3] > 0.0);
    let any_fill = rows.iter().any(|r| r.fill[3] > 0.0);
    // Lottie draws earlier items on top: stroke above fill, as the engine draws. The miter
    // limit is Cairo's default (Manim sets none).
    let mut track = |w: &mut Writer, get: &dyn Fn(&Row) -> Value<'static>, error: f64| {
        samples.clear();
        for row in &rows {
            sample(&mut samples, row.frame, get(row));
        }
        w.property(&samples, &timing, error);
    };
    if any_stroke {
        let ends = span.changes[0].look.ends;
        w.raw(r#"{"c":"#);
        track(
            w,
            &|r| Value::Four([r4(r.stroke[0]), r4(r.stroke[1]), r4(r.stroke[2]), 1.0]),
            COLOR_ERROR,
        );
        w.raw(&format!(r#","lc":{},"lj":{},"ml":10,"o":"#, ends[0], ends[1]));
        track(w, &|r| Value::One(r2(r.stroke[3] * 100.0)), OPACITY_ERROR);
        w.raw(r#","ty":"st","w":"#);
        track(w, &|r| Value::One(r2(r.stroke[4])), POINT_ERROR);
        w.raw("},");
    }
    if any_fill {
        w.raw(r#"{"c":"#);
        track(w, &|r| Value::Four([r4(r.fill[0]), r4(r.fill[1]), r4(r.fill[2]), 1.0]), COLOR_ERROR);
        w.raw(r#","o":"#);
        track(w, &|r| Value::One(r2(r.fill[3] * 100.0)), OPACITY_ERROR);
        w.raw(r#","r":1,"ty":"fl"},"#);
    }
    w.group_transform();
    w.raw(r#"],"nm":"leaf","ty":"gr"}],"sr":1,"st":0,"ty":4}"#);
}

/// The layer transform that places a picture of `size` pixels on the corners of `look`:
/// position (its top left corner), rotation (degrees, continuing from `after`), scale
/// (percent, negative for a flip) and opacity (percent). A shear is not drawn. `None` when the
/// look has no corners.
fn picture_place(
    look: &Look,
    size: [f64; 2],
    after: f64,
) -> Option<([f64; 2], f64, [f64; 2], f64)> {
    let v = &look.paths.first()?.v;
    let (top_right, top_left, bottom_left) = (*v.first()?, *v.get(1)?, *v.get(2)?);
    let across = [(top_right[0] - top_left[0]) / size[0], (top_right[1] - top_left[1]) / size[0]];
    let down = [(bottom_left[0] - top_left[0]) / size[1], (bottom_left[1] - top_left[1]) / size[1]];
    let turn = across[1].atan2(across[0]);
    let mut degrees = turn.to_degrees();
    // The turn that is nearest to the one before it: a full turn is not a spin the other way.
    degrees += ((after - degrees) / 360.0).round() * 360.0;
    let scale = [across[0].hypot(across[1]), -down[0] * turn.sin() + down[1] * turn.cos()];
    Some((top_left, degrees, scale, look.fill[3]))
}

/// Writes the image layer of `span` (a picture of asset `image_{asset}`) at `at`: the layer
/// transform follows the corners of the picture's path.
fn image_layer(w: &mut Writer, at: Place, asset: usize, span: &Span, times: &[f64]) {
    let Place { index, start, stop, .. } = at;
    let file = span.changes[0].look.image.as_ref().expect("an image span");
    let size = [f64::from(file.width), f64::from(file.height)];
    let mut rows: Vec<Row> = Vec::new();
    let mut places: Vec<([f64; 2], f64, [f64; 2], f64)> = Vec::new();
    for Change { frame, before, look } in &span.changes {
        let after = places.last().map_or(0.0, |p| p.1);
        let place = picture_place(look, size, after)
            .or_else(|| places.last().copied())
            .unwrap_or(([0.0, 0.0], 0.0, [0.0, 0.0], 0.0));
        let place = (place.0, place.1, place.2, if look.paths.is_empty() { 0.0 } else { place.3 });
        rows.push(Row {
            frame: *frame,
            before: *before,
            joined: !places.is_empty(),
            moved: [1.0, 1.0, 0.0, 0.0],
            fill: look.fill,
            stroke: look.stroke,
        });
        places.push(place);
    }
    let timing = Timing { times, rows: &rows };
    let mut samples: Vec<(usize, Value)> = Vec::new();
    w.raw(&format!(r#"{{"ao":0,"bm":0,"ddd":0,"ind":{index},"ip":{start},"ks":{{"a":{{"a":0,"k":[0.0,0.0]}},"o":"#));
    let mut track = |w: &mut Writer,
                     get: &dyn Fn(&([f64; 2], f64, [f64; 2], f64)) -> Value<'static>,
                     error: f64| {
        samples.clear();
        for (row, place) in rows.iter().zip(&places) {
            sample(&mut samples, row.frame, get(place));
        }
        w.property(&samples, &timing, error);
    };
    track(w, &|p| Value::One(r2(p.3 * 100.0)), OPACITY_ERROR);
    w.raw(r#","p":"#);
    track(w, &|p| Value::Two([r2(p.0[0]), r2(p.0[1])]), POINT_ERROR);
    w.raw(r#","r":"#);
    track(w, &|p| Value::One(r4(p.1)), SCALE_ERROR);
    w.raw(r#","s":"#);
    track(w, &|p| Value::Two([r4(p.2[0] * 100.0), r4(p.2[1] * 100.0)]), SCALE_ERROR);
    w.raw(&format!(
        r#"}},"nm":"image {index}","op":{stop}{},"refId":"image_{asset}","sr":1,"st":0,"ty":2}}"#,
        at.parent()
    ));
}

/// Path `k` of `look`, or a point when it has fewer.
fn path_of(look: &Look, k: usize) -> &Bez {
    look.paths.get(k).unwrap_or(&NOTHING)
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_core::Color;
    use aula_core::shapes::rectangle;
    use serde_json::{Value as Json, json};

    /// The file of `r`, parsed.
    fn document(r: &Recording) -> Json {
        serde_json::from_str(&r.lottie("t", [0.0, 0.0, 0.0])).unwrap()
    }

    #[test]
    fn a_moving_rectangle_is_one_path_and_position_keyframes() {
        let mut r = Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&rect));
        }
        rect.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&rect));
        let doc = document(&r);
        let leaf = &doc["layers"][0];
        assert_eq!(leaf["op"], 4);
        let shapes = &leaf["shapes"][0]["it"];
        assert_eq!(shapes[0]["ks"]["a"], 0, "the path stays fixed");
        let keys = leaf["ks"]["p"]["k"].as_array().unwrap();
        // Hold at 0, start moving at 2, arrive at 3 (about 60 px per unit).
        assert_eq!(keys.len(), 3);
        assert_eq!(keys[2]["t"], 3);
        assert_eq!(keys[2]["s"], json!([60.05, 0.0]));
    }

    #[test]
    fn bring_to_back_changes_the_layer_on_top() {
        use aula_core::anim::Stage;
        let red = rectangle(1.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        let blue = rectangle(1.0, 1.0).set_fill(Color::hex("#0000FF"), 1.0);
        let mut stage = Stage { mobjects: vec![red.clone(), blue.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        stage.bring_to_back(std::slice::from_ref(&blue));
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        let doc = document(&r);
        // The fill colour of the first layer (the top one) drawn at frame `f`.
        let top = |f: u64| {
            let layer = doc["layers"]
                .as_array()
                .unwrap()
                .iter()
                .find(|l| l["ip"].as_u64().unwrap() <= f && f < l["op"].as_u64().unwrap())
                .unwrap();
            let items = layer["shapes"][0]["it"].as_array().unwrap();
            items.iter().find(|i| i["ty"] == "fl").unwrap()["c"]["k"].clone()
        };
        assert_eq!(top(1), json!([0.0, 0.0, 1.0, 1.0]), "blue is on top before");
        assert_eq!(top(2), json!([1.0, 0.0, 0.0, 1.0]), "red is on top after");
    }

    #[test]
    fn longest_increasing_keeps_the_most_in_order() {
        assert_eq!(longest_increasing(&[1, 0, 2, 3]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[3, 0, 1, 2]), vec![false, true, true, true]);
        assert_eq!(longest_increasing(&[]), Vec::<bool>::new());
    }

    /// lottie-web keeps the vertex count and closed flag of a path's first keyframe, so
    /// every keyframe of a path must share them (a text `transform` changes the glyph
    /// contours: "other" into "not compressed" drew broken letters).
    #[test]
    fn text_transform_path_keyframes_share_vertex_count_and_closed_flag() {
        use aula_core::anim::{Stage, transform};
        use aula_core::text::text;
        let white = Color::hex("#FFFFFF");
        let from = text("other", 18.0, white, false);
        let to = text("not compressed", 18.0, white, false).shift([0.5, -0.3]);
        let mut stage = Stage { mobjects: vec![from.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.frame(&stage.mobjects);
        let mut anim = transform(&from, &to);
        anim.0.begin(&mut stage);
        for k in 1..=8 {
            anim.0.interpolate(k as f64 / 8.0, &mut stage);
            r.frame(&stage.mobjects);
        }
        anim.0.finish(&mut stage);
        r.frame(&stage.mobjects);
        r.frame(&stage.mobjects);
        let doc = document(&r);
        let mut animated_paths = 0;
        for layer in doc["layers"].as_array().unwrap() {
            for item in layer["shapes"][0]["it"].as_array().unwrap() {
                if item["ty"] == "fl" {
                    assert_eq!(item["r"], 1, "nonzero, as the engine fills");
                }
                if item["ty"] != "sh" || item["ks"]["a"] != 1 {
                    continue;
                }
                animated_paths += 1;
                let keys = item["ks"]["k"].as_array().unwrap();
                let first = &keys[0]["s"][0];
                for key in keys {
                    let s = &key["s"][0];
                    for field in ["v", "i", "o"] {
                        assert_eq!(
                            s[field].as_array().unwrap().len(),
                            first["v"].as_array().unwrap().len(),
                            "vertex count of {field} at frame {}",
                            key["t"]
                        );
                    }
                    assert_eq!(s["c"], first["c"], "closed flag at frame {}", key["t"]);
                }
            }
        }
        assert!(animated_paths > 0, "the transform keyframes glyph paths");
    }

    /// #338: `GrowFromCenter` is a pure scale, which the layer writes as a transform of a small
    /// path. A later morph into another shape goes back to path keyframes at scale 1. A player
    /// interpolates the path and the transform alone, so a segment where both change draws a
    /// picture that neither frame has (a large, shifted cup between two frames). No segment of
    /// a layer may interpolate the path and the transform together.
    #[test]
    fn a_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        use aula_core::shapes::polyline;
        let gold = Color::hex("#EBB24C");
        let cup = |w: f64| {
            polyline(&[[-w / 2.0, 1.1], [-w / 2.0, 0.0], [w / 2.0, 0.0], [w / 2.0, 1.1]])
                .set_stroke(gold, 4.0, 1.0)
        };
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage { mobjects: vec![], foreground: vec![] };
        let mut r = Recording::default();
        let play = |mut anim: aula_core::anim::Anim, stage: &mut Stage, r: &mut Recording| {
            anim.0.begin(stage);
            for k in 1..=8 {
                anim.0.interpolate(k as f64 / 8.0, stage);
                r.frame(&stage.mobjects);
            }
            anim.0.finish(stage);
            for _ in 0..4 {
                r.frame(&stage.mobjects);
            }
        };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        let doc = document(&r);
        // Whether `prop` changes between frame `t` and `t + 1` by interpolation.
        let moves = |prop: &Json, t: u64| {
            if prop["a"] != 1 {
                return false;
            }
            let keys = prop["k"].as_array().unwrap();
            keys.windows(2).any(|w| {
                w[0]["t"].as_u64().unwrap() <= t
                    && t < w[1]["t"].as_u64().unwrap()
                    && w[0]["h"] != 1
                    && w[0]["s"] != w[1]["s"]
            })
        };
        let layers = doc["layers"].as_array().unwrap();
        // The layer of `big`, which grows and then morphs (`small` replaces it at the end).
        let cup_layer = layers.iter().find(|l| l["ks"]["s"]["a"] == 1).unwrap();
        let path = &cup_layer["shapes"][0]["it"][0]["ks"];
        let (p, s) = (&cup_layer["ks"]["p"], &cup_layer["ks"]["s"]);
        assert_eq!(path["a"], 1, "the morph keyframes the path");
        assert_eq!(s["a"], 1, "the growth keyframes the scale");
        for t in 0..r.frames() as u64 {
            assert!(
                !(moves(path, t) && (moves(p, t) || moves(s, t))),
                "frame {t}: the path and the transform interpolate together"
            );
        }
    }

    /// The intervals of output time where `prop` interpolates between two different values.
    fn segments(prop: &Json) -> Vec<(f64, f64)> {
        if prop["a"] != 1 {
            return vec![];
        }
        let keys = prop["k"].as_array().unwrap();
        keys.windows(2)
            .filter(|w| w[0]["h"] != 1 && w[0]["s"] != w[1]["s"])
            .map(|w| (w[0]["t"].as_f64().unwrap(), w[1]["t"].as_f64().unwrap()))
            .collect()
    }

    /// A part of a move: 17 frames on the tape, compressed to the output frames 2 to 6 after
    /// the whole frames 0 and 1. A rectangle moves on each tape frame.
    #[test]
    fn a_compressed_part_keeps_its_keyframes_between_whole_frames() {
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
        assert_eq!(r.frames(), 8);
        let doc = document(&r);
        let layer = &doc["layers"][0];
        assert_eq!((layer["ip"].as_u64(), layer["op"].as_u64()), (Some(0), Some(8)));
        let keys = layer["ks"]["p"]["k"].as_array().unwrap();
        let t: Vec<f64> = keys.iter().map(|k| k["t"].as_f64().unwrap()).collect();
        // A hold at 0, the start of the motion at frame 1, the samples of the tape between
        // whole frames, and the last sample of the part on frame 6.
        assert_eq!(&t[..2], [0.0, 1.0]);
        assert!(t.iter().any(|t| t.fract() != 0.0), "{t:?}");
        assert!(t.windows(2).all(|w| w[0] < w[1]), "{t:?}");
        assert_eq!(keys.last().unwrap()["t"], 6);
        // Two units to the right (60 pixels a unit), on the last frame of the part.
        let x = keys.last().unwrap()["s"][0].as_f64().unwrap();
        assert!((x - 120.1).abs() < 0.02, "{x}");
        // One keyframe for each output frame, not four.
        for frame in 1..6 {
            let inside = t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
            assert!(inside.count() <= 1, "frame {frame}: {t:?}");
        }
    }

    /// The keyframes `(time, value, hold)` of a property of numbers, after [`prune`].
    fn pruned(keys: &[(f64, f64, bool)], error: f64) -> Vec<(f64, f64, bool)> {
        let samples: Vec<(usize, Value)> =
            keys.iter().enumerate().map(|(k, key)| (k, Value::One(key.1))).collect();
        let mut written: Vec<(f64, bool, usize)> =
            keys.iter().enumerate().map(|(k, key)| (key.0, key.2, k)).collect();
        prune(&mut written, &samples, error, &mut Pruning::default());
        written.iter().map(|&(t, hold, k)| (t, keys[k].1, hold)).collect()
    }

    fn times_of(keys: &[(f64, f64, bool)]) -> Vec<f64> {
        keys.iter().map(|k| k.0).collect()
    }

    #[test]
    fn prune_leaves_out_the_keyframes_on_the_line() {
        let keys: Vec<_> = (0..10).map(|k| (f64::from(k), f64::from(k) * 3.0, k == 9)).collect();
        let out = pruned(&keys, 0.01);
        assert_eq!(times_of(&out), [0.0, 9.0]);
        assert!(out[1].2);
    }

    #[test]
    fn prune_follows_the_time_of_the_keyframes_not_their_count() {
        // Even steps in value at uneven times are not a line.
        let times = [0.0, 1.0, 2.0, 6.0, 7.0];
        let keys: Vec<_> = times.iter().enumerate().map(|(k, &t)| (t, k as f64, k == 4)).collect();
        // The keyframe at 1 is on the line of its neighbours at 0 and 2, but not of the end.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 6.0, 7.0]);
    }

    #[test]
    fn prune_keeps_a_curve_and_its_corner() {
        let xs = [0.0, 1.0, 4.0, 9.0, 16.0, 17.0, 18.0, 19.0, 20.0];
        let keys: Vec<_> = xs.iter().enumerate().map(|(k, &x)| (k as f64, x, k == 8)).collect();
        // The squares are a curve (no keyframe is on the line of its neighbours) and the
        // corner at 16 stays. The straight stretch after it goes.
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 1.0, 2.0, 3.0, 4.0, 8.0]);
    }

    #[test]
    fn prune_keeps_every_hold_and_the_keyframe_after_it() {
        let keys = [
            (0.0, 0.0, false),
            (1.0, 1.0, false),
            (2.0, 2.0, true),
            (3.0, 2.0, false),
            (4.0, 2.0, false),
            (5.0, 2.0, true),
            (6.0, 7.0, true),
        ];
        assert_eq!(times_of(&pruned(&keys, 0.01)), [0.0, 2.0, 3.0, 5.0, 6.0]);
    }

    #[test]
    fn prune_does_not_add_the_error_of_each_drop() {
        // A slow ramp: each keyframe is 0.004 from the line of its neighbours, but the
        // keyframes of a long stretch drift 0.04 from the line of the ends.
        let before: Vec<_> =
            (0..21).map(|k| (f64::from(k), f64::from(k * k) * 0.0002, k == 20)).collect();
        let out = pruned(&before, 0.01);
        assert!(out.len() > 2);
        let at = |keys: &[(f64, f64, bool)], t: f64| {
            let k = keys.iter().rposition(|k| k.0 <= t).unwrap();
            let next = (k + 1).min(keys.len() - 1);
            let ((t0, x0, _), (t1, x1, _)) = (keys[k], keys[next]);
            if t1 > t0 { x0 + (x1 - x0) * (t - t0) / (t1 - t0) } else { x0 }
        };
        for k in &before {
            assert!((at(&out, k.0) - at(&before, k.0)).abs() <= 0.01 + 1e-9, "t={}", k.0);
        }
    }

    #[test]
    fn a_pruned_move_has_a_few_keyframes_and_the_full_one_has_each() {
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
            document(&r)
        };
        let (full, pruned) = (make(false), make(true));
        let count = |doc: &Json| doc["layers"][0]["ks"]["p"]["k"].as_array().unwrap().len();
        assert!(count(&full) >= 5, "{}", count(&full));
        assert!(count(&pruned) <= 3, "{}", count(&pruned));
        let end = |doc: &Json| {
            doc["layers"][0]["ks"]["p"]["k"].as_array().unwrap().last().unwrap().clone()
        };
        assert_eq!(end(&full), end(&pruned));
    }

    /// #565: many layers move on a part whose tape frames are half an output frame apart (the
    /// compression of the first of two equal parts of a move). Each property has one keyframe for
    /// each output frame, so the file grows with the frame count, not with the tape.
    #[test]
    fn a_move_with_many_layers_has_one_keyframe_for_each_output_frame() {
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
        let keyframes = |step: f64| {
            let mut r = Recording::new(false);
            r.record(&rects, Some(0), &none);
            let tape = (f64::from(frames) / step) as i64;
            for _ in 0..tape {
                for rect in &rects {
                    rect.shift([0.01, 0.0]);
                }
                r.record(&rects, None, &none);
            }
            let times: Vec<f64> = (0..tape).map(|k| 0.0 + (k + 1) as f64 * step).collect();
            r.retime(&times);
            r.record(&rects, Some(frames as usize + 1), &none);
            let doc = document(&r);
            let mut counts = Vec::new();
            for layer in doc["layers"].as_array().unwrap() {
                if layer["ks"]["p"]["a"] != 1 {
                    continue;
                }
                let keys = layer["ks"]["p"]["k"].as_array().unwrap();
                let t: Vec<f64> = keys.iter().map(|k| k["t"].as_f64().unwrap()).collect();
                for frame in 0..frames {
                    let inside =
                        t.iter().filter(|&&t| t > f64::from(frame) && t <= f64::from(frame + 1));
                    assert!(inside.count() <= 1, "step {step}, frame {frame}: {t:?}");
                }
                counts.push(keys.len());
            }
            counts
        };
        let whole = keyframes(1.0);
        let half = keyframes(0.5);
        let quarter = keyframes(0.25);
        assert_eq!(whole.len(), layers as usize);
        assert_eq!(half, whole);
        assert_eq!(quarter, whole);
    }

    /// #340 on a compressed tape: the growth and the morph of
    /// `a_layer_never_interpolates_its_path_and_its_transform_together`, each frame at half an
    /// output frame. The thinning leaves out keyframes, but no segment interpolates the path and
    /// the transform together.
    #[test]
    fn a_compressed_layer_never_interpolates_its_path_and_its_transform_together() {
        use aula_core::anim::{Stage, grow_from_center, replacement_transform};
        use aula_core::shapes::polyline;
        let none = HashSet::new();
        let gold = Color::hex("#EBB24C");
        let cup = |w: f64| {
            polyline(&[[-w / 2.0, 1.1], [-w / 2.0, 0.0], [w / 2.0, 0.0], [w / 2.0, 1.1]])
                .set_stroke(gold, 4.0, 1.0)
        };
        let big = cup(1.3).move_to([-1.0, 0.0]);
        let small = cup(2.0).scale(0.25).move_to([2.0, 1.0]);
        let mut stage = Stage { mobjects: vec![], foreground: vec![] };
        let mut r = Recording::default();
        let mut frames = 0;
        let mut play = |mut anim: aula_core::anim::Anim, stage: &mut Stage, r: &mut Recording| {
            anim.0.begin(stage);
            for k in 1..=8 {
                anim.0.interpolate(f64::from(k) / 8.0, stage);
                r.record(&stage.mobjects, None, &none);
                frames += 1;
            }
            anim.0.finish(stage);
        };
        play(grow_from_center(&big, None), &mut stage, &mut r);
        play(replacement_transform(&big, &small), &mut stage, &mut r);
        let times: Vec<f64> = (0..frames).map(|k| f64::from(k + 1) * 0.5).collect();
        r.retime(&times);
        for at in 9..12 {
            r.record(&stage.mobjects, Some(at), &none);
        }
        let doc = document(&r);
        let layers = doc["layers"].as_array().unwrap();
        let cup_layer = layers.iter().find(|l| l["ks"]["s"]["a"] == 1).unwrap();
        let path = segments(&cup_layer["shapes"][0]["it"][0]["ks"]);
        let transform: Vec<(f64, f64)> =
            [segments(&cup_layer["ks"]["p"]), segments(&cup_layer["ks"]["s"])].concat();
        assert!(!path.is_empty() && !transform.is_empty());
        for &(a, b) in &path {
            for &(c, d) in &transform {
                assert!(b.min(d) - a.max(c) <= 1e-9, "path {a}..{b} and transform {c}..{d}");
            }
        }
    }

    /// The bytes of the file: the order of the keys, the number formats and the keyframes of a
    /// moving, stroked and filled rectangle that morphs into a circle on a compressed tape.
    #[test]
    fn the_file_has_these_exact_bytes() {
        use aula_core::anim::{Stage, replacement_transform};
        use aula_core::shapes::circle;
        let none = HashSet::new();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 0.5).set_stroke(
            Color::hex("#EBB24C"),
            4.0,
            1.0,
        );
        let round = circle(0.5).set_fill(Color::hex("#00FF00"), 1.0).shift([1.0, 0.5]);
        let mut stage = Stage { mobjects: vec![rect.clone()], foreground: vec![] };
        let mut r = Recording::default();
        r.record(&stage.mobjects, Some(0), &none);
        let mut anim = replacement_transform(&rect, &round);
        anim.0.begin(&mut stage);
        for k in 1..=4 {
            anim.0.interpolate(f64::from(k) / 4.0, &mut stage);
            r.record(&stage.mobjects, None, &none);
        }
        anim.0.finish(&mut stage);
        let times: Vec<f64> = (1..=4).map(|k| 1.0 + f64::from(k) * 0.75).collect();
        r.retime(&times);
        r.record(&stage.mobjects, Some(4), &none);
        let file = r.lottie("golden", [0.1, 0.2, 0.3]);
        assert_eq!(file, include_str!("../fixtures/morph.json"));
    }

    fn empty_bez() -> Bez {
        Bez { v: vec![], i: vec![], o: vec![], closed: false }
    }

    /// The paths of a property as they are written, in whole.
    fn uniform_paths(paths: Vec<Bez>) -> Vec<Bez> {
        let rule = Uniform::of(paths.iter());
        paths
            .iter()
            .map(|p| {
                let p = rule.view(p);
                Bez {
                    v: (0..rule.n).map(|j| p.v(j)).collect(),
                    i: (0..rule.n).map(|j| p.i(j)).collect(),
                    o: (0..rule.n).map(|j| p.o(j)).collect(),
                    closed: p.closed(),
                }
            })
            .collect()
    }

    #[test]
    fn uniform_paths_pad_without_changing_the_outline() {
        let tri = Bez {
            v: vec![[0.0, 0.0], [10.0, 0.0], [0.0, 10.0]],
            i: vec![[1.0, 1.0], [0.0, 0.0], [0.0, 0.0]],
            o: vec![[0.0, 0.0], [0.0, 0.0], [2.0, 2.0]],
            closed: true,
        };
        let line = Bez {
            v: vec![[0.0, 0.0], [5.0, 5.0]],
            i: vec![[0.0, 0.0]; 2],
            o: vec![[0.0, 0.0]; 2],
            closed: false,
        };
        let out = uniform_paths(vec![empty_bez(), tri.clone(), line]);
        assert!(out.iter().all(|p| p.v.len() == 4 && !p.closed));
        // The empty path is a point; the closed triangle is open with its closing curve.
        assert!(out[0].v.iter().all(|&v| v == [0.0, 0.0]));
        assert_eq!(out[1].v, vec![[0.0, 0.0], [10.0, 0.0], [0.0, 10.0], [0.0, 0.0]]);
        assert_eq!(out[1].o[2], [2.0, 2.0]);
        assert_eq!(out[1].i[3], [1.0, 1.0]);
        // The open line gains a zero-length curve at its end.
        assert_eq!(out[2].v[3], [5.0, 5.0]);
        // All closed: padding keeps the closing curve's tangent on the last vertex.
        let out = uniform_paths(vec![tri.clone(), Bez { closed: true, ..empty_bez() }]);
        assert!(out.iter().all(|p| p.closed && p.v.len() == 3));
        assert_eq!(out[0], tri);
    }

    fn picture(width: u32, height: u32) -> aula_core::Mob {
        aula_core::shapes::image(aula_core::ImageFile {
            path: "a.png".into(),
            mime: "image/png".into(),
            width,
            height,
            bytes: vec![1, 2, 3],
        })
    }

    #[test]
    fn a_picture_is_an_image_layer_with_its_asset_and_a_picture_that_moves_is_keyframes() {
        let mut r = Recording::default();
        let pic = picture(200, 100);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&pic));
        }
        pic.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&pic));
        let doc = document(&r);
        let assets = doc["assets"].as_array().unwrap();
        assert_eq!(assets.len(), 1);
        assert_eq!(assets[0]["p"], "data:image/png;base64,AQID");
        assert_eq!((assets[0]["w"].clone(), assets[0]["h"].clone()), (json!(200), json!(100)));
        let layer = &doc["layers"][0];
        assert_eq!(layer["ty"], 2);
        assert_eq!(layer["refId"], assets[0]["id"]);
        assert_eq!(layer["ks"]["p"]["k"].as_array().unwrap().len(), 3);
    }

    #[test]
    fn two_pictures_of_one_file_share_an_asset() {
        let mut r = Recording::default();
        let (a, b) = (picture(2, 2), picture(2, 2));
        b.shift([2.0, 0.0]);
        r.frame(&[a, b]);
        let doc = document(&r);
        assert_eq!(doc["assets"].as_array().unwrap().len(), 1);
        assert_eq!(doc["layers"].as_array().unwrap().iter().filter(|l| l["ty"] == 2).count(), 2);
    }

    #[test]
    fn real_clock_replaced_children_are_recorded_during_a_move() {
        use aula_core::Mob;
        use aula_core::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Tape of a 2-frame move (frames 1 and 2) while `holder` is on the real clock.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(std::slice::from_ref(&holder), None, &held);
        r.retime(&[1.0, 2.0]);
        // On each move frame, the real-clock updater replaces `holder`'s child via `become`.
        for at in 1..=2 {
            let fresh = Mob::group([circle(0.2)
                .set_fill(Color::hex("#FFFF00"), 1.0)
                .shift([at as f64, 0.0])]);
            holder.become_copy_of(&fresh);
            r.real(at, &holder.family());
        }
        r.frame(std::slice::from_ref(&holder));
        let doc = document(&r);
        // Visible filled layers (ignoring empty holder / background): one per dot lifetime:
        // initial [0, 1), frame-1 child [1, 2), frame-2 child [2, 4).
        let dots: Vec<(u64, u64)> = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|l| l["nm"] != "background")
            .filter(|l| l["shapes"][0]["it"].as_array().unwrap().iter().any(|it| it["ty"] == "fl"))
            .map(|l| (l["ip"].as_u64().unwrap(), l["op"].as_u64().unwrap()))
            .collect();
        assert_eq!(dots.len(), 3, "expected 3 dot spans, got {dots:?}");
        assert!(dots.contains(&(0, 1)), "initial dot should close at frame 1: {dots:?}");
        assert!(dots.contains(&(1, 2)), "frame-1 dot should cover [1, 2): {dots:?}");
        assert!(dots.contains(&(2, 4)), "frame-2 dot should cover [2, 4): {dots:?}");
    }

    #[test]
    fn real_clock_replaced_children_close_when_parent_leaves_mid_move() {
        use aula_core::Mob;
        use aula_core::shapes::circle;
        let holder = Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0)]);
        let mut r = Recording::default();
        r.frame(std::slice::from_ref(&holder));
        // Part 0 (frame 1): holder is on stage. Part 1 (frame 2): holder was removed.
        let held: HashSet<usize> = holder.family().iter().map(Mob::id).collect();
        r.record(std::slice::from_ref(&holder), None, &held);
        r.record(&[], None, &HashSet::new());
        r.retime(&[1.0, 2.0]);
        // Frame 1: holder replaces its child.
        let fresh =
            Mob::group([circle(0.2).set_fill(Color::hex("#FFFF00"), 1.0).shift([1.0, 0.0])]);
        holder.become_copy_of(&fresh);
        r.real(1, &holder.family());
        // Frame 2: holder has left the stage, so no real-clock leaves are active.
        r.real(2, &[]);
        r.frame(&[]);
        let doc = document(&r);
        let dots: Vec<(u64, u64)> = doc["layers"]
            .as_array()
            .unwrap()
            .iter()
            .filter(|l| l["nm"] != "background")
            .filter(|l| l["shapes"][0]["it"].as_array().unwrap().iter().any(|it| it["ty"] == "fl"))
            .map(|l| (l["ip"].as_u64().unwrap(), l["op"].as_u64().unwrap()))
            .collect();
        assert_eq!(dots.len(), 2, "expected 2 dot spans, got {dots:?}");
        assert!(dots.contains(&(0, 1)), "initial dot should close at frame 1: {dots:?}");
        assert!(dots.contains(&(1, 2)), "frame-1 dot should close at frame 2: {dots:?}");
    }
}
