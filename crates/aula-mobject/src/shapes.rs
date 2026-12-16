//! Shape constructors with Manim's geometry and default style (white stroke of width 4,
//! no fill). Set colours afterwards: `rectangle(2.0, 1.0).set_stroke(ASSET, 2.5, 1.0)`.

use std::f64::consts::{FRAC_PI_2, TAU};
use std::rc::Rc;

use crate::color::{Color, WHITE};
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{ImageFile, Kind, Mob, Style};
use crate::path::{Path, Subpath, straight};

fn shape(path: Path) -> Mob {
    Mob::new(Kind::Shape, path, Style::default())
}

/// A closed polygon through `points` (Manim `Polygon`).
pub fn polygon(points: &[P]) -> Mob {
    shape(Path::polyline(points, true)).named("Polygon")
}

/// An open path of straight pieces through `points` (`set_points_as_corners`).
pub fn polyline(points: &[P]) -> Mob {
    shape(Path::polyline(points, false))
}

/// A point cloud (Manim `PMobject`): a square of side `side` centred on each point, four
/// straight curves each, with the handles at a third and two thirds. The control points of
/// square `i` are 16 to 16 + 15 (Manim `points`). The frame draws each square as Manim's
/// camera draws a point (`aula-scene`).
pub fn point_squares(points: &[P], side: f64) -> Mob {
    let h = side / 2.0;
    let mut control = Vec::with_capacity(points.len() * 16);
    for &[x, y] in points {
        let corners =
            [[x - h, y - h], [x + h, y - h], [x + h, y + h], [x - h, y + h], [x - h, y - h]];
        for w in corners.windows(2) {
            let (a, b) = (w[0], w[1]);
            control.extend([a, a.add(b.sub(a).mul(1.0 / 3.0)), a.add(b.sub(a).mul(2.0 / 3.0)), b]);
        }
    }
    let m = Mob::new(Kind::Points, Path::default(), Style::default());
    if !control.is_empty() {
        m.set_points(&control);
    }
    m
}

/// A path from explicit cubic subpaths.
pub(crate) fn path(path: Path) -> Mob {
    shape(path)
}

/// A rectangle centred on the origin. Its corners run UR, UL, DL, DR, as in Manim.
pub fn rectangle(width: f64, height: f64) -> Mob {
    let (w, h) = (width / 2.0, height / 2.0);
    polygon(&[[w, h], [-w, h], [-w, -h], [w, -h]]).named("Rectangle")
}

/// A picture of `file`, 2 units high (Manim's `ImageMobject`), centred on the origin. Its
/// corners are those of [`rectangle`]; the picture follows them.
pub fn image(file: ImageFile) -> Mob {
    let height = 2.0;
    let width = height * f64::from(file.width) / f64::from(file.height);
    let m = rectangle(width, height).named("ImageMobject");
    {
        let mut n = m.node_mut();
        n.kind = Kind::Image(Rc::new(file));
        n.style.fill_opacity = 1.0;
        n.style.stroke_width = 0.0;
    }
    m
}

/// Manim's `Arc` default: 9 anchors, so 8 cubics.
const ARC_COMPONENTS: usize = 9;

/// Cubic curves of a circular arc, built as Manim's `Arc` builds them: `num_components`
/// anchors evenly spaced on the unit circle, handles along the tangents, then scaled by
/// `radius` and moved to `centre`.
fn arc_curves(
    centre: P,
    radius: f64,
    start: f64,
    angle: f64,
    num_components: usize,
) -> (P, Vec<[P; 3]>) {
    let n = num_components.max(2);
    let step = angle / (n - 1) as f64;
    let k = 4.0 / 3.0 * (step / 4.0).tan();
    let unit = |i: usize| {
        let a = if i == n - 1 { start + angle } else { start + step * i as f64 };
        [a.cos(), a.sin()]
    };
    let place = |p: P| centre.add(p.mul(radius));
    let curves = (0..n - 1)
        .map(|i| {
            let (a0, a1) = (unit(i), unit(i + 1));
            let h1 = a0.add([-a0[1], a0[0]].mul(k));
            let h2 = a1.sub([-a1[1], a1[0]].mul(k));
            [place(h1), place(h2), place(a1)]
        })
        .collect();
    (place(unit(0)), curves)
}

/// The same curves walked backwards (Manim's `reverse_points`).
fn reversed(start: P, curves: &[[P; 3]]) -> (P, Vec<[P; 3]>) {
    let ends: Vec<P> = std::iter::once(start).chain(curves.iter().map(|c| c[2])).collect();
    let back = curves.iter().enumerate().rev().map(|(i, c)| [c[1], c[0], ends[i]]).collect();
    (*ends.last().unwrap(), back)
}

/// A rectangle with rounded corners of `radius`, centred on the origin.
pub fn rounded_rectangle(width: f64, height: f64, radius: f64) -> Mob {
    let (w, h) = (width / 2.0, height / 2.0);
    let r = radius.min(w).min(h);
    let corners = [
        ([w - r, h - r], 0.0),
        ([-w + r, h - r], FRAC_PI_2),
        ([-w + r, -h + r], 2.0 * FRAC_PI_2),
        ([w - r, -h + r], 3.0 * FRAC_PI_2),
    ];
    let mut start = None;
    let mut curves: Vec<[P; 3]> = Vec::new();
    let mut last: Option<P> = None;
    for (centre, a) in corners {
        let (s, arc) = arc_curves(centre, r, a, FRAC_PI_2, 2);
        if let Some(l) = last {
            curves.push(straight(l, s));
        } else {
            start = Some(s);
        }
        last = Some(arc.last().unwrap()[2]);
        curves.extend(arc);
    }
    let s0 = start.unwrap();
    curves.push(straight(last.unwrap(), s0));
    shape(Path::single(Subpath { start: s0, curves, closed: true })).named("RoundedRectangle")
}

/// A circular arc (Manim `Arc`), counter-clockwise from `start_angle` by `angle`, of
/// `num_components - 1` cubics.
pub fn arc(radius: f64, start_angle: f64, angle: f64, num_components: usize) -> Mob {
    let (start, curves) = arc_curves([0.0, 0.0], radius, start_angle, angle, num_components);
    shape(Path::single(Subpath { start, curves, closed: false })).named("Arc")
}

/// A circle of `radius` centred on the origin, starting at angle 0 (Manim `Circle`: 8 cubics).
pub fn circle(radius: f64) -> Mob {
    let (start, curves) = arc_curves([0.0, 0.0], radius, 0.0, TAU, ARC_COMPONENTS);
    shape(Path::single(Subpath { start, curves, closed: true })).named("Circle")
}

/// A filled dot (Manim `Dot`: radius 0.08, no stroke).
pub fn dot(point: P, radius: f64, color: Color) -> Mob {
    circle(radius).move_to(point).set_fill(color, 1.0).set_stroke(color, 0.0, 1.0).named("Dot")
}

/// A straight line from `start` to `end`.
pub fn line(start: P, end: P) -> Mob {
    shape(Path::polyline(&[start, end], false)).named("Line")
}

/// Manim `Line(start, end, buff, path_arc)`: with `path_arc`, an arc of that angle from
/// `start` to `end` (Manim's `ArcBetweenPoints`); `buff` then cuts that length from both
/// ends, unless the line is shorter than two `buff`s.
pub fn line_with(start: P, end: P, buff: f64, path_arc: f64) -> Mob {
    let m = if path_arc == 0.0 {
        line(start, end)
    } else {
        arc(1.0, 0.0, path_arc, ARC_COMPONENTS).put_start_and_end_on(start, end).named("Line")
    };
    if buff > 0.0 {
        let chord = end.sub(start).norm();
        let length = if path_arc == 0.0 {
            chord
        } else {
            // The arc of a chord `chord` that turns by `path_arc`.
            chord / (2.0 * (path_arc / 2.0).sin().abs()) * path_arc.abs()
        };
        if length >= 2.0 * buff {
            let k = buff / length;
            let p = m.node().path.partial(k, 1.0 - k);
            m.node_mut().path = p;
        }
    }
    m
}

/// A cubic Bézier curve from `start` to `end` with handles `h1` and `h2` (Manim
/// `CubicBezier`).
pub fn cubic_bezier(start: P, h1: P, h2: P, end: P) -> Mob {
    shape(Path::single(Subpath { start, curves: vec![[h1, h2, end]], closed: false }))
        .named("CubicBezier")
}

/// Manim's `DashedVMobject` with its defaults: 15 dashes, half of the length drawn.
pub fn dashed(mobject: &Mob, num_dashes: usize) -> Mob {
    dashed_pattern(mobject, num_dashes, 0.5, 0.0, true)
}

/// Manim's `DashedVMobject`: `num_dashes` dashes that cover `ratio` of the path, moved
/// along it by `offset` periods. With `equal_lengths`, the proportions are of the arc
/// length, else of the curve count. An open path starts and ends with a dash.
pub fn dashed_pattern(
    mobject: &Mob,
    num_dashes: usize,
    ratio: f64,
    offset: f64,
    equal_lengths: bool,
) -> Mob {
    let style = mobject.style();
    let mut whole = Path::default();
    for m in mobject.family_with_points() {
        whole.subpaths.extend(m.node().path.subpaths.clone());
    }
    let closed = whole.is_closed();
    let piece =
        |a: f64, b: f64| if equal_lengths { whole.subcurve(a, b) } else { whole.partial(a, b) };
    let mut spans: Vec<(f64, f64)> = vec![];
    let n = num_dashes;
    if n > 0 {
        let dash = ratio / n as f64;
        let void = if closed {
            (1.0 - ratio) / n as f64
        } else if n == 1 {
            1.0 - ratio
        } else {
            (1.0 - ratio) / (n - 1) as f64
        };
        let period = dash + void;
        let phase = offset.rem_euclid(1.0) * period;
        let pattern = if closed { 1.0 } else { 1.0 + void };
        let mut starts: Vec<f64> =
            (0..n).map(|i| (i as f64 * period + phase).rem_euclid(pattern)).collect();
        let mut ends: Vec<f64> =
            (0..n).map(|i| (i as f64 * period + dash + phase).rem_euclid(pattern)).collect();
        if !closed {
            let last = n - 1;
            if ends[last] > 1.0 && starts[last] > 1.0 {
                starts.pop();
                ends.pop();
            } else if ends[last] < dash {
                if starts[last] < 1.0 {
                    starts.push(0.0);
                    ends.push(ends[last]);
                    ends[last] = 1.0;
                } else {
                    starts[last] = 0.0;
                }
            } else if starts[last] > 1.0 - dash {
                ends[last] = 1.0;
            }
        }
        spans = starts.into_iter().zip(ends).collect();
    }
    let dashes = spans.into_iter().map(|(a, b)| {
        let path = if b < a {
            let mut p = piece(a, 1.0);
            p.subpaths.extend(piece(0.0, b).subpaths);
            p
        } else {
            piece(a, b)
        };
        let d = shape(path);
        d.node_mut().style = Style { fill_opacity: 0.0, ..style };
        d
    });
    let g = Mob::group(dashes).named("DashedVMobject");
    g.node_mut().style = Style { fill_opacity: 0.0, ..style };
    g
}

/// Options of [`arrow`], with Manim's `Arrow` defaults.
#[derive(Clone, Copy, Debug)]
pub struct ArrowOpts {
    /// Colour of the shaft and the tip.
    pub color: Color,
    /// Stroke width of the shaft.
    pub stroke_width: f64,
    /// Gap left at both ends.
    pub buff: f64,
    /// Tip length.
    pub tip_length: f64,
    /// The tip is at most this share of the arrow length.
    pub max_tip_length_to_length_ratio: f64,
    /// The stroke width is at most this times the arrow length.
    pub max_stroke_width_to_length_ratio: f64,
}

impl Default for ArrowOpts {
    fn default() -> Self {
        ArrowOpts {
            color: WHITE,
            stroke_width: 6.0,
            buff: 0.25,
            tip_length: 0.35,
            max_tip_length_to_length_ratio: 0.25,
            max_stroke_width_to_length_ratio: 5.0,
        }
    }
}

/// An arrow from `start` to `end` (Manim `Arrow`): a shaft and a filled triangular tip
/// child. [`Mob::start`] is the tail and [`Mob::end`] the tip point.
pub fn arrow(start: P, end: P, o: ArrowOpts) -> Mob {
    let d = end.sub(start);
    let full = d.norm();
    let unit = if full > 0.0 { d.mul(1.0 / full) } else { [1.0, 0.0] };
    let (a, b) = (start.add(unit.mul(o.buff)), end.sub(unit.mul(o.buff)));
    let length = b.sub(a).norm();
    let tip = o.tip_length.min(o.max_tip_length_to_length_ratio * length);
    let width = o.stroke_width.min(o.max_stroke_width_to_length_ratio * length);
    let base = b.sub(unit.mul(tip));
    let normal = [-unit[1], unit[0]].mul(tip / 2.0);
    let shaft = Mob::new(Kind::Arrow, Path::polyline(&[a, base], false), Style::default());
    shaft.node_mut().style =
        Style { stroke: o.color, stroke_width: width, fill: o.color, ..Style::default() };
    let head = polygon(&[b, base.add(normal), base.sub(normal)])
        .set_fill(o.color, 1.0)
        .set_stroke(o.color, 0.0, 1.0)
        .named("ArrowTriangleFilledTip");
    shaft.add(&head);
    shaft
}

impl Mob {
    /// Manim `TipableVMobject.add_tip(tip_length, tip_width, at_start)`: a filled triangle
    /// tip in the stroke colour, pointing along the last (or first) curve, and the path
    /// rescaled so that it ends at the tip's base. A tip at the end makes the node an arrow
    /// ([`Kind::Arrow`]), or an axis for a number line ([`Kind::Axis`]): the tip is its first
    /// child. False for a node without its own path.
    pub fn add_tip(&self, tip_length: f64, tip_width: f64, at_start: bool) -> bool {
        let tuples = self.bezier_tuples();
        let (Some(first), Some(last)) = (tuples.first(), tuples.last()) else { return false };
        let (anchor, inward) = if at_start {
            (
                first[0],
                [first[1], first[2], first[3]].into_iter().find(|p| p.sub(first[0]).norm() > 1e-9),
            )
        } else {
            (
                last[3],
                [last[2], last[1], last[0]].into_iter().find(|p| p.sub(last[3]).norm() > 1e-9),
            )
        };
        let Some(inward) = inward else { return false };
        let unit = anchor.sub(inward).mul(1.0 / anchor.sub(inward).norm());
        let base = anchor.sub(unit.mul(tip_length));
        let normal = [-unit[1], unit[0]].mul(tip_width / 2.0);
        let color = self.style().stroke;
        let tip = polygon(&[anchor, base.add(normal), base.sub(normal)])
            .set_fill(color, 1.0)
            .set_stroke(color, 0.0, 1.0)
            .named("ArrowTriangleFilledTip");
        let (start, end) = (self.start(), self.node().path.last_point().unwrap_or(anchor));
        if start.sub(end).norm() > 1e-12 {
            if at_start {
                self.put_start_and_end_on(base, end);
            } else {
                self.put_start_and_end_on(start, base);
            }
        }
        let mut n = self.node_mut();
        if at_start {
            n.children_mut().push(tip);
        } else {
            n.children_mut().insert(0, tip);
            // A number line with a tip is an axis: its numbers sit on it by design.
            n.kind = if n.name == "NumberLine" { Kind::Axis } else { Kind::Arrow };
        }
        true
    }
}

/// Manim `DoubleArrow(start, end)`: an [`arrow`] with a second tip at the start.
pub fn double_arrow(start: P, end: P, o: ArrowOpts) -> Mob {
    let a = arrow(start, end, o);
    let tip = a.child(0).copy();
    let (s, e) = (a.start(), a.end());
    // The shaft ends at the tip's base; it leaves the same room for the second tip.
    let base = a.node().path.last_point().unwrap_or(e);
    let unit = e.sub(s).mul(1.0 / e.sub(s).norm().max(1e-9));
    let shaft_start = s.add(unit.mul(e.sub(base).norm()));
    a.node_mut().path = Path::polyline(&[shaft_start, base], false);
    // Manim's `Arrow.scale` sets the width again, from the shaft between the two tips.
    let shaft = base.sub(shaft_start).norm();
    let width = o.stroke_width.min(o.max_stroke_width_to_length_ratio * shaft);
    a.node_mut().style.stroke_width = width;
    let mid = s.add(e).mul(0.5);
    let back = tip.rotate_about(std::f64::consts::PI, mid);
    a.add(&back);
    a.named("DoubleArrow")
}

/// Manim `Ellipse(width, height)`, centred on the origin.
pub fn ellipse(width: f64, height: f64) -> Mob {
    circle(1.0).apply_points(|p| [p[0] * width / 2.0, p[1] * height / 2.0]).named("Ellipse")
}

/// Manim `BackgroundRectangle(mob, color, fill_opacity, buff)`: a filled box behind
/// `mob`, no outline.
pub fn background_rectangle(mob: &Mob, color: Color, fill_opacity: f64, buff: f64) -> Mob {
    rectangle(mob.width() + 2.0 * buff, mob.height() + 2.0 * buff)
        .move_to_mob(mob)
        .set_fill(color, fill_opacity)
        .set_stroke(color, 0.0, 0.0)
        .named("BackgroundRectangle")
}

/// A square of `side` centred on the origin (Manim `Square`).
pub fn square(side: f64) -> Mob {
    rectangle(side, side).named("Square")
}

/// Manim `SurroundingRectangle(mob, color, buff)`: a box `buff` outside `mob`.
pub fn surrounding_rectangle(mob: &Mob, color: Color, buff: f64) -> Mob {
    rectangle(mob.width() + 2.0 * buff, mob.height() + 2.0 * buff)
        .move_to_mob(mob)
        .set_stroke(color, 4.0, 1.0)
        .named("SurroundingRectangle")
}

/// Manim `AnnularSector(inner_radius, outer_radius, angle, start_angle)`: a filled ring
/// piece centred on the origin (white fill, no stroke, as in Manim).
pub fn annular_sector(inner: f64, outer: f64, angle: f64, start_angle: f64) -> Mob {
    let (i0, mut curves) = arc_curves([0.0, 0.0], inner, start_angle, angle, ARC_COMPONENTS);
    let (o0, outer_curves) = arc_curves([0.0, 0.0], outer, start_angle, angle, ARC_COMPONENTS);
    let (o1, outer_back) = reversed(o0, &outer_curves);
    curves.push(straight(curves.last().unwrap()[2], o1));
    curves.extend(outer_back);
    curves.push(straight(curves.last().unwrap()[2], i0));
    shape(Path::single(Subpath { start: i0, curves, closed: true }))
        .set_fill(WHITE, 1.0)
        .set_stroke(WHITE, 0.0, 1.0)
        .named("AnnularSector")
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn rectangle_bounds() {
        let r = rectangle(3.0, 2.0);
        assert_eq!((r.width(), r.height()), (3.0, 2.0));
        assert!(r.is_closed());
    }

    #[test]
    fn arrow_ends() {
        let a = arrow([0.0, 0.0], [4.0, 0.0], ArrowOpts { buff: 0.1, ..Default::default() });
        assert!((a.start()[0] - 0.1).abs() < 1e-9);
        assert!((a.end()[0] - 3.9).abs() < 1e-9);
    }

    #[test]
    fn polygon_always_closes() {
        // Manim CE 0.22.1: Polygon(a, b, c, a) has 4 cubics (16 points), the last of length
        // zero. A zero vector's tip has 3 cubics at the origin.
        let p = polygon(&[[-1.0, 0.0], [1.0, 0.0], [0.0, 1.0], [-1.0, 0.0]]);
        assert_eq!(p.node().path.subpaths[0].curves.len(), 4);
        let zero = arrow([0.0, 0.0], [0.0, 0.0], ArrowOpts { buff: 0.0, ..Default::default() });
        assert_eq!(zero.children()[0].node().path.subpaths[0].curves.len(), 3);
    }

    #[test]
    fn dashes_cover_half() {
        let d = dashed(&rectangle(2.0, 2.0), 8);
        assert_eq!(d.children().len(), 8);
    }

    #[test]
    fn add_tip_makes_an_arrow() {
        let l = line([0.0, 0.0], [2.0, 0.0]);
        assert!(l.add_tip(0.35, 0.35, false));
        assert!(l.is_arrow());
        assert_eq!(l.end(), [2.0, 0.0]);
        assert!((l.node().path.last_point().unwrap()[0] - 1.65).abs() < 1e-9);
        assert!(!Mob::group([]).add_tip(0.35, 0.35, false));
    }

    #[test]
    fn marks() {
        let r = rectangle(2.0, 1.0);
        assert!((surrounding_rectangle(&r, WHITE, 0.1).width() - 2.2).abs() < 1e-9);
        let s = annular_sector(0.0, 0.24, std::f64::consts::PI, 0.0);
        assert!((s.width() - 0.48).abs() < 1e-9);
    }

    #[test]
    fn line_buff_and_path_arc() {
        let l = line_with([-2.0, 0.0], [2.0, 0.0], 0.5, 0.0);
        assert!((l.start()[0] + 1.5).abs() < 1e-9 && (l.end()[0] - 1.5).abs() < 1e-9);
        // Half a turn: a half circle of radius 2 above the chord (counter-clockwise).
        let a = line_with([2.0, 0.0], [-2.0, 0.0], 0.0, std::f64::consts::PI);
        assert!((a.top() - 2.0).abs() < 1e-3 && a.bottom().abs() < 1e-9, "{:?}", a.bounds());
        assert!((a.start()[0] - 2.0).abs() < 1e-9 && (a.end()[0] + 2.0).abs() < 1e-9);
        // The buff is measured along the arc: a quarter of it is cut from each end.
        let b =
            line_with([2.0, 0.0], [-2.0, 0.0], std::f64::consts::PI / 2.0, std::f64::consts::PI);
        let s = b.start();
        assert!((s[0] - 2f64.sqrt()).abs() < 1e-6 && (s[1] - 2f64.sqrt()).abs() < 1e-6, "{s:?}");
        // Too short for its buff: the line stays whole.
        assert_eq!(line_with([0.0, 0.0], [0.5, 0.0], 0.5, 0.0).end(), [0.5, 0.0]);
    }
}

/// Manim's `regular_vertices`: `n` points on a circle of `radius` from `start_angle`.
fn regular_vertices(n: usize, radius: f64, start_angle: f64) -> Vec<P> {
    (0..n)
        .map(|k| {
            let a = start_angle + TAU * k as f64 / n as f64;
            [radius * a.cos(), radius * a.sin()]
        })
        .collect()
}

/// Closed polygons, one for each list of vertices, as one shape of a subpath each (Manim
/// `Polygram`).
pub fn polygram(groups: &[Vec<P>]) -> Mob {
    let subpaths = groups.iter().filter(|g| !g.is_empty()).map(|g| Subpath::polyline(g, true));
    shape(Path { subpaths: subpaths.collect() }).named("Polygram")
}

/// Manim's default start angle of a regular polygon: 0° for an even `n`, 90° for an odd one.
fn start_of(n: usize, start_angle: Option<f64>) -> f64 {
    start_angle.unwrap_or(if n.is_multiple_of(2) { 0.0 } else { FRAC_PI_2 })
}

/// Manim `RegularPolygon(n, radius, start_angle)`: `start_angle` defaults to 90° for an odd `n`
/// and 0° for an even `n`.
pub fn regular_polygon(n: usize, radius: f64, start_angle: Option<f64>) -> Mob {
    polygon(&regular_vertices(n, radius, start_of(n, start_angle))).named("RegularPolygon")
}

/// Manim `Triangle(radius, start_angle)`: an equilateral triangle, pointing up by default.
pub fn triangle(radius: f64, start_angle: Option<f64>) -> Mob {
    regular_polygon(3, radius, start_angle).named("Triangle")
}

/// Manim `Star(n, outer_radius, inner_radius, density, start_angle)`. With no `inner_radius`,
/// `density` sets it so that the sides lie on the lines of the star polygon {n/density}
/// (density 2 for `n` 5 is a pentagram's): a density that is not above 0 and below `n / 2` is
/// an error then.
pub fn star(
    n: usize,
    outer_radius: f64,
    inner_radius: Option<f64>,
    density: f64,
    start_angle: f64,
) -> Result<Mob, String> {
    let inner_angle = TAU / (2 * n) as f64;
    let inner_radius = match inner_radius {
        Some(r) => r,
        None => {
            if density <= 0.0 || density >= n as f64 / 2.0 {
                return Err(format!("density {density} does not fit {n} points"));
            }
            let outer_angle = TAU * density / n as f64;
            let inverse_x =
                1.0 - inner_angle.tan() * ((outer_angle.cos() - 1.0) / outer_angle.sin());
            outer_radius / (inner_angle.cos() * inverse_x)
        }
    };
    let outer = regular_vertices(n, outer_radius, start_angle);
    let inner = regular_vertices(n, inner_radius, start_angle + inner_angle);
    let points: Vec<P> = outer.iter().zip(&inner).flat_map(|(a, b)| [*a, *b]).collect();
    Ok(polygon(&points).named("Star"))
}

#[cfg(test)]
mod polygon_tests {
    use super::*;

    #[test]
    fn triangle_points_up() {
        let t = triangle(1.0, None);
        assert!((t.top() - 1.0).abs() < 1e-9);
        assert!((t.bottom() + 0.5).abs() < 1e-9);
    }

    #[test]
    fn hexagon_starts_at_zero() {
        let h = regular_polygon(6, 1.0, None);
        assert!((h.right() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn radius_and_start_angle() {
        let h = regular_polygon(4, 2.0, Some(FRAC_PI_2 / 2.0));
        let first = h.node().path.first_point().unwrap();
        assert!((first[0] - 2f64.sqrt()).abs() < 1e-9 && (first[1] - 2f64.sqrt()).abs() < 1e-9);
        let t = triangle(2.0, Some(0.0));
        assert!((t.right() - 2.0).abs() < 1e-9);
        // A square has 4 sides and the side back to the first vertex, of no length.
        assert_eq!(regular_polygon(4, 1.0, None).node().path.tuples().len(), 4);
    }

    #[test]
    fn density_and_inner_radius() {
        let pentagram = star(5, 1.0, None, 2.0, FRAC_PI_2).unwrap();
        let points: Vec<P> = pentagram.node().path.points().collect();
        // The inner radius of a pentagram is 1/φ² of the outer one.
        let inner = points[3];
        let expected = 0.381_966_011_250_105_1;
        assert!((inner.norm() - expected).abs() < 1e-9, "{inner:?}");
        let fat = star(5, 1.0, None, 1.0, FRAC_PI_2).unwrap();
        assert!(fat.node().path.points().nth(3).unwrap().norm() > expected);
        let given = star(6, 1.0, Some(0.5), 9.0, 0.0).unwrap();
        assert!((given.node().path.points().nth(3).unwrap().norm() - 0.5).abs() < 1e-9);
        assert!(star(5, 1.0, None, 3.0, 0.0).unwrap_err().contains("density 3"));
    }

    #[test]
    fn polygram_has_a_subpath_for_each_group() {
        let g = polygram(&[
            vec![[0.0, 0.0], [1.0, 0.0], [0.0, 1.0]],
            vec![[2.0, 2.0], [3.0, 2.0], [2.0, 3.0]],
        ]);
        assert_eq!(g.node().path.subpaths.len(), 2);
        assert!(g.node().path.subpaths.iter().all(|s| s.closed));
    }

    #[test]
    fn star_has_ten_corners() {
        let s = star(5, 0.2, None, 2.0, FRAC_PI_2).unwrap();
        assert!((s.top() - 0.2).abs() < 1e-9);
        assert!(s.node().path.points().count() > 10);
    }
}
