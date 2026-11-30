//! Shape constructors with Manim's geometry and default style (white stroke of width 4,
//! no fill). Set colours afterwards: `rectangle(2.0, 1.0).set_stroke(ASSET, 2.5, 1.0)`.

use std::f64::consts::{FRAC_PI_2, TAU};

use crate::color::{Color, WHITE};
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Kind, Mob, Style};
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

/// A path from explicit cubic subpaths.
pub fn path(path: Path) -> Mob {
    shape(path)
}

/// A rectangle centred on the origin. Its corners run UR, UL, DL, DR, as in Manim.
pub fn rectangle(width: f64, height: f64) -> Mob {
    let (w, h) = (width / 2.0, height / 2.0);
    polygon(&[[w, h], [-w, h], [-w, -h], [w, -h]]).named("Rectangle")
}

/// Cubic curves of a circular arc (at most a quarter turn per curve).
fn arc_curves(centre: P, radius: f64, start: f64, angle: f64) -> (P, Vec<[P; 3]>) {
    let pieces = ((angle.abs() / FRAC_PI_2).ceil() as usize).max(1);
    let step = angle / pieces as f64;
    let k = 4.0 / 3.0 * (step / 4.0).tan();
    let at = |a: f64| centre.add([radius * a.cos(), radius * a.sin()]);
    let tangent = |a: f64| [-a.sin() * radius, a.cos() * radius];
    let mut curves = Vec::with_capacity(pieces);
    for i in 0..pieces {
        let (a0, a1) = (start + step * i as f64, start + step * (i + 1) as f64);
        curves.push([at(a0).add(tangent(a0).mul(k)), at(a1).sub(tangent(a1).mul(k)), at(a1)]);
    }
    (at(start), curves)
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
        let (s, arc) = arc_curves(centre, r, a, FRAC_PI_2);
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

/// A circular arc (Manim `Arc`), counter-clockwise from `start_angle` by `angle`.
pub fn arc(radius: f64, start_angle: f64, angle: f64) -> Mob {
    let (start, curves) = arc_curves([0.0, 0.0], radius, start_angle, angle);
    shape(Path::single(Subpath { start, curves, closed: false })).named("Arc")
}

/// A circle of `radius` centred on the origin, starting at angle 0.
pub fn circle(radius: f64) -> Mob {
    let (start, curves) = arc_curves([0.0, 0.0], radius, 0.0, TAU);
    shape(Path::single(Subpath { start, curves, closed: true })).named("Circle")
}

/// A filled dot (Manim `Dot`: radius 0.08, no stroke).
pub fn dot(point: P, radius: f64, color: Color) -> Mob {
    circle(radius).move_to(point).set_fill(color, 1.0).set_stroke(color, 0.0, 1.0).named("Dot")
}

/// An open smooth curve through `points` (Manim `set_points_smoothly`): cubic pieces
/// with continuous first and second derivatives and natural ends.
pub fn smooth_curve(points: &[P]) -> Mob {
    let n = points.len().saturating_sub(1);
    if n < 2 {
        return polyline(points);
    }
    // Thomas algorithm for the first handles `a`; the second handles follow.
    let mut lower = vec![1.0; n];
    let mut diag = vec![4.0; n];
    let mut upper = vec![1.0; n];
    let mut rhs: Vec<P> = (0..n).map(|i| points[i].mul(4.0).add(points[i + 1].mul(2.0))).collect();
    diag[0] = 2.0;
    rhs[0] = points[0].add(points[1].mul(2.0));
    lower[n - 1] = 2.0;
    diag[n - 1] = 7.0;
    upper[n - 1] = 0.0;
    rhs[n - 1] = points[n - 1].mul(8.0).add(points[n]);
    for i in 1..n {
        let m = lower[i] / diag[i - 1];
        diag[i] -= m * upper[i - 1];
        rhs[i] = rhs[i].sub(rhs[i - 1].mul(m));
    }
    let mut a = vec![[0.0, 0.0]; n];
    a[n - 1] = rhs[n - 1].mul(1.0 / diag[n - 1]);
    for i in (0..n - 1).rev() {
        a[i] = rhs[i].sub(a[i + 1].mul(upper[i])).mul(1.0 / diag[i]);
    }
    let curves = (0..n)
        .map(|i| {
            let b = if i + 1 < n {
                points[i + 1].mul(2.0).sub(a[i + 1])
            } else {
                a[n - 1].add(points[n]).mul(0.5)
            };
            [a[i], b, points[i + 1]]
        })
        .collect();
    shape(Path::single(Subpath { start: points[0], curves, closed: false }))
}

/// A straight line from `start` to `end`.
pub fn line(start: P, end: P) -> Mob {
    shape(Path::polyline(&[start, end], false)).named("Line")
}

/// A cubic Bézier curve from `start` to `end` with handles `h1` and `h2` (Manim
/// `CubicBezier`). Extend it with more points with [`curve_through`].
pub fn cubic_bezier(start: P, h1: P, h2: P, end: P) -> Mob {
    shape(Path::single(Subpath { start, curves: vec![[h1, h2, end]], closed: false }))
        .named("CubicBezier")
}

/// A cubic Bézier curve followed by straight pieces through `points` (Manim's
/// `add_line_to` after a curve).
pub fn curve_through(start: P, h1: P, h2: P, end: P, points: &[P]) -> Mob {
    let mut curves = vec![[h1, h2, end]];
    let mut last = end;
    for p in points {
        curves.push(straight(last, *p));
        last = *p;
    }
    shape(Path::single(Subpath { start, curves, closed: false }))
}

/// `mobject` cut into `num_dashes` dashes of equal length (Manim `DashedVMobject` with
/// `dashed_ratio=0.5`). The dashes are the children of a new group and keep the stroke
/// of `mobject`.
pub fn dashed(mobject: &Mob, num_dashes: usize) -> Mob {
    let ratio = 0.5;
    let n = num_dashes.max(1);
    let style = mobject.style();
    let mut whole = Path::default();
    for m in mobject.family_with_points() {
        whole.subpaths.extend(m.node().path.subpaths.clone());
    }
    let void = if whole.is_closed() {
        (1.0 - ratio) / n as f64
    } else if n == 1 {
        1.0 - ratio
    } else {
        (1.0 - ratio) / (n - 1) as f64
    };
    let dash = ratio / n as f64;
    let dashes = (0..n).map(|i| {
        let a = i as f64 * (dash + void);
        let d = shape(whole.subcurve(a, a + dash));
        d.node_mut().style = Style { fill_opacity: 0.0, ..style };
        d
    });
    let g = Mob::group(dashes).named("DashedVMobject");
    g.node_mut().style = Style { fill_opacity: 0.0, ..style };
    g
}

/// A dashed straight line.
pub fn dashed_line(start: P, end: P, num_dashes: usize) -> Mob {
    dashed(&line(start, end), num_dashes)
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
    let mid = s.add(e).mul(0.5);
    let back = tip.rotate_about(std::f64::consts::PI, mid);
    a.add(&back);
    a.named("DoubleArrow")
}

/// Manim `Vector(direction)`: an arrow from the origin, without gaps.
pub fn vector(direction: P, o: ArrowOpts) -> Mob {
    arrow([0.0, 0.0], direction, ArrowOpts { buff: 0.0, ..o }).named("Vector")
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
        .mark_dim_ok()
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
    let (o0, mut curves) = arc_curves([0.0, 0.0], outer, start_angle, angle);
    let (i0, inner_curves) = arc_curves([0.0, 0.0], inner, start_angle + angle, -angle);
    curves.push(straight(curves.last().unwrap()[2], i0));
    curves.extend(inner_curves);
    curves.push(straight(curves.last().unwrap()[2], o0));
    shape(Path::single(Subpath { start: o0, curves, closed: true }))
        .set_fill(WHITE, 1.0)
        .set_stroke(WHITE, 0.0, 1.0)
        .named("AnnularSector")
}

/// Manim `Brace(mob, direction)` for `DOWN`, `UP`, `LEFT` or `RIGHT`: a filled curly
/// brace 0.2 from `mob`, as long as the side it faces.
pub fn brace(mob: &Mob, direction: P) -> Mob {
    let vertical = direction[0] != 0.0;
    let half = if vertical { mob.height() } else { mob.width() } / 2.0;
    let (h, t): (f64, f64) = (0.22, 0.04);
    let r = (h / 1.5).min(half / 2.0);
    let ease = |x: f64| x * x * (3.0 - 2.0 * x);
    // Centre line of a brace whose tip points down, from x = -half to half.
    let y = |x: f64| {
        let u = x.abs();
        if half - u < r {
            h / 2.0 + h / 2.0 * (1.0 - ease((half - u) / r))
        } else if u < r {
            h / 2.0 * ease(u / r)
        } else {
            h / 2.0
        }
    };
    let n = 48;
    let xs: Vec<f64> = (0..=n).map(|i| -half + 2.0 * half * i as f64 / n as f64).collect();
    let mut points: Vec<P> = xs.iter().map(|&x| [x, y(x) + t / 2.0]).collect();
    points.extend(xs.iter().rev().map(|&x| [x, y(x) - t / 2.0]));
    let b = polygon(&points).set_fill(WHITE, 1.0).set_stroke(WHITE, 0.0, 1.0).named("Brace");
    let angle = if direction[1] > 0.0 {
        std::f64::consts::PI
    } else if direction[0] > 0.0 {
        FRAC_PI_2
    } else if direction[0] < 0.0 {
        -FRAC_PI_2
    } else {
        0.0
    };
    b.rotate_about(angle, [0.0, 0.0]);
    b.next_to_point(mob.critical(direction), direction, 0.2)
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
    fn dashes_cover_half() {
        let d = dashed(&rectangle(2.0, 2.0), 8);
        assert_eq!(d.children().len(), 8);
    }

    #[test]
    fn smooth_curve_passes_through_points() {
        let pts: Vec<P> = (0..9).map(|i| [i as f64, (i as f64).sin()]).collect();
        let c = smooth_curve(&pts);
        assert_eq!(c.start(), pts[0]);
        assert_eq!(c.end(), pts[8]);
        assert!((ellipse(0.42, 0.1).height() - 0.1).abs() < 1e-9);
    }

    #[test]
    fn marks() {
        let r = rectangle(2.0, 1.0);
        let b = brace(&r, [0.0, -1.0]);
        assert!((b.width() - 2.0).abs() < 1e-6 && b.top() < r.bottom());
        assert!((surrounding_rectangle(&r, WHITE, 0.1).width() - 2.2).abs() < 1e-9);
        let s = annular_sector(0.0, 0.24, std::f64::consts::PI, 0.0);
        assert!((s.width() - 0.48).abs() < 1e-9);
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

/// Manim `RegularPolygon(n)`: radius 1, starting at 90° for odd `n` and 0° for even `n`.
pub fn regular_polygon(n: usize) -> Mob {
    let start = if n.is_multiple_of(2) { 0.0 } else { FRAC_PI_2 };
    polygon(&regular_vertices(n, 1.0, start)).named("RegularPolygon")
}

/// Manim `Triangle()`: an equilateral triangle of radius 1, pointing up.
pub fn triangle() -> Mob {
    regular_polygon(3).named("Triangle")
}

/// Manim `Star(n, outer_radius=...)` with its default density 2 (a perfect star),
/// starting at 90°.
pub fn star(n: usize, outer_radius: f64) -> Mob {
    let density = 2.0;
    let inner_angle = TAU / (2 * n) as f64;
    let outer_angle = TAU * density / n as f64;
    let inverse_x = 1.0 - inner_angle.tan() * ((outer_angle.cos() - 1.0) / outer_angle.sin());
    let inner_radius = outer_radius / (inner_angle.cos() * inverse_x);
    let outer = regular_vertices(n, outer_radius, FRAC_PI_2);
    let inner = regular_vertices(n, inner_radius, FRAC_PI_2 + inner_angle);
    let points: Vec<P> = outer.iter().zip(&inner).flat_map(|(a, b)| [*a, *b]).collect();
    polygon(&points).named("Star")
}

/// Manim `Line(start, end, color=color, stroke_width=width).add_tip(tip_length=tip,
/// tip_width=tip_width)`: the line shortened by the tip, with a filled triangular tip at
/// `end`. [`Mob::end`] is the tip point.
pub fn tipped_line(start: P, end: P, color: Color, width: f64, tip: f64, tip_width: f64) -> Mob {
    let d = end.sub(start);
    let full = d.norm();
    let unit = if full > 0.0 { d.mul(1.0 / full) } else { [1.0, 0.0] };
    let base = end.sub(unit.mul(tip));
    let normal = [-unit[1], unit[0]].mul(tip_width / 2.0);
    let shaft = Mob::new(Kind::Arrow, Path::polyline(&[start, base], false), Style::default());
    shaft.node_mut().style =
        Style { stroke: color, stroke_width: width, fill: color, ..Style::default() };
    let head = polygon(&[end, base.add(normal), base.sub(normal)])
        .set_fill(color, 1.0)
        .set_stroke(color, 0.0, 1.0)
        .named("ArrowTriangleFilledTip");
    shaft.add(&head);
    shaft.named("Line")
}

#[cfg(test)]
mod polygon_tests {
    use super::*;

    #[test]
    fn triangle_points_up() {
        let t = triangle();
        assert!((t.top() - 1.0).abs() < 1e-9);
        assert!((t.bottom() + 0.5).abs() < 1e-9);
    }

    #[test]
    fn hexagon_starts_at_zero() {
        let h = regular_polygon(6);
        assert!((h.right() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn star_has_ten_corners() {
        let s = star(5, 0.2);
        assert!((s.top() - 0.2).abs() < 1e-9);
        assert!(s.node().path.points().count() > 10);
    }

    #[test]
    fn tipped_line_ends_at_tip() {
        let l = tipped_line([0.0, 0.0], [2.0, 0.0], WHITE, 2.0, 0.2, 0.2);
        assert_eq!(l.end(), [2.0, 0.0]);
        assert!((l.start()[0]).abs() < 1e-9);
        assert!((l.width() - 2.0).abs() < 1e-9);
    }
}
