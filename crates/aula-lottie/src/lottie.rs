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

use std::collections::HashMap;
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
    let n = m.node();
    if n.path.is_empty() {
        return None;
    }
    let s = n.style;
    let fill = s.fill_opacity > 0.0;
    let stroke = s.stroke_width > 0.0 && s.stroke_opacity > 0.0;
    if !fill && !stroke {
        return None;
    }
    let mut paths = Vec::new();
    for sp in &n.path.subpaths {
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

/// A stretch of frames `[start, end)` during which a leaf is on screen, with its look
/// at each frame where it changed.
struct Span {
    start: usize,
    end: usize,
    /// The leaf's `z_index`: a new value starts a new span, in its new place.
    z: f64,
    changes: Vec<(usize, Rc<Look>)>,
}

/// Everything recorded about one chapter.
#[derive(Default)]
pub struct Recording {
    frames: usize,
    /// Kept alive so that node ids stay unique.
    mobs: HashMap<usize, Mob>,
    spans: Vec<Span>,
    /// Open span of each leaf on screen at the last frame.
    open: HashMap<usize, usize>,
    /// Spans from bottom to top.
    order: Vec<usize>,
}

impl Recording {
    fn frame(&mut self, mobjects: &[Mob]) {
        let f = self.frames;
        let mut drawn: Vec<(usize, Look, f64)> = Vec::new();
        for top in mobjects {
            for m in top.family() {
                if let Some(l) = look(&m) {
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
                && present_ends.get(id).is_some_and(|e| *e == s.changes[0].1.ends);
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
                Some(&s) => {
                    let changes = &mut self.spans[s].changes;
                    if *changes.last().unwrap().1 != l {
                        changes.push((f, Rc::new(l)));
                    }
                    s
                }
                None => {
                    let s = self.spans.len();
                    self.spans.push(Span { start: f, end: 0, z, changes: vec![(f, Rc::new(l))] });
                    self.open.insert(id, s);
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
        self.frames += 1;
    }

    /// Frames recorded.
    pub fn frames(&self) -> usize {
        self.frames
    }

    /// The Lottie document at the engine's [`FPS`], `background` behind everything.
    pub fn lottie(&self, name: &str, background: [f64; 3]) -> Json {
        let end = self.frames.max(1);
        let mut layers: Vec<Json> = Vec::new();
        for (index, &s) in self.order.iter().rev().enumerate() {
            let span = &self.spans[s];
            let stop = if self.open.values().any(|&o| o == s) { end } else { span.end };
            layers.push(layer(index + 1, span, stop));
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
    fn frame(&mut self, mobjects: &[Mob]) {
        self.0.borrow_mut().frame(mobjects);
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

fn r2(x: f64) -> f64 {
    (x * 100.0).round() / 100.0 + 0.0
}
fn r4(x: f64) -> f64 {
    (x * 10000.0).round() / 10000.0 + 0.0
}

fn pts(p: &[Pt]) -> Json {
    Json::Array(p.iter().map(|q| json!([r2(q[0]), r2(q[1])])).collect())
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

/// An animated property from `(frame, value)` samples: equal neighbours merge, and a sample
/// interpolates linearly to the next one when `joins(next frame)`, else it holds until the
/// frame before the next sample.
fn animated(samples: Vec<(usize, Json)>, wrap: bool, joins: &dyn Fn(usize) -> bool) -> Json {
    let mut kept: Vec<(usize, Json)> = Vec::new();
    for s in samples {
        if kept.last().is_none_or(|k| k.1 != s.1) {
            kept.push(s);
        }
    }
    if kept.len() == 1 {
        return fixed(kept.pop().unwrap().1);
    }
    let value = |v: &Json| if wrap || v.is_number() { json!([v]) } else { v.clone() };
    let linear = |t: usize, v: &Json| json!({"t": t, "s": value(v), "o": {"x": 0.0, "y": 0.0}, "i": {"x": 1.0, "y": 1.0}});
    let hold = |t: usize, v: &Json| json!({"t": t, "s": value(v), "h": 1});
    let mut keys = Vec::new();
    for (k, (t, v)) in kept.iter().enumerate() {
        match kept.get(k + 1) {
            None => keys.push(hold(*t, v)),
            Some((next, _)) => {
                if next - t > 1 {
                    keys.push(hold(*t, v));
                    if joins(*next) {
                        keys.push(linear(next - 1, v));
                    }
                } else if joins(*next) {
                    keys.push(linear(*t, v));
                } else {
                    keys.push(hold(*t, v));
                }
            }
        }
    }
    json!({"a": 1, "k": keys})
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

fn layer(index: usize, span: &Span, stop: usize) -> Json {
    // Split each look into a base path and a transform of it.
    let mut base: Option<Rc<Look>> = None;
    let mut paths: Vec<(usize, Vec<Bez>)> = Vec::new();
    let mut moves: Vec<(usize, [f64; 4])> = Vec::new();
    let mut styles: Vec<(usize, [f64; 4], [f64; 5])> = Vec::new();
    // Whether each change frame joins the change before it (`Encoding::joins`).
    let mut joined: HashMap<usize, bool> = HashMap::new();
    let mut last: Option<Encoding> = None;
    for (f, l) in &span.changes {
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
    let count = paths.iter().map(|p| p.1.len()).max().unwrap_or(0);
    let mut items: Vec<Json> = Vec::new();
    for k in 0..count {
        let raw: Vec<(usize, Bez)> = paths
            .iter()
            .map(|(f, ps)| (*f, ps.get(k).cloned().unwrap_or_else(empty_bez)))
            .collect();
        let uniform = uniform_paths(raw.iter().map(|r| r.1.clone()).collect());
        let samples = raw.iter().zip(&uniform).map(|((f, _), u)| (*f, bez(u))).collect();
        items.push(json!({"ty": "sh", "ks": animated(samples, true, &joins)}));
    }
    let any_stroke = styles.iter().any(|s| s.2[3] > 0.0);
    let any_fill = styles.iter().any(|s| s.1[3] > 0.0);
    let track = |get: &dyn Fn(&[f64; 4], &[f64; 5]) -> Json| {
        animated(styles.iter().map(|(f, fill, st)| (*f, get(fill, st))).collect(), false, &joins)
    };
    // Lottie draws earlier items on top: stroke above fill, as the engine draws. The miter
    // limit is Cairo's default (Manim sets none).
    if any_stroke {
        items.push(json!({
            "ty": "st",
            "c": track(&|_, s| json!([r4(s[0]), r4(s[1]), r4(s[2]), 1.0])),
            "o": track(&|_, s| json!(r2(s[3] * 100.0))),
            "w": track(&|_, s| json!(r2(s[4]))),
            "lc": span.changes[0].1.ends[0], "lj": span.changes[0].1.ends[1], "ml": 10,
        }));
    }
    if any_fill {
        items.push(json!({
            "ty": "fl",
            "c": track(&|f, _| json!([r4(f[0]), r4(f[1]), r4(f[2]), 1.0])),
            "o": track(&|f, _| json!(r2(f[3] * 100.0))),
            "r": 1,
        }));
    }
    items.push(group_transform());
    let position = animated(
        moves.iter().map(|(f, m)| (*f, json!([r2(m[2]), r2(m[3])]))).collect(),
        false,
        &joins,
    );
    let scale = animated(
        moves.iter().map(|(f, m)| (*f, json!([r4(m[0] * 100.0), r4(m[1] * 100.0)]))).collect(),
        false,
        &joins,
    );
    json!({
        "ty": 4, "nm": format!("leaf {index}"), "ind": index, "ip": span.start, "op": stop,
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
