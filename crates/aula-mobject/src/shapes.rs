//! Shape constructors with Manim's geometry and default style (white stroke of width 4,
//! no fill). Set colours afterwards: `rectangle(2.0, 1.0).set_stroke(ASSET, 2.5, 1.0)`.

use std::f64::consts::{FRAC_PI_2, PI, TAU};
use std::rc::Rc;

use crate::color::{Color, WHITE};
use crate::defaults::{DEFAULT_ARROW_TIP_LENGTH, DEFAULT_STROKE_WIDTH, MED_SMALL_BUFF};
use crate::geometry::{P, Vec2Ext, arc_geometry, is_closed, js_number, line_intersection, sign};
use crate::limits::{Breach, Count, curve_count};
use crate::mobject::{ImageFile, Kind, Mob, Style};
use crate::path::{Path, Subpath, path_length, straight};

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
pub const ARC_COMPONENTS: Count = Count::fixed::<9>();

/// Cubic curves of a circular arc, built as Manim's `Arc` builds them: `num_components`
/// anchors evenly spaced on the unit circle, handles along the tangents, then scaled by
/// `radius` and moved to `centre`.
fn arc_curves(
    centre: P,
    radius: f64,
    start: f64,
    angle: f64,
    num_components: Count,
) -> (P, Vec<[P; 3]>) {
    let n = num_components.get().max(2);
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
    shape(rounded_path(width, height, radius)).named("RoundedRectangle")
}

/// The outline of [`rounded_rectangle`].
pub fn rounded_path(width: f64, height: f64, radius: f64) -> Path {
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
        let (s, arc) = arc_curves(centre, r, a, FRAC_PI_2, Count::fixed::<2>());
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
    Path::single(Subpath { start: s0, curves, closed: true })
}

/// A circular arc (Manim `Arc`), counter-clockwise from `start_angle` by `angle`, of
/// `num_components - 1` cubics.
pub fn arc(radius: f64, start_angle: f64, angle: f64, num_components: Count) -> Mob {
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

/// Manim's `DashedVMobject`: `num_dashes` dashes that cover `ratio` of the path, moved
/// along it by `offset` periods. With `equal_lengths`, the proportions are of the arc
/// length, else of the curve count. An open path starts and ends with a dash.
pub fn dashed_pattern(
    mobject: &Mob,
    num_dashes: Count,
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
    let n = num_dashes.get();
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
            color: crate::color::ink(),
            stroke_width: 6.0,
            buff: MED_SMALL_BUFF,
            tip_length: DEFAULT_ARROW_TIP_LENGTH,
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
    /// (`Kind::Arrow`), or an axis for a number line (`Kind::Axis`): the tip is its first
    /// child. False for a node without its own path.
    pub fn add_tip(&self, tip_length: f64, tip_width: f64, at_start: bool) -> bool {
        crate::looping::reshapes(self);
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
        if at_start {
            self.add(&tip);
        } else {
            let mut children = self.children();
            children.insert(0, tip);
            self.set_children(children);
            let mut n = self.node_mut();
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

/// Manim `BackgroundRectangle(*mobs, color, fill_opacity, buff, corner_radius)`: a filled box behind
/// `mobs`, no outline.
pub fn background_rectangle(
    mobs: &[Mob],
    color: Color,
    fill_opacity: f64,
    buff: P,
    corner_radius: f64,
) -> Mob {
    box_around(mobs, buff, corner_radius)
        .set_fill(color, fill_opacity)
        .set_stroke(color, 0.0, 0.0)
        .named("BackgroundRectangle")
}

/// A square of `side` centred on the origin (Manim `Square`).
pub fn square(side: f64) -> Mob {
    rectangle(side, side).named("Square")
}

/// Manim `SurroundingRectangle(*mobs, color, buff, corner_radius)`: a box `buff` outside `mobs`.
pub fn surrounding_rectangle(mobs: &[Mob], color: Color, buff: P, corner_radius: f64) -> Mob {
    box_around(mobs, buff, corner_radius)
        .set_stroke(color, DEFAULT_STROKE_WIDTH, 1.0)
        .named("SurroundingRectangle")
}

/// A box around `mobs`, `buff` out, with corners of `corner_radius`.
fn box_around(mobs: &[Mob], buff: P, corner_radius: f64) -> Mob {
    let mut bounds = mobs.iter().filter_map(Mob::bounds);
    let (lo, hi) = match bounds.next() {
        None => ([0.0, 0.0], [0.0, 0.0]),
        Some(first) => bounds.fold(first, |(lo, hi), (b_lo, b_hi)| {
            ([lo[0].min(b_lo[0]), lo[1].min(b_lo[1])], [hi[0].max(b_hi[0]), hi[1].max(b_hi[1])])
        }),
    };
    let (w, h) = (hi[0] - lo[0] + 2.0 * buff[0], hi[1] - lo[1] + 2.0 * buff[1]);
    if corner_radius > 0.0 { rounded_rectangle(w, h, corner_radius) } else { rectangle(w, h) }
        .move_to(lo.lerp(hi, 0.5))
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

/// The style options of a shape (Manim's VMobject keyword arguments).
#[derive(Clone, Copy, Debug, Default)]
pub struct StyleArgs {
    /// Fill and stroke colour together (Manim `color`).
    pub color: Option<Color>,
    /// Fill colour (Manim `fill_color`).
    pub fill_color: Option<Color>,
    /// Fill opacity (Manim `fill_opacity`).
    pub fill_opacity: Option<f64>,
    /// Stroke colour (Manim `stroke_color`).
    pub stroke_color: Option<Color>,
    /// Stroke width (Manim `stroke_width`).
    pub stroke_width: Option<f64>,
    /// Stroke opacity (Manim `stroke_opacity`).
    pub stroke_opacity: Option<f64>,
}

impl StyleArgs {
    /// Applies the style options in Manim's order: `color`, `fill` and `stroke`.
    pub(crate) fn apply(&self, m: &Mob) -> Mob {
        if let Some(c) = self.color {
            m.restyle(true, |s| {
                s.fill = c;
                s.stroke = c;
            });
        }
        m.restyle(true, |s| {
            if let Some(c) = self.fill_color {
                s.fill = c;
            }
            if let Some(o) = self.fill_opacity {
                s.fill_opacity = o;
            }
        });
        m.restyle(true, |s| {
            if let Some(c) = self.stroke_color {
                s.stroke = c;
            }
            if let Some(w) = self.stroke_width {
                s.stroke_width = w;
            }
            if let Some(o) = self.stroke_opacity {
                s.stroke_opacity = o;
            }
        });
        m.clone()
    }
}

fn dot_product(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

fn cross(a: P, b: P) -> f64 {
    a[0] * b[1] - a[1] * b[0]
}

fn normalize(v: P) -> P {
    let n = v.norm();
    if n > 0.0 { v.mul(1.0 / n) } else { [0.0, 0.0] }
}

fn unit_vector(m: &Mob) -> P {
    let v = m.end().sub(m.start());
    let n = v.norm();
    if n == 0.0 { [0.0, 0.0] } else { v.mul(1.0 / n) }
}

fn push_straight(out: &mut Vec<P>, a: P, b: P) {
    out.push(a);
    out.extend_from_slice(&straight(a, b));
}

fn corners_points(vertices: &[P]) -> Vec<P> {
    let mut out = Vec::new();
    for w in vertices.windows(2) {
        push_straight(&mut out, w[0], w[1]);
    }
    out
}

fn path_from_points(points: &[P]) -> Mob {
    let m = shape(Path::default());
    if !points.is_empty() {
        let _ = m.set_points(points);
    }
    m
}

/// Manim `put_start_and_end_on`: scales, turns and moves the mobject so its points `from` (its start and its end) go
/// to `start` and `end`.
pub fn put_ends_on(m: &Mob, (s0, e0): (P, P), (start, end): (P, P)) -> Mob {
    let (v0, v1) = (e0.sub(s0), end.sub(start));
    if v0[0] == 0.0 && v0[1] == 0.0 {
        return m.shift(start.sub(s0));
    }
    let k = v1.norm() / v0.norm();
    let angle = v1[1].atan2(v1[0]) - v0[1].atan2(v0[0]);
    m.scale_about(k, s0).rotate_about(angle, s0).shift(start.sub(s0))
}

fn arc_with_angle(start: P, end: P, radius: f64, angle: f64, num_components: Count) -> (Mob, f64) {
    let m = arc(radius, 0.0, angle, num_components);
    if angle == 0.0 {
        let mut ps = Vec::with_capacity(4);
        push_straight(&mut ps, [-1.0, 0.0], [1.0, 0.0]);
        let _ = m.set_points(&ps);
    }
    (put_ends_on(&m, (m.start(), m.end()), (start, end)), angle)
}

/// Manim `ArcBetweenPoints`: an arc from `start` to `end` that turns by `angle`, or on the
/// circle of `radius` (a negative radius bends it the other way).
pub fn arc_between_points(
    start: P,
    end: P,
    radius: Option<f64>,
    angle: f64,
    num_components: Count,
) -> Result<(Mob, f64), String> {
    let mut angle = angle;
    if let Some(radius) = radius {
        let sign = if radius < 0.0 { -2.0 } else { 2.0 };
        let r = radius.abs();
        let half = end.sub(start).norm() / 2.0;
        if r < half {
            return Err(format!(
                "ArcBetweenPoints: the radius {} is smaller than half the distance between the points ({})",
                js_number(r),
                js_number(half)
            ));
        }
        let height = r - (r * r - half * half).sqrt();
        angle = ((r - height) / r).acos() * sign;
    }
    let radius = radius.unwrap_or(1.0);
    Ok(arc_with_angle(start, end, radius, angle, num_components))
}

/// Manim `Circle.surround`: scales and places `m` around `other`, then grows it by
/// `buffer_factor`.
pub fn circle_surround(m: &Mob, other: &Mob, dim: usize, stretch: bool, buffer_factor: f64) {
    if stretch {
        m.replace_stretched(other);
    } else {
        match dim {
            0 => m.scale_to_fit_width(other.width()),
            _ => m.scale_to_fit_height(other.height()),
        };
        m.move_to_mob(other);
    }
    let width = [other.width(), other.height()].norm();
    m.scale_to_fit_width(width);
    m.scale(buffer_factor);
}

/// Manim `TangentialArc`: an arc of `radius` that touches both lines `line1` and `line2`.
/// `corner` is the side of each line from the intersection.
pub fn tangential_arc(
    line1: &Mob,
    line2: &Mob,
    radius: f64,
    corner: P,
    num_components: Count,
) -> Result<(Mob, f64), String> {
    let at = line_intersection((line1.start(), line1.end()), (line2.start(), line2.end()))
        .ok_or_else(|| "TangentialArc: the lines are parallel".to_string())?;
    let u1 = unit_vector(line1).mul(corner[0]);
    let u2 = unit_vector(line2).mul(corner[1]);
    let corner_angle = dot_product(u1, u2).clamp(-1.0, 1.0).acos();
    let d = radius / (corner_angle / 2.0).tan();
    let t1 = at.add(u1.mul(d));
    let t2 = at.add(u2.mul(d));
    let (s, e) = if cross(u1, u2) < 0.0 { (t1, t2) } else { (t2, t1) };
    arc_between_points(s, e, Some(radius), TAU / 4.0, num_components)
}

/// The path of Manim `ArcPolygonFromArcs`: the arcs' own points, with straight pieces between
/// the end of each arc and the start of the next.
pub fn arc_polygon_from_arcs(arcs: &[Mob]) -> Mob {
    let mut ps: Vec<P> = Vec::new();
    for (i, a1) in arcs.iter().enumerate() {
        let a2 = &arcs[(i + 1) % arcs.len()];
        let own = a1.points();
        ps.extend_from_slice(&own);
        let (from, to) = (a1.end(), a2.start());
        let ratio = to.sub(from).norm() / path_length(&own);
        if !ratio.is_finite() {
            continue;
        }
        let n = (((own.len() as f64 / 4.0) * ratio).floor() + 1.0).max(1.0) as usize;
        for k in 0..n {
            let a = from.lerp(to, k as f64 / n as f64);
            let b = from.lerp(to, (k + 1) as f64 / n as f64);
            push_straight(&mut ps, a, b);
        }
    }
    path_from_points(&ps)
}

/// Manim `Angle`: an arc (or with `elbow`, a right-angle mark) between two lines, and the
/// angle in radians.
pub fn angle(
    line1: &Mob,
    line2: &Mob,
    radius: Option<f64>,
    quadrant: P,
    other_angle: bool,
    with_dot: bool,
    dot_radius: Option<f64>,
    dot_distance: f64,
    dot_color: Color,
    elbow: bool,
    style: &StyleArgs,
) -> (Mob, f64) {
    let m = style.apply(&shape(Path::default()));
    let Some(inter) = line_intersection((line1.start(), line1.end()), (line2.start(), line2.end()))
    else {
        return (m, 0.0);
    };
    let dist = |l: &Mob, q: f64| {
        let p = if q == 1.0 { l.end() } else { l.start() };
        p.sub(inter).norm()
    };
    let nearest = dist(line1, quadrant[0]).min(dist(line2, quadrant[1]));
    let r = radius.unwrap_or(if nearest < 0.6 { (2.0 / 3.0) * nearest } else { 0.4 });
    let u1 = unit_vector(line1);
    let u2 = unit_vector(line2);
    let a1 = inter.add(u1.mul(quadrant[0] * r));
    let a2 = inter.add(u2.mul(quadrant[1] * r));
    if elbow {
        let middle = inter.add(u1.mul(quadrant[0] * r)).add(u2.mul(quadrant[1] * r));
        let ps = corners_points(&[a1, middle, a2]);
        let _ = m.set_points(&ps);
        return (m, 0.0);
    }
    let d1 = a1.sub(inter);
    let d2 = a2.sub(inter);
    let t1 = d1[1].atan2(d1[0]);
    let t2 = d2[1].atan2(d2[0]);
    let value = if other_angle {
        if t2 < t1 { t2 - t1 } else { -TAU + (t2 - t1) }
    } else if t2 > t1 {
        t2 - t1
    } else {
        TAU - (t1 - t2)
    };
    let arc_mobject = arc(r, t1, value, ARC_COMPONENTS).shift(inter);
    let _ = m.set_points(&arc_mobject.points());
    if with_dot {
        let toward = normalize(arc_mobject.get_center().sub(inter));
        let pos = inter.add(toward.mul(r * dot_distance));
        let d = dot(pos, dot_radius.unwrap_or(r / 10.0), dot_color);
        m.add(&d);
    }
    (m, value)
}

/// The vertex groups of a path: the anchors of each polygon, split where a curve ends where it
/// started (Manim `Polygram.get_vertex_groups`).
fn vertex_groups(m: &Mob) -> Vec<Vec<P>> {
    let ps = m.points();
    let mut groups: Vec<Vec<P>> = Vec::new();
    let mut group: Vec<P> = Vec::new();
    for c in ps.as_chunks::<4>().0 {
        group.push(c[0]);
        let first = group[0];
        if is_closed(&[first, c[3]]) {
            groups.push(std::mem::take(&mut group));
        }
    }
    groups
}

/// Manim `round_corners`: the control points of `m` with each corner rounded by an arc of its
/// radius (from `radii`, in turn; an empty list uses 0).
pub fn round_corners(
    m: &Mob,
    radii: &[f64],
    evenly_distribute_anchors: bool,
    components_per_rounded_corner: Count,
) -> Result<Vec<P>, Breach> {
    let mut out: Vec<P> = Vec::new();
    let groups = vertex_groups(m);
    let corners: usize = groups.iter().map(Vec::len).sum();
    curve_count(corners.saturating_mul(components_per_rounded_corner.get()), m.class_name())?;
    for group in groups {
        let n = group.len();
        if n == 0 {
            continue;
        }
        let mut arcs: Vec<Mob> = Vec::with_capacity(n);
        for i in 0..n {
            let v1 = group[i];
            let v2 = group[(i + 1) % n];
            let v3 = group[(i + 2) % n];
            let d1 = v2.sub(v1);
            let d2 = v3.sub(v2);
            let r = if radii.is_empty() { 0.0 } else { radii[i % radii.len()] };
            let mut angle =
                dot_product(normalize(d1), normalize(d2)).clamp(-1.0, 1.0).acos() * sign(r);
            let max_cut = d1.norm().min(d2.norm()) / 2.0;
            let cut = (r * (angle / 2.0).tan()).clamp(-max_cut, max_cut);
            angle *= sign(cross(d1, d2));
            let start = v2.sub(normalize(d1).mul(cut));
            let end = v2.add(normalize(d2).mul(cut));
            let (a, _) = arc_with_angle(start, end, 1.0, angle, components_per_rounded_corner);
            arcs.push(a);
        }
        let real: Vec<&Mob> = arcs.iter().filter(|a| a.points().len() > 4).collect();
        let average = if real.is_empty() {
            1.0
        } else {
            let total_length: f64 = real.iter().map(|a| path_length(&a.points())).sum();
            let total_count: f64 = real.iter().map(|a| a.points().len() as f64).sum::<f64>() / 4.0;
            total_length / total_count
        };
        let ordered: Vec<&Mob> = if arcs.is_empty() {
            Vec::new()
        } else {
            std::iter::once(&arcs[arcs.len() - 1]).chain(arcs[..arcs.len() - 1].iter()).collect()
        };
        for i in 0..ordered.len() {
            let a1 = ordered[i];
            let a2 = ordered[(i + 1) % ordered.len()];
            out.extend_from_slice(&a1.points());
            let (from, to) = (a1.end(), a2.start());
            let k = if evenly_distribute_anchors {
                ((to.sub(from).norm() / average).ceil() + 1.0).max(1.0) as usize
            } else {
                1
            };
            curve_count((out.len() / 4).saturating_add(k), m.class_name())?;
            for j in 0..k {
                let a = from.lerp(to, j as f64 / k as f64);
                let b = from.lerp(to, (j + 1) as f64 / k as f64);
                push_straight(&mut out, a, b);
            }
        }
    }
    Ok(out)
}

/// Manim `Rectangle` and `Square`'s grid lines: adds a group of lines to `m` for each step
/// that is set.
pub fn add_grid(
    m: &Mob,
    width: f64,
    height: f64,
    grid_xstep: Option<f64>,
    grid_ystep: Option<f64>,
    color: Option<Color>,
) -> Result<(), String> {
    let corner: P = [-width / 2.0, height / 2.0];
    let mut lines: Vec<Mob> = Vec::new();
    // The lines that `ends` gives, each `step` further along a side of length `side`.
    let mut rule = |side: f64, step: Option<f64>, name: &str, ends: fn(f64, P) -> (P, P)| {
        let Some(step) = step.map(f64::abs).filter(|step| *step > 0.0) else { return Ok(()) };
        let n = Count::of_steps(step, side / step).map_err(|e| format!("{name} {e}"))?;
        let group = Mob::group((1..n.get()).map(|i| {
            let (a, b) = ends(i as f64 * step, [width, height]);
            line(corner.add(a), corner.add(b))
        }));
        if let Some(c) = color {
            group.restyle(true, |s| {
                s.fill = c;
                s.stroke = c;
            });
        }
        lines.push(group);
        Ok::<(), String>(())
    };
    rule(width, grid_xstep, "gridXstep", |x, [_, height]| ([x, 0.0], [x, -height]))?;
    rule(height, grid_ystep, "gridYstep", |y, [width, _]| ([0.0, -y], [width, -y]))?;
    if !lines.is_empty() {
        m.add(&Mob::group(lines));
    }
    Ok(())
}

/// One side of the outline of a brace. Each point is relative to the end of the side before.
enum BraceSide {
    Curve([P; 3]),
    /// A vertical line of this height.
    Vertical(f64),
    /// A straight part to the right (1) or to the left (-1). The width of the brace gives its length.
    Straight(f64),
}
use BraceSide::{Curve, Straight, Vertical};

/// The start of Manim's brace outline, with y down.
const BRACE_START: P = [0.01216, 0.0];

/// The sides of Manim's brace outline, from `BRACE_START`.
const BRACE_SIDES: [BraceSide; 24] = [
    Curve([[-0.01152, 0.0], [-0.01216, 6.103e-4], [-0.01216, 0.01311]]),
    Vertical(0.007762),
    Curve([[0.06776, 0.122], [0.1799, 0.1455], [0.2307, 0.1455]]),
    Straight(1.0),
    Curve([[0.03046, 3.899e-4], [0.07964, 0.00449], [0.1246, 0.02636]]),
    Curve([[0.0537, 0.02695], [0.07418, 0.05816], [0.08648, 0.07769]]),
    Curve([[0.001562, 0.002538], [0.004539, 0.002563], [0.01098, 0.002563]]),
    Curve([[0.006444, -2e-8], [0.009421, -2.47e-5], [0.01098, -0.002563]]),
    Curve([[0.0123, -0.01953], [0.03278, -0.05074], [0.08648, -0.07769]]),
    Curve([[0.04491, -0.02187], [0.09409, -0.02597], [0.1246, -0.02636]]),
    Straight(1.0),
    Curve([[0.05077, 0.0], [0.1629, -0.02346], [0.2307, -0.1455]]),
    Vertical(-0.007762),
    Curve([[-1.78e-6, -0.0125], [-6.365e-4, -0.01311], [-0.01216, -0.01311]]),
    Curve([[-0.006444, -3.919e-8], [-0.009348, 2.448e-5], [-0.01091, 0.002563]]),
    Curve([[-0.0123, 0.01953], [-0.03278, 0.05074], [-0.08648, 0.07769]]),
    Curve([[-0.04491, 0.02187], [-0.09416, 0.02597], [-0.1246, 0.02636]]),
    Straight(-1.0),
    Curve([[-0.04786, 0.0], [-0.1502, 0.02094], [-0.2185, 0.1256]]),
    Curve([[-0.06833, -0.1046], [-0.1706, -0.1256], [-0.2185, -0.1256]]),
    Straight(-1.0),
    Curve([[-0.03046, -3.899e-4], [-0.07972, -0.004491], [-0.1246, -0.02636]]),
    Curve([[-0.0537, -0.02695], [-0.07418, -0.05816], [-0.08648, -0.07769]]),
    Curve([[-0.001562, -0.002538], [-0.004467, -0.002563], [-0.01091, -0.002563]]),
];

/// The width of the brace outline with no straight parts (Manim's `default_min_width`).
const MIN_WIDTH: f64 = 0.90552;

/// Manim `Brace`: a curly brace on `mobject`, on its side in `direction`, and the index of its
/// tip control point.
pub fn brace(
    mobject: &Mob,
    direction: P,
    buff: f64,
    sharpness: f64,
) -> Result<(Mob, usize), String> {
    let angle = -direction[0].atan2(direction[1]) + PI;
    let turned = mobject.copy().rotate_about(-angle, [0.0, 0.0]);
    let left = turned.critical([-1.0, -1.0]);
    let target_width = turned.critical([1.0, -1.0])[0] - left[0];
    let linear = ((target_width * sharpness - MIN_WIDTH) / 2.0).max(0.0);
    if !linear.is_finite() {
        return Err("the brace is too wide".into());
    }
    let mut pen = BRACE_START;
    let mut points: Vec<P> = Vec::with_capacity(4 * (BRACE_SIDES.len() + 1));
    let mut side =
        |from: P, [a, b, to]: [P; 3]| points.extend([from, a, b, to].map(|p| [p[0], -p[1]]));
    for part in &BRACE_SIDES {
        let curve = match *part {
            Curve(c) => c.map(|p| pen.add(p)),
            Vertical(y) => straight(pen, pen.add([0.0, y])),
            Straight(way) => straight(pen, pen.add([way * linear, 0.0])),
        };
        side(pen, curve);
        pen = curve[2];
    }
    if pen != BRACE_START {
        side(pen, straight(pen, BRACE_START));
    }
    let outline = polyline(&[[0.0, 0.0], [1.0, 0.0]]);
    if outline.set_points(&points).is_none() {
        return Err("the brace outline has bad points".into());
    }
    let bottom = outline.get_bottom();
    let mut tip = 0usize;
    if let Some((&first, rest)) = points.split_first() {
        let mut best = first.sub(bottom).norm();
        for (i, &p) in rest.iter().enumerate() {
            let d = p.sub(bottom).norm();
            if d < best {
                best = d;
                tip = i + 1;
            }
        }
    }
    outline.stretch_to_fit_width(target_width, [0.0, 0.0]);
    let shift = left.sub(outline.critical([-1.0, 1.0])).add([0.0, -1.0].mul(buff));
    outline.shift(shift);
    outline.rotate_about(angle, [0.0, 0.0]);
    Ok((outline, tip))
}

fn scale_handle_to_anchor_distances(m: &Mob, factor: f64) {
    for node in m.family() {
        let mut n = node.node_mut();
        for subpath in &mut n.path.subpaths {
            let mut last = subpath.start;
            for c in &mut subpath.curves {
                c[0] = last.add(c[0].sub(last).mul(factor));
                c[1] = c[2].add(c[1].sub(c[2]).mul(factor));
                last = c[2];
            }
        }
    }
}

fn apply_exponential(m: &Mob) {
    let factor = 0.01;
    scale_handle_to_anchor_distances(m, factor);
    m.apply_points(|p| {
        let e = p[0].exp();
        [e * p[1].cos(), e * p[1].sin()]
    });
    scale_handle_to_anchor_distances(m, 1.0 / factor);
}

/// Manim `ArcBrace`: a brace bent along `arc` (a default arc of radius 1, start angle -1 and
/// angle 2 when none), and the index of its tip control point.
pub fn arc_brace(
    arc_mobject: Option<&Mob>,
    direction: P,
    buff: f64,
    sharpness: f64,
) -> Result<(Mob, usize), String> {
    let g = match arc_mobject {
        Some(a) => arc_geometry(a),
        None => {
            let a = arc(1.0, -1.0, 2.0, ARC_COMPONENTS);
            arc_geometry(&a)
        }
    };
    let line_mobject = line([0.0, g.start_angle], [0.0, g.start_angle + g.angle]);
    let (brace_mobject, tip) = if g.radius >= 1.0 {
        line_mobject.scale_about(g.radius, [0.0, 0.0]);
        let (b, tip) = brace(&line_mobject, direction, buff, sharpness)?;
        b.scale_about(1.0 / g.radius, [0.0, 0.0]);
        (b, tip)
    } else {
        brace(&line_mobject, direction, buff, sharpness)?
    };
    brace_mobject.shift([g.radius.max(0.3).ln(), 0.0]);
    apply_exponential(&brace_mobject);
    brace_mobject.shift(g.center);
    Ok((brace_mobject, tip))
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
        assert!((surrounding_rectangle(&[r], WHITE, [0.1; 2], 0.0).width() - 2.2).abs() < 1e-9);
        let s = annular_sector(0.0, 0.24, std::f64::consts::PI, 0.0);
        assert!((s.width() - 0.48).abs() < 1e-9);
    }
}

/// Manim's `regular_vertices`: `n` points on a circle of `radius` from `start_angle`.
fn regular_vertices(n: Count, radius: f64, start_angle: f64) -> Vec<P> {
    let n = n.get();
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
pub fn regular_polygon(n: Count, radius: f64, start_angle: Option<f64>) -> Mob {
    polygon(&regular_vertices(n, radius, start_of(n.get(), start_angle))).named("RegularPolygon")
}

/// Manim `Triangle(radius, start_angle)`: an equilateral triangle, pointing up by default.
pub fn triangle(radius: f64, start_angle: Option<f64>) -> Mob {
    regular_polygon(Count::fixed::<3>(), radius, start_angle).named("Triangle")
}

/// Manim `Star(n, outer_radius, inner_radius, density, start_angle)`. With no `inner_radius`,
/// `density` sets it so that the sides lie on the lines of the star polygon {n/density}
/// (density 2 for `n` 5 is a pentagram's): a density that is not above 0 and below `n / 2` is
/// an error then.
pub fn star(
    count: Count,
    outer_radius: f64,
    inner_radius: Option<f64>,
    density: f64,
    start_angle: f64,
) -> Result<Mob, String> {
    let n = count.get();
    let inner_angle = TAU / (2 * n) as f64;
    let inner_radius = match inner_radius {
        Some(r) => r,
        None => {
            if density <= 0.0 || density >= n as f64 / 2.0 {
                return Err(format!(
                    "density {density} does not fit {} points",
                    aula_diagnostic::count(n)
                ));
            }
            let outer_angle = TAU * density / n as f64;
            let inverse_x =
                1.0 - inner_angle.tan() * ((outer_angle.cos() - 1.0) / outer_angle.sin());
            outer_radius / (inner_angle.cos() * inverse_x)
        }
    };
    let outer = regular_vertices(count, outer_radius, start_angle);
    let inner = regular_vertices(count, inner_radius, start_angle + inner_angle);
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
        let h = regular_polygon(Count::fixed::<6>(), 1.0, None);
        assert!((h.right() - 1.0).abs() < 1e-9);
    }

    #[test]
    fn radius_and_start_angle() {
        let h = regular_polygon(Count::fixed::<4>(), 2.0, Some(FRAC_PI_2 / 2.0));
        let first = h.node().path.first_point().unwrap();
        assert!((first[0] - 2f64.sqrt()).abs() < 1e-9 && (first[1] - 2f64.sqrt()).abs() < 1e-9);
        let t = triangle(2.0, Some(0.0));
        assert!((t.right() - 2.0).abs() < 1e-9);
        // A square has 4 sides and the side back to the first vertex, of no length.
        assert_eq!(regular_polygon(Count::fixed::<4>(), 1.0, None).node().path.tuples().len(), 4);
    }

    #[test]
    fn density_and_inner_radius() {
        let pentagram = star(Count::fixed::<5>(), 1.0, None, 2.0, FRAC_PI_2).unwrap();
        let points: Vec<P> = pentagram.node().path.points().collect();
        // The inner radius of a pentagram is 1/φ² of the outer one.
        let inner = points[3];
        let expected = 0.381_966_011_250_105_1;
        assert!((inner.norm() - expected).abs() < 1e-9, "{inner:?}");
        let fat = star(Count::fixed::<5>(), 1.0, None, 1.0, FRAC_PI_2).unwrap();
        assert!(fat.node().path.points().nth(3).unwrap().norm() > expected);
        let given = star(Count::fixed::<6>(), 1.0, Some(0.5), 9.0, 0.0).unwrap();
        assert!((given.node().path.points().nth(3).unwrap().norm() - 0.5).abs() < 1e-9);
        assert!(star(Count::fixed::<5>(), 1.0, None, 3.0, 0.0).unwrap_err().contains("density 3"));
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
        let s = star(Count::fixed::<5>(), 0.2, None, 2.0, FRAC_PI_2).unwrap();
        assert!((s.top() - 0.2).abs() < 1e-9);
        assert!(s.node().path.points().count() > 10);
    }
}
