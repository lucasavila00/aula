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
//!   linearly only when both use the same encoding ([`Encoding::joins`]); else the
//!   earlier one holds until the next frame.
//!
//! Layers keep the engine's drawing order. Text is already glyph outlines, so the
//! file has no text layers, fonts or images.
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
//! its kept neighbours is left out ([`prune`]). The leaves of an
//! object on the real clock ([`aula_core::Clock::Real`]) keep their place and their look on the
//! tape; the engine gives their looks at whole frames after the move ([`FrameSink::real`]).

use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use aula_core::{Mob, PIXEL_HEIGHT, PIXEL_WIDTH, SCALE};
use aula_engine::FrameSink;
use aula_engine::chapter::FPS;
use serde_json::{Value as Json, json};

type Pt = [f64; 2];

/// One closed or open bezier path, in Lottie form (pixels, y down; tangents relative to
/// their vertex).
#[derive(Clone, Debug, PartialEq)]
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

fn look(m: &Mob) -> Option<Look> {
    look_of(m, false)
}

/// The look of a leaf on the real clock: as [`look`], but a leaf that draws nothing now keeps
/// its paths, with no fill and no stroke. Its layer stays, so the looks after its move
/// continue it.
fn held_look(m: &Mob) -> Look {
    look_of(m, true).unwrap_or_else(|| Look {
        paths: vec![],
        fill: [0.0; 4],
        stroke: [0.0; 5],
        ends: [cap(m.node().style.cap), join(m.node().style.joint)],
    })
}

/// The look of `m`; with `hidden`, also when it draws nothing (with no fill and no stroke).
fn look_of(m: &Mob, hidden: bool) -> Option<Look> {
    let n = m.node();
    if n.path.is_empty() && !hidden {
        return None;
    }
    let s = n.style;
    let fill = s.fill_opacity > 0.0;
    let stroke = s.stroke_width > 0.0 && s.stroke_opacity > 0.0;
    if !fill && !stroke && !hidden {
        return None;
    }
    let (mut paths, subpaths) = if m.is_points() {
        (point_blocks(&m.points()), &[][..])
    } else {
        (Vec::new(), &n.path.subpaths[..])
    };
    for sp in subpaths {
        if sp.curves.is_empty() {
            continue;
        }
        let mut v = vec![px(sp.start)];
        let mut i = vec![[0.0, 0.0]];
        let mut o: Vec<Pt> = vec![];
        for c in &sp.curves {
            let last = *v.last().unwrap();
            o.push(sub(px(c[0]), last));
            let end = px(c[2]);
            v.push(end);
            i.push(sub(px(c[1]), end));
        }
        o.push([0.0, 0.0]);
        if sp.closed && v.len() > 1 && near(v[0], *v.last().unwrap()) {
            // The closing curve ends on the start vertex: fold it into vertex 0.
            v.pop();
            i[0] = i.pop().unwrap();
            o.pop();
        }
        paths.push(Bez { v, i, o, closed: sp.closed });
    }
    if paths.is_empty() {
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
    })
}

/// The squares of a point cloud (16 control points each, [`aula_core::shapes::point_squares`])
/// as Manim's camera draws its points (`Camera.display_point_cloud`): it truncates the centre
/// to its pixel `p` (`points_to_pixel_coords`, `astype(int64)`), and fills the pixels from
/// `p - 1` to `p + 2` for a width of 4 (`get_thickening_nudges`: `range(-w // 2 + 1, w // 2 + 1)`,
/// with `w` the width truncated to a whole number of pixels). So the block has whole-pixel
/// edges and no antialiasing.
fn point_blocks(points: &[Pt]) -> Vec<Bez> {
    let mut out = Vec::new();
    for sq in points.chunks_exact(16) {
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
        out.push(Bez {
            v: vec![[x0, y0], [x1, y0], [x1, y1], [x0, y1]],
            i: vec![[0.0, 0.0]; 4],
            o: vec![[0.0, 0.0]; 4],
            closed: true,
        });
    }
    out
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
    fn see(&mut self, f: usize, l: Look) {
        if *self.changes.last().unwrap().look != l {
            self.changes.push(Change { frame: f, before: Some(self.seen), look: Rc::new(l) });
        }
        self.seen = f;
    }
}

/// Everything recorded about one chapter.
pub struct Recording {
    /// Whether the document leaves out the linear keyframes that the player can interpolate
    /// ([`prune`]). Only a test of the pruning turns it off.
    prune: bool,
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
}

impl Default for Recording {
    fn default() -> Self {
        Recording::new(true)
    }
}

impl Recording {
    /// A recording whose document is pruned (`prune`) or has every keyframe.
    pub fn new(prune: bool) -> Self {
        Recording {
            prune,
            times: Vec::new(),
            end: 0,
            mobs: HashMap::new(),
            spans: Vec::new(),
            open: HashMap::new(),
            of_leaf: HashMap::new(),
            order: Vec::new(),
        }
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
        }
        let mut drawn: Vec<(usize, Look, f64)> = Vec::new();
        for top in mobjects {
            for m in top.family() {
                let l = if held.contains(&m.id()) { Some(held_look(&m)) } else { look(&m) };
                if let Some(l) = l {
                    self.mobs.entry(m.id()).or_insert_with(|| m.clone());
                    drawn.push((m.id(), l, m.z_index()));
                }
            }
        }
        // Manim draws the members sorted by `z_index` (a stable sort). A layer has one cap and
        // one join: a change of them starts a new span, as a change of `z_index` does.
        let present_ends: HashMap<usize, [u8; 2]> = drawn.iter().map(|d| (d.0, d.1.ends)).collect();
        drawn.sort_by(|a, b| a.2.total_cmp(&b.2));
        // Close the spans of leaves that left or changed their `z_index`.
        let present: HashMap<usize, f64> = drawn.iter().map(|d| (d.0, d.2)).collect();
        self.open.retain(|id, span| {
            let s = &self.spans[*span];
            let keep = present.get(id).is_some_and(|z| *z == s.z)
                && present_ends.get(id).is_some_and(|e| *e == s.changes[0].look.ends);
            if !keep {
                self.spans[*span].end = f;
            }
            keep
        });
        // Leaves that stay but changed their drawing order (`bring_to_back`) get new spans
        // in the new order: all but the longest run that kept its order.
        let rank: HashMap<usize, usize> =
            self.order.iter().enumerate().map(|(i, &span)| (span, i)).collect();
        let staying: Vec<usize> =
            drawn.iter().map(|d| d.0).filter(|id| self.open.contains_key(id)).collect();
        let ranks: Vec<usize> = staying.iter().map(|id| rank[&self.open[id]]).collect();
        let kept = longest_increasing(&ranks);
        for (k, id) in staying.iter().enumerate() {
            if !kept[k]
                && let Some(span) = self.open.remove(id)
            {
                self.spans[span].end = f;
            }
        }
        let mut previous: Option<usize> = None;
        for (id, l, z) in drawn {
            let span = match self.open.get(&id) {
                Some(&s) if held.contains(&id) => s,
                Some(&s) => {
                    self.spans[s].see(f, l);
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
                    s
                }
            };
            previous = Some(span);
        }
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
    /// of their move. A leaf that is not on screen at `at` is skipped.
    fn real(&mut self, at: usize, leaves: &[Mob]) {
        let f = self.times.len();
        self.times.push(at as f64);
        self.end = self.end.max(at + 1);
        for m in leaves {
            let Some(spans) = self.of_leaf.get(&m.id()) else { continue };
            let covers = |s: usize| {
                let span = &self.spans[s];
                let open = self.open.get(&m.id()) == Some(&s);
                self.shown(span.start) <= at && (open || self.shown(span.end) > at)
            };
            if let Some(s) = spans.iter().copied().rev().find(|&s| covers(s)) {
                self.spans[s].see(f, held_look(m));
            }
        }
    }

    /// Output frames recorded.
    pub fn frames(&self) -> usize {
        self.end
    }

    /// The Lottie document at the engine's [`FPS`], `background` behind everything.
    pub fn lottie(&self, name: &str, background: [f64; 3]) -> Json {
        let end = self.end.max(1);
        let mut layers: Vec<Json> = Vec::new();
        for &s in self.order.iter().rev() {
            let span = &self.spans[s];
            let start = self.shown(span.start);
            let open = self.open.values().any(|&o| o == s);
            let stop = if open { end } else { self.shown(span.end) };
            if stop > start {
                layers.push(layer(layers.len() + 1, span, start, stop, &self.times, self.prune));
            }
        }
        let (w, h) = (PIXEL_WIDTH as f64, PIXEL_HEIGHT as f64);
        let rect = Bez {
            v: vec![[0.0, 0.0], [w, 0.0], [w, h], [0.0, h]],
            i: vec![[0.0, 0.0]; 4],
            o: vec![[0.0, 0.0]; 4],
            closed: true,
        };
        layers.push(json!({
            "ty": 4, "nm": "background", "ind": layers.len() + 1, "ip": 0, "op": end, "st": 0,
            "sr": 1, "ao": 0, "ddd": 0, "bm": 0, "ks": transform(fixed([0.0, 0.0]), fixed([100.0, 100.0])),
            "shapes": [{"ty": "gr", "nm": "background", "it": [
                {"ty": "sh", "ks": fixed(bez(&rect))},
                {"ty": "fl", "c": fixed([background[0], background[1], background[2], 1.0]), "o": fixed(100.0), "r": 1},
                group_transform(),
            ]}],
        }));
        json!({
            "v": "5.7.0", "nm": name, "fr": FPS, "ip": 0, "op": end,
            "w": PIXEL_WIDTH, "h": PIXEL_HEIGHT, "ddd": 0, "assets": [], "layers": layers,
        })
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

fn pts(p: &[Pt]) -> Json {
    Json::Array(p.iter().map(|q| json!([r3(q[0]), r3(q[1])])).collect())
}

fn bez(b: &Bez) -> Json {
    json!({"i": pts(&b.i), "o": pts(&b.o), "v": pts(&b.v), "c": b.closed})
}

fn empty_bez() -> Bez {
    Bez { v: vec![], i: vec![], o: vec![], closed: false }
}

/// The keyframes of one path property with one vertex count and one closed flag.
///
/// lottie-web sizes a path from its first keyframe and never reads the vertex count or
/// closed flag of later ones: a contour that grows from nothing stays empty, and one
/// that gains or loses a vertex is cut or filled with stale points (broken glyphs after
/// a `transform` of text). So every keyframe is padded to the largest count with
/// zero-length curves at its last vertex, an empty one becomes a point, and when the
/// keyframes mix open and closed paths the closed ones are written open with an
/// explicit closing curve. The drawn outline does not change.
fn uniform_paths(paths: Vec<Bez>) -> Vec<Bez> {
    let open = paths.iter().any(|p| !p.closed && !p.v.is_empty());
    let paths: Vec<Bez> = paths
        .into_iter()
        .map(|mut p| {
            if open && p.closed && !p.v.is_empty() {
                p.v.push(p.v[0]);
                p.i.push(p.i[0]);
                p.o.push([0.0, 0.0]);
                p.i[0] = [0.0, 0.0];
            }
            p.closed = !open;
            p
        })
        .collect();
    let n = paths.iter().map(|p| p.v.len()).max().unwrap_or(0);
    let point = paths.iter().find_map(|p| p.v.first().copied()).unwrap_or([0.0, 0.0]);
    paths
        .into_iter()
        .map(|mut p| {
            if p.v.is_empty() {
                return Bez {
                    v: vec![point; n],
                    i: vec![[0.0, 0.0]; n],
                    o: vec![[0.0, 0.0]; n],
                    closed: p.closed,
                };
            }
            let last = p.v.len() - 1;
            let out = std::mem::replace(&mut p.o[last], [0.0, 0.0]);
            p.v.resize(n, p.v[last]);
            p.i.resize(n, [0.0, 0.0]);
            p.o.resize(n, [0.0, 0.0]);
            p.o[n - 1] = out;
            p
        })
        .collect()
}

fn fixed(v: impl serde::Serialize) -> Json {
    json!({"a": 0, "k": v})
}

fn transform(p: Json, s: Json) -> Json {
    json!({"a": fixed([0.0, 0.0]), "p": p, "s": s, "r": fixed(0.0), "o": fixed(100.0)})
}

fn group_transform() -> Json {
    json!({"ty": "tr", "a": fixed([0.0, 0.0]), "p": fixed([0.0, 0.0]), "s": fixed([100.0, 100.0]), "r": fixed(0.0), "o": fixed(100.0)})
}

/// How a layer writes one look: the path keyframe that it draws (`base`), whether the layer
/// transform is the identity, and the vertex count and closed flag of each path.
struct Encoding {
    base: usize,
    identity: bool,
    structure: Vec<(usize, bool)>,
}

impl Encoding {
    /// Whether the frames from `self` to `next` may interpolate. A player interpolates each
    /// property alone, so this holds only when the picture in between is also an interpolation
    /// of the two pictures: the paths keep their structure, and only the transform (one base)
    /// or only the path (identity transforms) changes. Else, for example from a scaled small
    /// path to a full path at scale 1 (#338), the player draws a picture that neither frame
    /// has. Every animated property of a layer obeys this one rule: each one holds where it
    /// does not.
    fn joins(&self, next: &Encoding) -> bool {
        self.structure == next.structure
            && (self.base == next.base || (self.identity && next.identity))
    }
}

/// Where the samples of one layer are in time.
struct Timing<'a> {
    /// The output time of each recorded frame, in frames.
    times: &'a [f64],
    /// The recorded frame before each change of the layer where its leaf was seen.
    before: HashMap<usize, usize>,
    /// Whether to leave out the linear keyframes that the player can interpolate ([`prune`]).
    prune: bool,
}

/// A keyframe time: a whole frame as an integer, else rounded to 1/10000 of a frame.
fn key_time(t: f64) -> Json {
    if t.fract() == 0.0 { json!(t as i64) } else { json!(r4(t)) }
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

/// Every number of a keyframe value, in document order.
fn numbers(v: &Json, out: &mut Vec<f64>) {
    match v {
        Json::Number(n) => out.push(n.as_f64().unwrap_or(0.0)),
        Json::Array(a) => a.iter().for_each(|x| numbers(x, out)),
        Json::Object(o) => o.values().for_each(|x| numbers(x, out)),
        _ => {}
    }
}

/// Marks in `keep` the keyframes of `lo..=hi` that stay, with `lo` and `hi` kept: the one
/// that is farthest from the line between the two (more than `error`), then each side.
fn simplify(
    times: &[f64],
    values: &[Vec<f64>],
    lo: usize,
    hi: usize,
    error: f64,
    keep: &mut [bool],
) {
    let mut worst = (error, None);
    let span = times[hi] - times[lo];
    for i in lo + 1..hi {
        let w = (times[i] - times[lo]) / span;
        let miss = (0..values[i].len())
            .map(|c| (values[i][c] - (values[lo][c] + w * (values[hi][c] - values[lo][c]))).abs())
            .fold(0.0, f64::max);
        if miss > worst.0 {
            worst = (miss, Some(i));
        }
    }
    if let Some(i) = worst.1 {
        keep[i] = true;
        simplify(times, values, lo, i, error, keep);
        simplify(times, values, i, hi, error, keep);
    }
}

/// Leaves out the linear keyframes of one property that a player interpolates to within
/// `error` of the full file: a player draws the line between the two keyframes around them.
/// Every keyframe where a linear stretch starts or ends stays: the first and the last
/// keyframe, a hold keyframe, and the keyframe after it, where the encoding changes. Only the
/// keyframes inside a stretch of linear keyframes go. Their values are the numbers of the
/// keyframe, so a path, a colour and a scale all follow one rule: no number is farther than
/// `error` from its place on the line between the kept keyframes. The error never builds up
/// from one drop to the next: each drop is measured against the keyframes that stay.
fn prune(keys: Vec<Json>, error: f64) -> Vec<Json> {
    let hold = |k: &Json| k.get("h").is_some();
    let times: Vec<f64> = keys.iter().map(|k| k["t"].as_f64().unwrap_or(0.0)).collect();
    let values: Vec<Vec<f64>> = keys
        .iter()
        .map(|k| {
            let mut n = Vec::new();
            numbers(&k["s"], &mut n);
            n
        })
        .collect();
    let mut keep = vec![true; keys.len()];
    let mut start = 0;
    while start < keys.len() {
        let mut stop = start;
        while stop + 1 < keys.len() && !hold(&keys[stop]) {
            stop += 1;
        }
        let same = values[start..=stop].iter().all(|v| v.len() == values[start].len());
        if stop > start + 1 && same && times[stop] > times[start] {
            keep[start + 1..stop].fill(false);
            simplify(&times, &values, start, stop, error, &mut keep);
        }
        start = stop + 1;
    }
    keys.into_iter().zip(keep).filter(|(_, k)| *k).map(|(k, _)| k).collect()
}

/// An animated property from `(frame, value)` samples (recorded frames): equal neighbours
/// merge, and a sample interpolates linearly to the next one when `joins(next frame)`, else it
/// holds until the frame before the next sample where the leaf was seen. Each keyframe is at
/// the output time of its frame. A hold rounds up to the next whole frame when the next
/// keyframe comes after that frame. A linear keyframe between two linear segments of its
/// neighbouring frames, when the keyframe after it is in the same output frame (the interval
/// `(n - 1, n]`), is left out (a compressed part of a move has many samples in each output
/// frame): its two segments are joined, so the one segment in their place still changes only
/// the path or only the transform (#340). So a run of linear samples has one keyframe for each
/// output frame, the last one in it. A keyframe on a whole frame stays (the last sample of
/// each part). Then [`prune`] leaves out the linear keyframes that lie within `error` of the
/// line between their neighbours (`error` is in the unit of the property).
fn animated(
    samples: Vec<(usize, Json)>,
    wrap: bool,
    joins: &dyn Fn(usize) -> bool,
    timing: &Timing,
    error: f64,
) -> Json {
    let mut kept: Vec<(usize, Json)> = Vec::new();
    for s in samples {
        if kept.last().is_none_or(|k| k.1 != s.1) {
            kept.push(s);
        }
    }
    if kept.len() == 1 {
        return fixed(kept.pop().unwrap().1);
    }
    let before = |f: usize| timing.before.get(&f).copied();
    // The keyframes in recorded frames: the frame, whether it holds, and the value.
    let mut keys: Vec<(usize, bool, &Json)> = Vec::new();
    for (k, (t, v)) in kept.iter().enumerate() {
        match kept.get(k + 1) {
            None => keys.push((*t, true, v)),
            Some((next, _)) => {
                let last = before(*next).unwrap_or(*t);
                if last != *t {
                    keys.push((*t, true, v));
                    if joins(*next) {
                        keys.push((last, false, v));
                    }
                } else {
                    keys.push((*t, !joins(*next), v));
                }
            }
        }
    }
    let value = |v: &Json| if wrap || v.is_number() { json!([v]) } else { v.clone() };
    let time = |f: usize| timing.times[f];
    let mut out = Vec::new();
    for (i, &(f, hold, v)) in keys.iter().enumerate() {
        let t = time(f);
        let thin = !hold
            && t.fract() != 0.0
            && i > 0
            && !keys[i - 1].1
            && before(f) == Some(keys[i - 1].0)
            && keys
                .get(i + 1)
                .is_some_and(|k| before(k.0) == Some(f) && time(k.0).ceil() == t.ceil());
        if thin {
            continue;
        }
        if hold {
            let up = t.ceil();
            let t = if keys.get(i + 1).is_none_or(|k| time(k.0) > up) { up } else { t };
            out.push(json!({"t": key_time(t), "s": value(v), "h": 1}));
        } else {
            out.push(json!({"t": key_time(t), "s": value(v), "o": {"x": 0.0, "y": 0.0}, "i": {"x": 1.0, "y": 1.0}}));
        }
    }
    if timing.prune {
        out = prune(out, error);
    }
    json!({"a": 1, "k": out})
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

/// The layer of `span`, shown from output frame `start` to `stop`; `times` gives the output
/// time of each recorded frame.
fn layer(index: usize, span: &Span, start: usize, stop: usize, times: &[f64], prune: bool) -> Json {
    // Split each look into a base path and a transform of it.
    let mut base: Option<Rc<Look>> = None;
    let mut paths: Vec<(usize, Vec<Bez>)> = Vec::new();
    let mut moves: Vec<(usize, [f64; 4])> = Vec::new();
    let mut styles: Vec<(usize, [f64; 4], [f64; 5])> = Vec::new();
    // Whether each change frame joins the change before it (`Encoding::joins`).
    let mut joined: HashMap<usize, bool> = HashMap::new();
    let mut last: Option<Encoding> = None;
    for Change { frame: f, look: l, .. } in &span.changes {
        let stroked = l.stroke[3] > 0.0;
        let m = base
            .as_ref()
            .and_then(|b| fit(&b.paths, &l.paths))
            .filter(|m| !stroked || ((m[0] - m[1]).abs() < 1e-6 && m[0] > 1e-3));
        let m = match m {
            Some(m) => m,
            None => {
                base = Some(l.clone());
                paths.push((*f, l.paths.clone()));
                [1.0, 1.0, 0.0, 0.0]
            }
        };
        let encoding = Encoding {
            base: paths.len() - 1,
            identity: m == [1.0, 1.0, 0.0, 0.0],
            structure: paths[paths.len() - 1].1.iter().map(|p| (p.v.len(), p.closed)).collect(),
        };
        joined.insert(*f, last.as_ref().is_some_and(|e| e.joins(&encoding)));
        last = Some(encoding);
        moves.push((*f, m));
        let mut stroke = l.stroke;
        stroke[4] /= m[0];
        styles.push((*f, l.fill, stroke));
    }
    let joins = |f: usize| joined.get(&f).copied().unwrap_or(false);
    let timing = Timing {
        times,
        before: span.changes.iter().filter_map(|c| Some((c.frame, c.before?))).collect(),
        prune,
    };
    let count = paths.iter().map(|p| p.1.len()).max().unwrap_or(0);
    let mut items: Vec<Json> = Vec::new();
    for k in 0..count {
        let raw: Vec<(usize, Bez)> = paths
            .iter()
            .map(|(f, ps)| (*f, ps.get(k).cloned().unwrap_or_else(empty_bez)))
            .collect();
        let uniform = uniform_paths(raw.iter().map(|r| r.1.clone()).collect());
        let samples = raw.iter().zip(&uniform).map(|((f, _), u)| (*f, bez(u))).collect();
        items
            .push(json!({"ty": "sh", "ks": animated(samples, true, &joins, &timing, POINT_ERROR)}));
    }
    let any_stroke = styles.iter().any(|s| s.2[3] > 0.0);
    let any_fill = styles.iter().any(|s| s.1[3] > 0.0);
    let track = |get: &dyn Fn(&[f64; 4], &[f64; 5]) -> Json, error: f64| {
        animated(
            styles.iter().map(|(f, fill, st)| (*f, get(fill, st))).collect(),
            false,
            &joins,
            &timing,
            error,
        )
    };
    // Lottie draws earlier items on top: stroke above fill, as the engine draws. The miter
    // limit is Cairo's default (Manim sets none).
    if any_stroke {
        items.push(json!({
            "ty": "st",
            "c": track(&|_, s| json!([r4(s[0]), r4(s[1]), r4(s[2]), 1.0]), COLOR_ERROR),
            "o": track(&|_, s| json!(r2(s[3] * 100.0)), OPACITY_ERROR),
            "w": track(&|_, s| json!(r2(s[4])), POINT_ERROR),
            "lc": span.changes[0].look.ends[0], "lj": span.changes[0].look.ends[1], "ml": 10,
        }));
    }
    if any_fill {
        items.push(json!({
            "ty": "fl",
            "c": track(&|f, _| json!([r4(f[0]), r4(f[1]), r4(f[2]), 1.0]), COLOR_ERROR),
            "o": track(&|f, _| json!(r2(f[3] * 100.0)), OPACITY_ERROR),
            "r": 1,
        }));
    }
    items.push(group_transform());
    let position = animated(
        moves.iter().map(|(f, m)| (*f, json!([r2(m[2]), r2(m[3])]))).collect(),
        false,
        &joins,
        &timing,
        POINT_ERROR,
    );
    let scale = animated(
        moves.iter().map(|(f, m)| (*f, json!([r4(m[0] * 100.0), r4(m[1] * 100.0)]))).collect(),
        false,
        &joins,
        &timing,
        SCALE_ERROR,
    );
    json!({
        "ty": 4, "nm": format!("leaf {index}"), "ind": index, "ip": start, "op": stop,
        "st": 0, "sr": 1, "ao": 0, "ddd": 0, "bm": 0, "ks": transform(position, scale),
        "shapes": [{"ty": "gr", "nm": "leaf", "it": items}],
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use aula_core::Color;
    use aula_core::shapes::rectangle;

    #[test]
    fn a_moving_rectangle_is_one_path_and_position_keyframes() {
        let mut r = Recording::default();
        let rect = rectangle(2.0, 1.0).set_fill(Color::hex("#FF0000"), 1.0);
        for _ in 0..3 {
            r.frame(std::slice::from_ref(&rect));
        }
        rect.shift([1.0, 0.0]);
        r.frame(std::slice::from_ref(&rect));
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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

    fn key(t: f64, x: f64, hold: bool) -> Json {
        if hold {
            json!({"t": t, "s": [x], "h": 1})
        } else {
            json!({"t": t, "s": [x], "o": {"x": 0.0, "y": 0.0}, "i": {"x": 1.0, "y": 1.0}})
        }
    }

    fn times_of(keys: &[Json]) -> Vec<f64> {
        keys.iter().map(|k| k["t"].as_f64().unwrap()).collect()
    }

    #[test]
    fn prune_leaves_out_the_keyframes_on_the_line() {
        let keys: Vec<Json> =
            (0..10).map(|k| key(f64::from(k), f64::from(k) * 3.0, k == 9)).collect();
        let out = prune(keys, 0.01);
        assert_eq!(times_of(&out), [0.0, 9.0]);
        assert_eq!(out[1]["h"], 1);
    }

    #[test]
    fn prune_follows_the_time_of_the_keyframes_not_their_count() {
        // Even steps in value at uneven times are not a line.
        let times = [0.0, 1.0, 2.0, 6.0, 7.0];
        let keys: Vec<Json> =
            times.iter().enumerate().map(|(k, &t)| key(t, k as f64, k == 4)).collect();
        // The keyframe at 1 is on the line of its neighbours at 0 and 2, but not of the end.
        assert_eq!(times_of(&prune(keys, 0.01)), [0.0, 2.0, 6.0, 7.0]);
    }

    #[test]
    fn prune_keeps_a_curve_and_its_corner() {
        let xs = [0.0, 1.0, 4.0, 9.0, 16.0, 17.0, 18.0, 19.0, 20.0];
        let keys: Vec<Json> =
            xs.iter().enumerate().map(|(k, &x)| key(k as f64, x, k == 8)).collect();
        let out = prune(keys, 0.01);
        // The squares are a curve (no keyframe is on the line of its neighbours) and the
        // corner at 16 stays. The straight stretch after it goes.
        assert_eq!(times_of(&out), [0.0, 1.0, 2.0, 3.0, 4.0, 8.0]);
    }

    #[test]
    fn prune_keeps_every_hold_and_the_keyframe_after_it() {
        let keys = vec![
            key(0.0, 0.0, false),
            key(1.0, 1.0, false),
            key(2.0, 2.0, true),
            key(3.0, 2.0, false),
            key(4.0, 2.0, false),
            key(5.0, 2.0, true),
            key(6.0, 7.0, true),
        ];
        let out = prune(keys, 0.01);
        assert_eq!(times_of(&out), [0.0, 2.0, 3.0, 5.0, 6.0]);
    }

    #[test]
    fn prune_does_not_add_the_error_of_each_drop() {
        // A slow ramp: each keyframe is 0.004 from the line of its neighbours, but the
        // keyframes of a long stretch drift 0.04 from the line of the ends.
        let keys: Vec<Json> =
            (0..21).map(|k| key(f64::from(k), f64::from(k * k) * 0.0002, k == 20)).collect();
        let before = keys.clone();
        let out = prune(keys.clone(), 0.01);
        assert!(out.len() > 2);
        let at = |keys: &[Json], t: f64| {
            let k = keys.iter().rposition(|k| k["t"].as_f64().unwrap() <= t).unwrap();
            let next = (k + 1).min(keys.len() - 1);
            let (t0, t1) = (keys[k]["t"].as_f64().unwrap(), keys[next]["t"].as_f64().unwrap());
            let (x0, x1) =
                (keys[k]["s"][0].as_f64().unwrap(), keys[next]["s"][0].as_f64().unwrap());
            if t1 > t0 { x0 + (x1 - x0) * (t - t0) / (t1 - t0) } else { x0 }
        };
        for k in &before {
            let t = k["t"].as_f64().unwrap();
            assert!((at(&out, t) - at(&before, t)).abs() <= 0.01 + 1e-9, "t={t}");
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
            r.lottie("t", [0.0, 0.0, 0.0])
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
            let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
        let doc = r.lottie("t", [0.0, 0.0, 0.0]);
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
}
