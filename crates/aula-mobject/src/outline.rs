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
/// The most distance of a point from its place when all the points have one move, in units.
const SAME_PLACE: f64 = 1e-9;

/// One object of the parts.
#[derive(Clone, Debug, PartialEq)]
struct Part {
    /// Its curves.
    subpaths: Vec<Subpath>,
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

fn ends_where_it_starts(subpath: &Subpath) -> bool {
    let ends = subpath.tuples().last().map(|curve| curve[3]);
    subpath.closed || ends.is_none_or(|end| end == subpath.start)
}

/// Adds `m` and its members to `parts`. A text, a point cloud and a loop are their box.
fn add_parts(m: &Mob, buff: f64, parts: &mut Vec<Part>) {
    let node = m.node();
    if matches!(node.kind, Kind::Text(_) | Kind::Points | Kind::Loop(_)) {
        if let Some((low, high)) = m.bounds() {
            let corners = vec![low, [high[0], low[1]], high, [low[0], high[1]]];
            let subpaths = vec![Subpath::polyline(&corners, true)];
            parts.push(Part { subpaths, filled: true, margin: buff });
        }
        return;
    }
    if !node.path.is_empty() {
        let style = &node.style;
        let stroked = style.stroke_opacity > 0.0 && !matches!(node.kind, Kind::Image(_));
        let stroke = if stroked { style.stroke_width * 0.01 } else { 0.0 };
        let subpaths = node.path.subpaths.clone();
        let filled = style.fill_opacity > 0.0 || subpaths.iter().all(ends_where_it_starts);
        parts.push(Part { subpaths, filled, margin: buff + stroke / 2.0 });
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
            let lines: Vec<Vec<P>> = part.subpaths.iter().map(chords).collect();
            contours.extend(lines.simplify_shape(FillRule::NonZero).into_iter().flatten());
        }
        if part.margin > 0.0 {
            for subpath in &part.subpaths {
                let style = StrokeStyle::new(2.0 * part.margin)
                    .line_join(LineJoin::Round(CORNER))
                    .start_cap(LineCap::Round(CORNER))
                    .end_cap(LineCap::Round(CORNER));
                let closed = ends_where_it_starts(subpath);
                contours.extend(chords(subpath).stroke(style, closed).into_iter().flatten());
            }
        }
    }
    let shapes = contours.simplify_shape(FillRule::NonZero);
    let lines = shapes.iter().flatten().filter(|line| line.len() > 2);
    Path { subpaths: lines.map(|line| Subpath::polyline(line, true)).collect() }
}

/// A move, a turn and a change of size in one: `p` goes to `turn` · `p` + `by`, with points as complex
/// numbers.
#[derive(Clone, Copy)]
struct Place {
    turn: P,
    by: P,
}

impl Place {
    fn of(&self, p: P) -> P {
        let [c, s] = self.turn;
        [c * p[0] - s * p[1], s * p[0] + c * p[1]].add(self.by)
    }
}

/// Where the parts `from` are when they are `to`: the same parts, at another place, in another size or
/// turned. None when they are other shapes.
fn placed(from: &[Part], to: &[Part]) -> Option<Place> {
    let same = |(a, b): (&Part, &Part)| {
        a.filled == b.filled
            && a.margin == b.margin
            && a.subpaths.len() == b.subpaths.len()
            && a.subpaths.iter().zip(&b.subpaths).all(|(p, q)| p.closed == q.closed)
    };
    if from.len() != to.len() || !from.iter().zip(to).all(same) {
        return None;
    }
    let points = |parts: &[Part]| -> Vec<P> {
        let subpaths = parts.iter().flat_map(|part| &part.subpaths);
        subpaths.flat_map(|s| std::iter::once(s.start).chain(s.tuples().flatten())).collect()
    };
    let (from, to) = (points(from), points(to));
    if from.len() != to.len() {
        return None;
    }
    // Two points give the place: the first one, and the one that is the farthest from it.
    let start = *from.first()?;
    let far = |i: &usize| from[*i].sub(start).norm();
    let far = (0..from.len()).max_by(|a, b| far(a).total_cmp(&far(b)))?;
    let (a, b) = (from[far].sub(start), to[far].sub(to[0]));
    let square = a[0] * a[0] + a[1] * a[1];
    let mut turn = [1.0, 0.0];
    if b.sub(a).norm() >= SAME_PLACE && square > 0.0 {
        turn = [(a[0] * b[0] + a[1] * b[1]) / square, (a[0] * b[1] - a[1] * b[0]) / square];
    }
    let place = Place { turn, by: to[0].sub(Place { turn, by: [0.0; 2] }.of(start)) };
    let all = from.iter().zip(&to).all(|(p, q)| q.sub(place.of(*p)).norm() < SAME_PLACE);
    all.then_some(place)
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
        let subpaths = shape.node().path.subpaths.clone();
        parts.push(Part { subpaths, filled: true, margin: 0.0 });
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

/// The outlines of `objects`, which follow them ([`Mob::add_updater`]). Each object has its own lines,
/// so two objects can go two ways. When an object moves, turns or changes its size, its lines do the same:
/// they keep their points, which the scene then has one time and not for each step.
pub(crate) fn following(objects: &[Mob], buff: f64) -> Option<Mob> {
    let outline = |m: &Mob| {
        let parts = parts_of(std::slice::from_ref(m), buff);
        let path = merge(&parts);
        (parts, path)
    };
    let made: Vec<_> = objects.iter().map(outline).collect();
    let all = |paths: Vec<Path>| Path {
        subpaths: paths.into_iter().flat_map(|path| path.subpaths).collect(),
    };
    let path = all(made.iter().map(|(_, path)| path.clone()).collect());
    if path.is_empty() {
        return None;
    }
    let m = plain(path);
    let objects = objects.to_vec();
    let made = RefCell::new(made);
    m.add_updater(move |m| {
        let mut made = made.borrow_mut();
        let paths = objects.iter().zip(made.iter_mut()).map(|(object, made)| {
            let parts = parts_of(std::slice::from_ref(object), buff);
            let Some(place) = placed(&made.0, &parts) else {
                let path = merge(&parts);
                *made = (parts, path.clone());
                return path;
            };
            let mut path = made.1.clone();
            path.map(&|p| place.of(p));
            path
        });
        let path = all(paths.collect());
        if m.node().path != path {
            m.node_mut().path = path;
        }
    });
    Some(m)
}
