//! Plain geometry: 2-D points and their arithmetic.

use std::f64::consts::{PI, TAU};

use crate::mobject::Mob;

/// A point or vector in frame units.
pub type P = [f64; 2];

/// Vector arithmetic on [`P`].
pub trait Vec2Ext {
    /// `self + other`.
    fn add(self, other: P) -> P;
    /// `self - other`.
    fn sub(self, other: P) -> P;
    /// `self * k`.
    fn mul(self, k: f64) -> P;
    /// Euclidean length.
    fn norm(self) -> f64;
    /// Interpolation from `self` to `other`.
    fn lerp(self, other: P, t: f64) -> P;
}

impl Vec2Ext for P {
    fn add(self, o: P) -> P {
        [self[0] + o[0], self[1] + o[1]]
    }
    fn sub(self, o: P) -> P {
        [self[0] - o[0], self[1] - o[1]]
    }
    fn mul(self, k: f64) -> P {
        [self[0] * k, self[1] * k]
    }
    fn norm(self) -> f64 {
        self[0].hypot(self[1])
    }
    fn lerp(self, o: P, t: f64) -> P {
        [self[0] + (o[0] - self[0]) * t, self[1] + (o[1] - self[1]) * t]
    }
}

/// The point where the line through `a.0` and `a.1` meets the line through `b.0` and `b.1`
/// (Manim `line_intersection`). None for lines that are parallel or of no length: the
/// cross product of their directions is below 1e-12.
pub fn line_intersection(a: (P, P), b: (P, P)) -> Option<P> {
    let (d1, d2) = (a.1.sub(a.0), b.1.sub(b.0));
    let cross = |u: P, v: P| u[0] * v[1] - u[1] * v[0];
    let den = cross(d1, d2);
    if den.abs() < 1e-12 {
        return None;
    }
    Some(a.0.add(d1.mul(cross(b.0.sub(a.0), d2) / den)))
}

/// An affine map `[a, b, c, d, e, f]`: `x' = a x + c y + e`, `y' = b x + d y + f` (the SVG
/// `matrix(a b c d e f)`).
pub type Affine = [f64; 6];

/// The affine map that changes nothing.
pub const IDENTITY: Affine = [1.0, 0.0, 0.0, 1.0, 0.0, 0.0];

/// `m` applied to `p`.
pub fn apply(m: &Affine, p: P) -> P {
    [m[0] * p[0] + m[2] * p[1] + m[4], m[1] * p[0] + m[3] * p[1] + m[5]]
}

/// `m · n`: `n` first.
pub fn compose(m: Affine, n: Affine) -> Affine {
    [
        m[0] * n[0] + m[2] * n[1],
        m[1] * n[0] + m[3] * n[1],
        m[0] * n[2] + m[2] * n[3],
        m[1] * n[2] + m[3] * n[3],
        m[0] * n[4] + m[2] * n[5] + m[4],
        m[1] * n[4] + m[3] * n[5] + m[5],
    ]
}

/// The length of `v` as JavaScript's `Math.hypot` computes it (V8: scaled by the larger
/// coordinate, with Kahan summation). The label point and the graph layouts use it: their
/// cells and steps can tie, and the last digit of a length then picks the result.
pub(crate) fn kahan_norm(v: P) -> f64 {
    let (x, y) = (v[0].abs(), v[1].abs());
    let max = x.max(y);
    if max == 0.0 || max.is_infinite() {
        return max;
    }
    let (mut sum, mut compensation) = (0.0, 0.0);
    for a in [x, y] {
        let n = a / max;
        let summand = n * n - compensation;
        let preliminary = sum + summand;
        compensation = (preliminary - sum) - summand;
        sum = preliminary;
    }
    sum.sqrt() * max
}

/// A square cell of [`label_point`]: its centre, its half side, the distance of its centre and
/// the largest distance in it.
#[derive(Clone, Copy)]
struct Cell {
    c: P,
    h: f64,
    d: f64,
    max: f64,
}

/// The pole of inaccessibility of `rings` (the inside point farthest from their edges), to
/// `precision` (Manim's `polylabel`). The first ring is the outline; the others are holes.
pub fn label_point(rings: &[Vec<P>], precision: f64) -> Result<P, String> {
    let outer = match rings.first() {
        Some(r) if !r.is_empty() => r,
        _ => return Err("the first ring has no points".into()),
    };
    let fold =
        |f: fn(f64, f64) -> f64, i: usize, from: f64| outer.iter().fold(from, |a, p| f(a, p[i]));
    let (min_x, min_y) = (fold(f64::min, 0, f64::INFINITY), fold(f64::min, 1, f64::INFINITY));
    let (max_x, max_y) =
        (fold(f64::max, 0, f64::NEG_INFINITY), fold(f64::max, 1, f64::NEG_INFINITY));
    let dot = |a: P, b: P| a[0] * b[0] + a[1] * b[1];
    // The distance from `p` to the nearest edge: positive inside, negative outside.
    let distance = |p: P| {
        let mut within = false;
        let mut best = f64::INFINITY;
        for ring in rings {
            for (i, &a) in ring.iter().enumerate() {
                let b = ring[(i + 1) % ring.len()];
                if (a[1] > p[1]) != (b[1] > p[1])
                    && p[0] < ((b[0] - a[0]) * (p[1] - a[1])) / (b[1] - a[1]) + a[0]
                {
                    within = !within;
                }
                let ab = b.sub(a);
                let length = if dot(ab, ab) == 0.0 { 1.0 } else { dot(ab, ab) };
                let t = (dot(p.sub(a), ab) / length).clamp(0.0, 1.0);
                best = best.min(kahan_norm(p.sub(a.add(ab.mul(t)))));
            }
        }
        if within { best } else { -best }
    };
    let cell = |c: P, h: f64| {
        let d = distance(c);
        Cell { c, h, d, max: d + h * std::f64::consts::SQRT_2 }
    };
    let size = (max_x - min_x).min(max_y - min_y);
    if size == 0.0 {
        return Ok([min_x, min_y]);
    }
    let h = size / 2.0;
    let mut queue = vec![];
    let mut x = min_x;
    while x < max_x {
        let mut y = min_y;
        while y < max_y {
            queue.push(cell([x + h, y + h], h));
            y += size;
        }
        x += size;
    }
    let mut best = cell([(min_x + max_x) / 2.0, (min_y + max_y) / 2.0], 0.0);
    while !queue.is_empty() {
        queue.sort_by(|a, b| a.max.partial_cmp(&b.max).unwrap_or(std::cmp::Ordering::Equal));
        let Some(c) = queue.pop() else { break };
        if c.d > best.d {
            best = c;
        }
        if c.max - best.d <= precision {
            continue;
        }
        let h = c.h / 2.0;
        for (dx, dy) in [(-1.0, -1.0), (1.0, -1.0), (-1.0, 1.0), (1.0, 1.0)] {
            queue.push(cell([c.c[0] + dx * h, c.c[1] + dy * h], h));
        }
    }
    Ok(best.c)
}

/// JavaScript's `Math.round`: the nearest whole number, with a half toward positive infinity.
pub(crate) fn js_round(x: f64) -> f64 {
    if !x.is_finite() || x == 0.0 {
        return x;
    }
    let r = (x + 0.5).floor();
    if r == 0.0 && x < 0.0 { -0.0 } else { r }
}

/// A number as JavaScript writes it (`String(x)`, `JSON.stringify`).
pub fn js_number(x: f64) -> String {
    if x.is_nan() {
        return "NaN".into();
    }
    if x.is_infinite() {
        return if x > 0.0 { "Infinity".into() } else { "-Infinity".into() };
    }
    if x == 0.0 {
        return "0".into();
    }
    let a = x.abs();
    if (1e-6..1e21).contains(&a) {
        return format!("{x}");
    }
    let e = format!("{x:e}");
    match e.split_once('e') {
        Some((m, exp)) if !exp.starts_with('-') => format!("{m}e+{exp}"),
        _ => e,
    }
}

/// JavaScript's `Math.min(a, b)`: NaN if either is NaN.
pub(crate) fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else {
        b
    }
}

/// JavaScript's `Math.max(a, b)`: NaN when either is NaN.
pub(crate) fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else if b > a {
        b
    } else if a == 0.0 && b == 0.0 {
        if a.is_sign_negative() && b.is_sign_negative() { -0.0 } else { 0.0 }
    } else {
        a
    }
}

/// JavaScript's `Math.sign`, with NaN for NaN.
pub(crate) fn js_sign(x: f64) -> f64 {
    if x.is_nan() {
        f64::NAN
    } else if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        x
    }
}

/// The binomial coefficient: the number of ways to choose `k` of `n`.
pub fn choose(n: f64, k: f64) -> f64 {
    if k < 0.0 || k > n {
        return 0.0;
    }
    let mut r = 1.0;
    let m = if k.is_nan() || (n - k).is_nan() { f64::NAN } else { k.min(n - k) };
    let mut i = 1.0;
    while i <= m {
        r = (r * (n - i + 1.0)) / i;
        i += 1.0;
    }
    js_round(r)
}

/// `a + t * (b - a)`: the point at `t` between `a` and `b`.
pub fn lerp_point(a: P, b: P, t: f64) -> P {
    [a[0] + t * (b[0] - a[0]), a[1] + t * (b[1] - a[1])]
}

/// The integer part and the fraction of `(1 - alpha) * start + alpha * end`; at the end it is
/// `[end - 1, 1]` (Manim `interpolate`).
pub fn integer_interpolate(start: f64, end: f64, alpha: f64) -> (f64, f64) {
    if alpha >= 1.0 {
        return ((end - 1.0).trunc(), 1.0);
    }
    if alpha <= 0.0 {
        return (start.trunc(), 0.0);
    }
    let value = ((1.0 - alpha) * start + alpha * end).trunc();
    let residue = (((end - start) * alpha) % 1.0 + 1.0) % 1.0;
    (value, residue)
}

/// The `alpha` that `interpolate(start, end, alpha)` maps to `value`.
pub fn inverse_interpolate_number(start: f64, end: f64, value: f64) -> f64 {
    (value - start) / (end - start)
}

/// The `alpha` that `interpolate(start, end, alpha)` maps to `value`, on each axis.
pub fn inverse_interpolate_point(start: P, end: P, value: P) -> P {
    [(value[0] - start[0]) / (end[0] - start[0]), (value[1] - start[1]) / (end[1] - start[1])]
}

/// True when the last point is the first point, within Manim's tolerance.
pub fn is_closed(points: &[P]) -> bool {
    let (Some(start), Some(end)) = (points.first(), points.last()) else {
        return false;
    };
    (0..2).all(|i| (end[i] - start[i]).abs() <= 1e-8 + 1e-5 * start[i].abs())
}

/// `p` turned by `angle` around `center`.
pub fn rotate_vector_about(p: P, angle: f64, center: P) -> P {
    let (x, y) = (p[0] - center[0], p[1] - center[1]);
    let (c, s) = (angle.cos(), angle.sin());
    [center[0] + c * x - s * y, center[1] + s * x + c * y]
}

/// For each `i`, the point where the line through `p0s[i]` along `v0s[i]` meets the line
/// through `p1s[i]` along `v1s[i]` (Manim `find_intersection`).
pub fn find_intersection(p0s: &[P], v0s: &[P], p1s: &[P], v1s: &[P], threshold: f64) -> Vec<P> {
    p0s.iter()
        .enumerate()
        .map(|(i, &p0)| {
            let v0 = v0s.get(i).copied().unwrap_or([0.0, 0.0]);
            let p1 = p1s.get(i).copied().unwrap_or(p0);
            let v1 = v1s.get(i).copied().unwrap_or([0.0, 0.0]);
            let c = v0[0] * v1[1] - v1[0] * v0[1];
            let normal = [v1[1] * c, -v1[0] * c];
            let denom = js_max(v0[0] * normal[0] + v0[1] * normal[1], threshold);
            let t = ((p1[0] - p0[0]) * normal[0] + (p1[1] - p0[1]) * normal[1]) / denom;
            [p0[0] + t * v0[0], p0[1] + t * v0[1]]
        })
        .collect()
}

/// How many times the closed polygon of `points` goes around the origin, counter-clockwise
/// (Manim `get_winding_number`).
pub fn winding_number(points: &[P]) -> f64 {
    use std::f64::consts::{PI, TAU};
    let n = points.len();
    if n == 0 {
        return 0.0;
    }
    let mut total = 0.0;
    for (i, &p1) in points.iter().enumerate() {
        let p2 = points[(i + 1) % n];
        let d = p2[1].atan2(p2[0]) - p1[1].atan2(p1[0]);
        let turned = (((d + PI) % TAU) + TAU) % TAU;
        total += turned - PI;
    }
    total / TAU
}

/// The trapezoid sum of the points (Manim `shoelace`): positive for a clockwise path.
pub fn shoelace(xy: &[P]) -> f64 {
    let mut sum = 0.0;
    for i in 0..xy.len().saturating_sub(1) {
        let [x0, y0] = xy[i];
        let [x1, y1] = xy[i + 1];
        sum += ((x1 - x0) * (y0 + y1)) / 2.0;
    }
    sum
}

/// Two points on the perpendicular bisector of the two points of `line`.
pub fn perpendicular_bisector(line: (P, P)) -> (P, P) {
    let (p1, p2) = line;
    let d = [p1[1] - p2[1], -(p1[0] - p2[0])];
    let m = [(p1[0] + p2[0]) / 2.0, (p1[1] + p2[1]) / 2.0];
    ([m[0] + d[0], m[1] + d[1]], [m[0] - d[0], m[1] - d[1]])
}

/// The `x` from `lower_bound` to `upper_bound` where `f(x)` is `target`, to `tolerance`, for a
/// monotonic `f`; None when the target is not between `f` of the bounds (Manim
/// `binary_search`).
pub fn binary_search(
    mut f: impl FnMut(f64) -> f64,
    target: f64,
    lower_bound: f64,
    upper_bound: f64,
    tolerance: f64,
) -> Option<f64> {
    let (mut lh, mut rh) = (lower_bound, upper_bound);
    let mut mh = (lh + rh) / 2.0;
    while (rh - lh).abs() > tolerance {
        mh = (lh + rh) / 2.0;
        let (lx, mx, rx) = (f(lh), f(mh), f(rh));
        if lx == target {
            return Some(lh);
        }
        if rx == target {
            return Some(rh);
        }
        if lx <= target && target <= rx {
            if mx > target {
                rh = mh;
            } else {
                lh = mh;
            }
        } else if lx > target && target > rx {
            std::mem::swap(&mut lh, &mut rh);
        } else {
            return None;
        }
    }
    Some(mh)
}

/// The centre, radius, start angle and signed angle of an arc, from its points (Manim
/// `ArcBrace`'s circle through the points at 0, 1/3 and 2/3 of the arc).
#[derive(Clone, Copy, Debug)]
pub struct ArcGeometry {
    /// Centre of the circle.
    pub center: P,
    /// Radius of the circle.
    pub radius: f64,
    /// Angle of the first point about the centre.
    pub start_angle: f64,
    /// Signed angle that the arc turns by.
    pub angle: f64,
}

/// The circle through the points of `arc` at proportions 0, 1/3 and 2/3, as `ArcBrace` finds it.
pub fn arc_geometry(arc: &Mob) -> ArcGeometry {
    let sq = |q: P| q[0] * q[0] + q[1] * q[1];
    let [a, b, c] = [0.0, 1.0 / 3.0, 2.0 / 3.0].map(|t| arc.point_from_proportion(t));
    let d = 2.0 * (a[0] * (b[1] - c[1]) + b[0] * (c[1] - a[1]) + c[0] * (a[1] - b[1]));
    let center: P = [
        (sq(a) * (b[1] - c[1]) + sq(b) * (c[1] - a[1]) + sq(c) * (a[1] - b[1])) / d,
        (sq(a) * (c[0] - b[0]) + sq(b) * (a[0] - c[0]) + sq(c) * (b[0] - a[0])) / d,
    ];
    let at = |q: P| (q[1] - center[1]).atan2(q[0] - center[0]);
    let mut angle = 0.0;
    let mut prev = at(a);
    for i in 1..=64 {
        let next = at(arc.point_from_proportion(i as f64 / 64.0));
        let mut step = next - prev;
        while step > PI {
            step -= TAU;
        }
        while step < -PI {
            step += TAU;
        }
        angle += step;
        prev = next;
    }
    ArcGeometry { center, radius: kahan_norm(a.sub(center)), start_angle: at(a), angle }
}

/// The point of `m` at `angle` around its circle (Manim `Circle.point_at_angle`): the point
/// at that proportion of the arc length, wrapped to 0..1.
pub fn point_at_angle(m: &Mob, angle: f64) -> P {
    let p = angle / TAU;
    m.point_from_proportion(p - p.floor())
}

/// The turn of `v` by `angle` (Manim's `rotate_vector`).
fn rotate(v: P, angle: f64) -> P {
    let c = angle.cos();
    let s = angle.sin();
    [c * v[0] - s * v[1], s * v[0] + c * v[1]]
}

/// The vertices of a regular `n`-gon and its start angle (Manim's `regular_vertices`).
fn regular_vertices(n: usize, radius: f64, start: Option<f64>) -> (Vec<P>, f64) {
    let start = start.unwrap_or(if n.is_multiple_of(2) { 0.0 } else { TAU / 4.0 });
    let first = rotate([radius, 0.0], start);
    let vertices = (0..n).map(|k| rotate(first, k as f64 * TAU / n as f64)).collect();
    (vertices, start)
}

/// The greatest common divisor of two positive integers.
fn gcd(a: usize, b: usize) -> usize {
    if b == 0 { a } else { gcd(b, a % b) }
}

/// The vertex groups of the regular star polygon {num_vertices/density} (Manim
/// `RegularPolygram`).
pub fn regular_groups(
    num_vertices: usize,
    density: usize,
    radius: f64,
    start_angle: Option<f64>,
) -> Vec<Vec<P>> {
    let gons = gcd(num_vertices, density);
    if gons == 0 {
        return vec![];
    }
    let n = num_vertices / gons;
    if n == 0 {
        return vec![];
    }
    let d = density / gons;
    let make_group = |start: Option<f64>| -> (Vec<P>, f64) {
        let (vs, s) = regular_vertices(n, radius, start);
        let mut out = Vec::new();
        let mut i = 0usize;
        loop {
            out.push(vs.get(i).copied().unwrap_or([0.0, 0.0]));
            i = (i + d) % n;
            if i == 0 {
                break;
            }
        }
        (out, s)
    };
    let (first, s0) = make_group(start_angle);
    let mut groups = vec![first];
    for i in 1..gons {
        let start = s0 + ((i as f64 / gons as f64) * TAU) / n as f64;
        let (group, _) = make_group(Some(start));
        groups.push(group);
    }
    groups
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_number_is_written_as_javascript_writes_it() {
        assert_eq!(js_number(3.0), "3");
        assert_eq!(js_number(0.1 + 0.2), "0.30000000000000004");
        assert_eq!(js_number(1e-7), "1e-7");
        assert_eq!(js_number(1e21), "1e+21");
    }

    #[test]
    fn the_label_point_of_a_square_is_its_centre() {
        let square = vec![[0.0, 0.0], [4.0, 0.0], [4.0, 4.0], [0.0, 4.0]];
        let p = label_point(std::slice::from_ref(&square), 0.01).unwrap();
        assert!((p[0] - 2.0).abs() < 0.01 && (p[1] - 2.0).abs() < 0.01, "{p:?}");
        // A hole in the middle pushes the point out of it.
        let hole = vec![[1.0, 1.0], [3.0, 1.0], [3.0, 3.0], [1.0, 3.0]];
        let p = label_point(&[square, hole], 0.01).unwrap();
        assert!(p[0] < 1.0 || p[0] > 3.0 || p[1] < 1.0 || p[1] > 3.0, "{p:?}");
        assert!(label_point(&[], 0.01).is_err());
        // The point, digit for digit.
        let house = vec![[0.0, 0.0], [4.0, 0.0], [4.0, 3.0], [2.0, 5.0], [0.0, 3.0]];
        let hole = vec![[1.0, 1.0], [2.0, 1.0], [2.0, 2.0]];
        assert_eq!(label_point(&[house, hole], 0.01), Ok([1.99609375, 3.23828125]));
    }

    #[test]
    fn lines_meet_or_are_parallel() {
        let p = line_intersection(([0.0, 0.0], [2.0, 2.0]), ([0.0, 2.0], [2.0, 0.0]));
        assert_eq!(p, Some([1.0, 1.0]));
        assert_eq!(line_intersection(([0.0, 0.0], [1.0, 0.0]), ([0.0, 1.0], [1.0, 1.0])), None);
        assert_eq!(line_intersection(([0.0, 0.0], [0.0, 0.0]), ([0.0, 1.0], [1.0, 1.0])), None);
    }

    #[test]
    fn affine_maps_compose() {
        let shift: Affine = [1.0, 0.0, 0.0, 1.0, 1.0, 2.0];
        let scale: Affine = [2.0, 0.0, 0.0, 2.0, 0.0, 0.0];
        assert_eq!(apply(&compose(shift, scale), [1.0, 1.0]), [3.0, 4.0]);
        assert_eq!(apply(&IDENTITY, [1.0, 1.0]), [1.0, 1.0]);
    }
}
