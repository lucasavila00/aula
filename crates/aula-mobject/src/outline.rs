//! The outline of the parts of a picture (`m.Outline`): the real shape of the parts, a little larger,
//! as one shape. The light and the focus of the camera ([`crate::camera_effect`]) have it as their area.
//!
//! It is made of straight lines: the curves of the parts are cut in chords, each part is drawn with
//! its stroke and the margin around it, and `i_overlay` merges all of them.

use std::cell::RefCell;

use i_overlay::core::fill_rule::FillRule;
use i_overlay::float::simplify::SimplifyShape;
use i_overlay::mesh::float::stroke::offset::StrokeOffset;
use i_overlay::mesh::float::style::{LineCap, LineJoin, StrokeStyle};

use crate::P;
use crate::geometry::Vec2Ext;
use crate::mobject::{Kind, Mob, Style};
use crate::path::{Path, Subpath};

/// The most distance from a curve to its chords, in units.
const CHORD: f64 = 0.002;
/// The angle of one chord of a round corner, in radians.
const CORNER: f64 = 0.2;
/// The most difference of two moves of a part that is one move, in units.
const SAME_MOVE: f64 = 1e-9;

/// One object of the parts.
#[derive(Clone, Debug, PartialEq)]
struct Part {
    /// Its lines, each with true when it ends where it starts.
    lines: Vec<(Vec<P>, bool)>,
    /// What is inside the lines belongs to the part.
    filled: bool,
    /// The distance from the lines to the outline.
    margin: f64,
}

/// The chords of `subpath`.
pub(crate) fn chords(subpath: &Subpath) -> Vec<P> {
    let mut points = vec![subpath.start];
    for [a, b, c, d] in subpath.tuples() {
        let bend = |p: P, q: P, r: P| p.add(r).sub(q.mul(2.0)).norm();
        let most = bend(a, b, c).max(bend(b, c, d));
        let count = (0.75 * most / CHORD).sqrt().ceil().max(1.0);
        for k in 1..=count as u32 {
            let t = f64::from(k) / count;
            let s = 1.0 - t;
            let weights = [s * s * s, 3.0 * s * s * t, 3.0 * s * t * t, t * t * t];
            points.push(std::array::from_fn(|i| {
                weights[0] * a[i] + weights[1] * b[i] + weights[2] * c[i] + weights[3] * d[i]
            }));
        }
    }
    points.dedup();
    points
}

/// Adds `m` and its members to `parts`. A text, a point cloud and a loop are their box.
fn add_parts(m: &Mob, buff: f64, parts: &mut Vec<Part>) {
    let node = m.node();
    if matches!(node.kind, Kind::Text(_) | Kind::Points | Kind::Loop(_)) {
        if let Some((low, high)) = m.bounds() {
            let corners = vec![low, [high[0], low[1]], high, [low[0], high[1]]];
            parts.push(Part { lines: vec![(corners, true)], filled: true, margin: buff });
        }
        return;
    }
    if !node.path.is_empty() {
        let style = &node.style;
        let stroked = style.stroke_opacity > 0.0 && !matches!(node.kind, Kind::Image(_));
        let stroke = if stroked { style.stroke_width * 0.01 } else { 0.0 };
        let line = |s: &Subpath| {
            let points = chords(s);
            let closed = s.closed || points.first() == points.last();
            (points, closed)
        };
        let lines: Vec<_> = node.path.subpaths.iter().map(line).collect();
        let filled = style.fill_opacity > 0.0 || lines.iter().all(|line| line.1);
        parts.push(Part { lines, filled, margin: buff + stroke / 2.0 });
    }
    node.children().iter().for_each(|child| add_parts(child, buff, parts));
}

/// One shape that is all of `parts`, each with its margin around it.
fn merge(parts: &[Part]) -> Path {
    // Each merge gives outer lines one way and the lines of holes the other way, so no part takes
    // another one away in the last merge.
    let mut contours: Vec<Vec<P>> = Vec::new();
    for part in parts {
        if part.filled {
            let lines: Vec<Vec<P>> = part.lines.iter().map(|line| line.0.clone()).collect();
            contours.extend(lines.simplify_shape(FillRule::NonZero).into_iter().flatten());
        }
        if part.margin > 0.0 {
            for (points, closed) in &part.lines {
                let style = StrokeStyle::new(2.0 * part.margin)
                    .line_join(LineJoin::Round(CORNER))
                    .start_cap(LineCap::Round(CORNER))
                    .end_cap(LineCap::Round(CORNER));
                contours.extend(points.stroke(style, *closed).into_iter().flatten());
            }
        }
    }
    let shapes = contours.simplify_shape(FillRule::NonZero);
    let lines = shapes.iter().flatten().filter(|line| line.len() > 2);
    Path { subpaths: lines.map(|line| Subpath::polyline(line, true)).collect() }
}

/// The move from `from` to `to`, when they are the same parts at another place.
fn moved(from: &[Part], to: &[Part]) -> Option<P> {
    let first = |parts: &[Part]| Some(*parts.first()?.lines.first()?.0.first()?);
    let by = first(to)?.sub(first(from)?);
    let same_line = |(a, b): (&(Vec<P>, bool), &(Vec<P>, bool))| {
        a.1 == b.1
            && a.0.len() == b.0.len()
            && a.0.iter().zip(&b.0).all(|(p, q)| q.sub(*p).sub(by).norm() < SAME_MOVE)
    };
    let same = from.len() == to.len()
        && from.iter().zip(to).all(|(a, b)| {
            a.filled == b.filled
                && a.margin == b.margin
                && a.lines.len() == b.lines.len()
                && a.lines.iter().zip(&b.lines).all(same_line)
        });
    same.then_some(by)
}

fn parts_of(objects: &[Mob], buff: f64) -> Vec<Part> {
    let mut parts = Vec::new();
    objects.iter().for_each(|m| add_parts(m, buff, &mut parts));
    parts
}

/// The shapes of `area` as one shape.
pub(crate) fn united(area: &Mob) -> Path {
    let mut parts = Vec::new();
    for shape in area.family_with_points() {
        let line = |s: &Subpath| (chords(s), true);
        let lines = shape.node().path.subpaths.iter().map(line).collect();
        parts.push(Part { lines, filled: true, margin: 0.0 });
    }
    merge(&parts)
}

/// A shape with no line and no fill, with `path`: only its outline counts.
fn plain(path: Path) -> Mob {
    let style = Style { stroke_width: 0.0, ..Style::default() };
    Mob::new(Kind::Shape, path, style).named("Outline")
}

/// The outline of `objects` as they are now, `buff` units larger (`m.Outline`). None when they have
/// no size.
pub fn outline(objects: &[Mob], buff: f64) -> Option<Mob> {
    let path = merge(&parts_of(objects, buff));
    (!path.is_empty()).then(|| plain(path))
}

/// The outline of `objects`, which follows them ([`Mob::add_updater`]). When they only move, the
/// outline moves with them: it keeps its points.
pub(crate) fn following(objects: &[Mob], buff: f64) -> Option<Mob> {
    let parts = parts_of(objects, buff);
    let path = merge(&parts);
    if path.is_empty() {
        return None;
    }
    let m = plain(path.clone());
    let made = RefCell::new((parts, path));
    let objects = objects.to_vec();
    m.add_updater(move |m| {
        let mut made = made.borrow_mut();
        let parts = parts_of(&objects, buff);
        let by = moved(&made.0, &parts).unwrap_or_else(|| {
            let path = merge(&parts);
            *made = (parts, path);
            [0.0, 0.0]
        });
        let mut path = made.1.clone();
        path.map(&|p| p.add(by));
        if m.node().path != path {
            m.node_mut().path = path;
        }
    });
    Some(m)
}
