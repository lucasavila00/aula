//! Paths made of cubic Bézier curves, Manim's point model: a path is a list of
//! subpaths, each a start point and a run of `[handle, handle, anchor]` curves.
//!
//! Alignment (`Path::align`) gives two paths the same number of subpaths and curves,
//! so that `Path::lerp` can morph one into the other (Manim's `align_points`).

use crate::geometry::{P, Vec2Ext, choose, js_round, lerp_point, rotate_vector_about};

/// One connected run of cubic curves.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Subpath {
    /// The first anchor.
    pub start: P,
    /// Each curve: first handle, second handle, end anchor.
    pub curves: Vec<[P; 3]>,
    /// Drawn with a joined end (a polygon, a rectangle).
    pub closed: bool,
}

/// A list of subpaths. An empty path has no points.
#[derive(Clone, Debug, Default, PartialEq)]
pub struct Path {
    /// The subpaths, drawn as one shape.
    pub subpaths: Vec<Subpath>,
}

/// The straight cubic from `a` to `b` (handles at a third and two thirds, as Manim).
pub(crate) fn straight(a: P, b: P) -> [P; 3] {
    [a.lerp(b, 1.0 / 3.0), a.lerp(b, 2.0 / 3.0), b]
}

/// De Casteljau's split at `t` of the control points `c` of a curve of any degree: the left
/// half goes into `left`, and `c` becomes the right half.
fn de_casteljau(c: &mut [P], t: f64, left: &mut [P]) {
    let n = c.len();
    for (i, l) in left.iter_mut().enumerate().take(n) {
        *l = c[0];
        for j in 0..n - 1 - i {
            c[j] = c[j].lerp(c[j + 1], t);
        }
    }
}

fn cubic_point(c: &[P; 4], t: f64) -> P {
    let (mut right, mut left) = (*c, [[0.0; 2]; 4]);
    de_casteljau(&mut right, t, &mut left);
    left[3]
}

/// The part of the cubic `c` between parameters `t0` and `t1` (de Casteljau).
pub fn cubic_partial(c: &[P; 4], t0: f64, t1: f64) -> [P; 4] {
    let mut right = *c;
    if t1 <= t0 {
        return [cubic_point(c, t0); 4];
    }
    let mut left = [[0.0; 2]; 4];
    de_casteljau(&mut right, t0, &mut left);
    de_casteljau(&mut right, if t0 >= 1.0 { 0.0 } else { (t1 - t0) / (1.0 - t0) }, &mut left);
    left
}

/// The point at `t` of the Bézier curve of the control points `curve`, of any degree (Manim
/// `bezier`). `curve` has one or more points.
pub fn curve_point(curve: &[P], t: f64) -> P {
    let (mut right, mut left) = (curve.to_vec(), curve.to_vec());
    de_casteljau(&mut right, t, &mut left);
    left[left.len() - 1]
}

/// The control points of the two halves of `curve` at `t`, the left one first (Manim
/// `split_bezier`).
pub fn curve_split(curve: &[P], t: f64) -> Vec<P> {
    let (mut right, mut left) = (curve.to_vec(), curve.to_vec());
    de_casteljau(&mut right, t, &mut left);
    left.extend(right);
    left
}

/// The part of `curve`, of any degree, between parameters `t0` and `t1` (Manim
/// `partial_bezier_points`): the point at `t0`, repeated, when `t1 <= t0`.
pub fn curve_partial(curve: &[P], t0: f64, t1: f64) -> Vec<P> {
    if t1 <= t0 {
        return vec![curve_point(curve, t0); curve.len()];
    }
    let (mut right, mut left) = (curve.to_vec(), curve.to_vec());
    de_casteljau(&mut right, t0, &mut left);
    de_casteljau(&mut right, if t0 >= 1.0 { 0.0 } else { (t1 - t0) / (1.0 - t0) }, &mut left);
    left
}

/// The curves split into `n` curves (Manim `bezier_remap`): curve `i` is cut into as many
/// equal pieces of its parameter as there are `k < n` with `k * count / n == i`, so the
/// earlier curves get more. The curves are of any degree.
pub fn remap(curves: &[Vec<P>], n: usize) -> Vec<Vec<P>> {
    let count = curves.len();
    if count == 0 {
        return vec![];
    }
    let mut factors = vec![0usize; count];
    for i in 0..n {
        factors[i * count / n] += 1;
    }
    curves
        .iter()
        .zip(factors)
        .flat_map(|(c, sf)| {
            (0..sf).map(move |k| curve_partial(c, k as f64 / sf as f64, (k + 1) as f64 / sf as f64))
        })
        .collect()
}

fn cubic_length(c: &[P; 4]) -> f64 {
    let mut length = 0.0;
    let mut last = c[0];
    for k in 1..=8 {
        let p = cubic_point(c, k as f64 / 8.0);
        length += p.sub(last).norm();
        last = p;
    }
    length
}

/// The cubics of control points, four for each curve; a rest of fewer than four is dropped.
fn cubics(points: &[P]) -> impl Iterator<Item = [P; 4]> + Clone + '_ {
    points.as_chunks::<4>().0.iter().copied()
}

/// The arc length of control points, four for each curve.
pub fn path_length(points: &[P]) -> f64 {
    cubics(points).map(|c| cubic_length(&c)).sum()
}

/// The part of control points (four for each curve) from proportion `a` to `b` of their
/// curves, counted by curve as `Path::partial` counts them (Manim's
/// `pointwise_become_partial`). An empty part has no points.
pub fn path_part(points: &[P], a: f64, b: f64) -> Vec<P> {
    let curves: Vec<[P; 4]> = cubics(points).collect();
    let Some(range) = part_range(curves.len(), a, b) else {
        return vec![];
    };
    curves.iter().enumerate().filter_map(|(i, c)| part_piece(i, c, range)).flatten().collect()
}

/// The proportion of the curves (counted by curve) at proportion `x` of the arc length of
/// curves of `lengths`. With no length, `x` itself.
fn by_length(lengths: &[f64], x: f64) -> f64 {
    let total: f64 = lengths.iter().sum();
    if total <= 0.0 {
        return x;
    }
    let mut run = 0.0;
    for (i, l) in lengths.iter().enumerate() {
        if run + l >= x * total || i + 1 == lengths.len() {
            let local = if *l > 0.0 { ((x * total - run) / l).clamp(0.0, 1.0) } else { 0.0 };
            return (i as f64 + local) / lengths.len() as f64;
        }
        run += l;
    }
    1.0
}

/// The curves `(lo, hi)` of the part from proportion `a` to `b` of a path of `total` curves,
/// counted by curve (`Path::partial`): none when the part is empty. An end within float noise of
/// the end of a curve is that end, so the part does not get a curve of no length from the noise of
/// `a` or `b`. The part is the whole path when `lo` ≤ 0 and `hi` ≥ `total`.
pub fn part_range(total: usize, a: f64, b: f64) -> Option<(f64, f64)> {
    let snap = |x: f64| if (x - x.round()).abs() < 1e-9 { x.round() } else { x };
    let (lo, hi) = (snap(a * total as f64), snap(b * total as f64));
    (total > 0 && hi > lo).then_some((lo, hi))
}

/// The part of curve `index` (counted over the whole path) of the curves `(lo, hi)`
/// ([`part_range`]), if it shows. As in Manim's `pointwise_become_partial`, the part keeps the
/// curves from `floor(lo)` to `floor(hi)`: when `hi` is the start of a curve, that curve is in the
/// part as a curve of no length (a square half drawn has three curves, not two).
pub fn part_piece(index: usize, curve: &[P; 4], (lo, hi): (f64, f64)) -> Option<[P; 4]> {
    let (c0, c1) = (index as f64, index as f64 + 1.0);
    (c1 > lo && c0 <= hi).then(|| cubic_partial(curve, (lo - c0).max(0.0), (hi - c0).min(1.0)))
}

/// The point at proportion `alpha` of the arc length of `curves` (Manim
/// `point_from_proportion`): none when there is no curve.
pub fn point_at_share(curves: impl Iterator<Item = [P; 4]> + Clone, alpha: f64) -> Option<P> {
    let total: f64 = curves.clone().map(|c| cubic_length(&c)).sum();
    let target = alpha.clamp(0.0, 1.0) * total;
    let mut run = 0.0;
    let mut end = None;
    for c in curves {
        let l = cubic_length(&c);
        if run + l >= target {
            let t = if l > 0.0 { (target - run) / l } else { 0.0 };
            return Some(cubic_point(&c, t.clamp(0.0, 1.0)));
        }
        run += l;
        end = Some(c[3]);
    }
    end
}

impl Subpath {
    /// A subpath through `points` joined by straight curves. A closed one always ends with a
    /// side back to the first point, of length zero when the last point is on the first, as
    /// Manim's `Polygram` does (`add_points_as_corners([*vertices, first_vertex])`).
    pub(crate) fn polyline(points: &[P], closed: bool) -> Subpath {
        let mut curves: Vec<[P; 3]> = points.windows(2).map(|w| straight(w[0], w[1])).collect();
        if closed && points.len() > 1 {
            curves.push(straight(points[points.len() - 1], points[0]));
        }
        Subpath { start: points[0], curves, closed }
    }

    /// Drops the last curves while they stay on the anchor before them (curves of length zero,
    /// as the closing curve of a boolean shape), keeping at least one: Manim's `align_points`
    /// (`get_nth_subpath`, with `np.allclose` at `atol = 1e-6`).
    fn drop_closing_points(&mut self) {
        let close = |p: P, q: P| (0..2).all(|i| (p[i] - q[i]).abs() <= 1e-6 + 1e-5 * q[i].abs());
        while self.curves.len() > 1 {
            let n = self.curves.len();
            let before = self.curves[n - 2][2];
            if self.curves[n - 1].iter().all(|&p| close(p, before)) {
                self.curves.pop();
            } else {
                break;
            }
        }
    }

    /// The last anchor.
    pub(crate) fn end(&self) -> P {
        self.curves.last().map_or(self.start, |c| c[2])
    }

    /// Each curve as `[a0, h0, h1, a1]`.
    pub(crate) fn tuples(&self) -> impl Iterator<Item = [P; 4]> + '_ {
        let mut last = self.start;
        self.curves.iter().map(move |c| {
            let t = [last, c[0], c[1], c[2]];
            last = c[2];
            t
        })
    }

    /// Splits curves until there are `count` (Manim's `insert_n_curves`: the splits are
    /// spread evenly over the existing curves).
    fn grow_to(&mut self, count: usize) {
        let current = self.curves.len();
        if current >= count {
            return;
        }
        let flat: Vec<P> =
            if current == 0 { vec![self.start] } else { self.tuples().flatten().collect() };
        let grown = insert_n_curves(&flat, count - current);
        self.start = grown[0];
        self.curves = grown.as_chunks::<4>().0.iter().map(|c| [c[1], c[2], c[3]]).collect();
    }
}

/// Control points with `n` more curves (Manim `insert_n_curves_to_point_list`): each curve
/// is cut into equal pieces, the earlier curves into more. Four points for each curve.
/// With no curves and a start point, the result is `n` point curves. With `n == 0`, the
/// points stay the same.
pub fn insert_n_curves(points: &[P], n: usize) -> Vec<P> {
    if n == 0 {
        return points.to_vec();
    }
    let count = points.len() / 4;
    if count == 0 {
        let p = points.first().copied().unwrap_or([0.0, 0.0]);
        return vec![p; 4 * n];
    }
    let curves: Vec<Vec<P>> = cubics(points).map(|c| c.to_vec()).collect();
    remap(&curves, count + n).concat()
}

impl Path {
    /// A path of one subpath.
    pub(crate) fn single(subpath: Subpath) -> Path {
        Path { subpaths: vec![subpath] }
    }

    /// A path through `points` joined by straight curves (Manim's `set_points_as_corners`).
    pub(crate) fn polyline(points: &[P], closed: bool) -> Path {
        if points.is_empty() {
            return Path::default();
        }
        Path::single(Subpath::polyline(points, closed))
    }

    /// True when the path has no points.
    pub fn is_empty(&self) -> bool {
        self.subpaths.is_empty()
    }

    /// Every anchor and handle (what Manim measures bounds from).
    pub(crate) fn points(&self) -> impl Iterator<Item = P> + '_ {
        self.subpaths.iter().flat_map(|s| {
            std::iter::once(s.start).chain(s.curves.iter().flat_map(|c| c.iter().copied()))
        })
    }

    /// Each curve as `[a0, h0, h1, a1]` (Manim's `get_cubic_bezier_tuples`).
    pub(crate) fn tuples(&self) -> Vec<[P; 4]> {
        self.subpaths.iter().flat_map(|s| s.tuples()).collect()
    }

    /// The first anchor.
    pub(crate) fn first_point(&self) -> Option<P> {
        self.subpaths.first().map(|s| s.start)
    }

    /// The last anchor.
    pub(crate) fn last_point(&self) -> Option<P> {
        self.subpaths.last().map(|s| s.end())
    }

    /// Manim's `is_closed`: the first and last points coincide.
    pub(crate) fn is_closed(&self) -> bool {
        match (self.first_point(), self.last_point()) {
            (Some(a), Some(b)) => a.sub(b).norm() < 1e-6,
            _ => false,
        }
    }

    /// Applies `f` to every point.
    pub(crate) fn map(&mut self, f: &impl Fn(P) -> P) {
        for s in &mut self.subpaths {
            s.start = f(s.start);
            for c in &mut s.curves {
                for p in c.iter_mut() {
                    *p = f(*p);
                }
            }
        }
    }

    /// Gives `a` and `b` the same number of subpaths and of curves in each, without
    /// changing their shapes. An empty path becomes a point at `centre_a` / `centre_b`. A
    /// subpath that pads a path is a point, closed as the subpath of the other path that it
    /// pairs with: in a morph, its first and last points stay equal, as in Manim, and the two
    /// ends of the morph have the same form.
    pub(crate) fn align(a: &mut Path, b: &mut Path, centre_a: P, centre_b: P) {
        if a.subpaths.len() == b.subpaths.len()
            && a.subpaths.iter().zip(&b.subpaths).all(|(x, y)| x.curves.len() == y.curves.len())
        {
            return;
        }
        let closed = |p: &Path| p.subpaths.iter().map(|s| s.closed).collect::<Vec<bool>>();
        let (closed_a, closed_b) = (closed(a), closed(b));
        let count = a.subpaths.len().max(b.subpaths.len()).max(1);
        for (path, centre, other) in
            [(&mut *a, centre_a, &closed_b), (&mut *b, centre_b, &closed_a)]
        {
            let last = path.last_point().unwrap_or(centre);
            while path.subpaths.len() < count {
                let closed = other.get(path.subpaths.len()).copied().unwrap_or(false);
                path.subpaths.push(Subpath { start: last, curves: vec![], closed });
            }
        }
        for (x, y) in a.subpaths.iter_mut().zip(b.subpaths.iter_mut()) {
            x.drop_closing_points();
            y.drop_closing_points();
            let n = x.curves.len().max(y.curves.len()).max(1);
            x.grow_to(n);
            y.grow_to(n);
        }
    }

    /// The same path with its points replaced, in the order of [`Path::points`]. Missing
    /// points keep their place.
    pub(crate) fn with_points(&self, points: &[P]) -> Path {
        let mut it = points.iter().copied();
        let mut next = |p: P| it.next().unwrap_or(p);
        let subpaths = self
            .subpaths
            .iter()
            .map(|s| Subpath {
                start: next(s.start),
                curves: s.curves.iter().map(|c| [next(c[0]), next(c[1]), next(c[2])]).collect(),
                closed: s.closed,
            })
            .collect();
        Path { subpaths }
    }

    /// The path between aligned paths `a` and `b` at `t`, each point placed by
    /// `f(start, end, t)` (an arc instead of a straight line).
    pub(crate) fn lerp_by(a: &Path, b: &Path, t: f64, f: impl Fn(P, P, f64) -> P) -> Path {
        if t >= 1.0 {
            return b.clone();
        }
        let subpaths = a
            .subpaths
            .iter()
            .zip(&b.subpaths)
            .map(|(x, y)| Subpath {
                start: f(x.start, y.start, t),
                curves: x
                    .curves
                    .iter()
                    .zip(&y.curves)
                    .map(|(p, q)| [f(p[0], q[0], t), f(p[1], q[1], t), f(p[2], q[2], t)])
                    .collect(),
                closed: x.closed && y.closed,
            })
            .collect();
        Path { subpaths }
    }

    /// The path between aligned paths `a` and `b` at `t` (see [`Path::align`]).
    pub(crate) fn lerp(a: &Path, b: &Path, t: f64) -> Path {
        if t >= 1.0 {
            return b.clone();
        }
        let subpaths = a
            .subpaths
            .iter()
            .zip(&b.subpaths)
            .map(|(x, y)| Subpath {
                start: x.start.lerp(y.start, t),
                curves: x
                    .curves
                    .iter()
                    .zip(&y.curves)
                    .map(|(p, q)| [p[0].lerp(q[0], t), p[1].lerp(q[1], t), p[2].lerp(q[2], t)])
                    .collect(),
                closed: x.closed && y.closed,
            })
            .collect();
        Path { subpaths }
    }

    /// The same path drawn the other way (Manim `reverse_direction`): the last point first.
    pub(crate) fn reversed(&self) -> Path {
        let subpaths = self
            .subpaths
            .iter()
            .rev()
            .map(|s| {
                let tuples: Vec<[P; 4]> = s.tuples().collect();
                Subpath {
                    start: s.end(),
                    curves: tuples.iter().rev().map(|t| [t[2], t[1], t[0]]).collect(),
                    closed: s.closed,
                }
            })
            .collect();
        Path { subpaths }
    }

    /// The part of the path from proportion `a` to `b` of its curves, counted by curve
    /// as Manim's `pointwise_become_partial` does (what `Create` draws).
    pub(crate) fn partial(&self, a: f64, b: f64) -> Path {
        let total: usize = self.subpaths.iter().map(|s| s.curves.len()).sum();
        let Some((lo, hi)) = part_range(total, a, b) else {
            let p = self.first_point().unwrap_or_default();
            return Path::single(Subpath { start: p, curves: vec![], closed: false });
        };
        if lo <= 0.0 && hi >= total as f64 {
            return self.clone();
        }
        let mut out = Path::default();
        let mut index = 0usize;
        for s in &self.subpaths {
            // A part that is not the whole path is open.
            let mut piece: Option<Subpath> = None;
            for tuple in s.tuples() {
                if let Some(part) = part_piece(index, &tuple, (lo, hi)) {
                    piece
                        .get_or_insert(Subpath { start: part[0], curves: vec![], closed: false })
                        .curves
                        .push([part[1], part[2], part[3]]);
                }
                index += 1;
            }
            out.subpaths.extend(piece);
        }
        out
    }

    /// The point at proportion `alpha` of the arc length (Manim
    /// `point_from_proportion`).
    pub(crate) fn point_from_proportion(&self, alpha: f64) -> P {
        let tuples = self.tuples();
        point_at_share(tuples.iter().copied(), alpha)
            .unwrap_or_else(|| self.first_point().unwrap_or_default())
    }

    /// The part between proportions `a` and `b` of the path's arc length (Manim's
    /// `get_subcurve` with equal lengths, used for dashes).
    pub(crate) fn subcurve(&self, a: f64, b: f64) -> Path {
        let lengths: Vec<f64> = self.tuples().iter().map(cubic_length).collect();
        let mut piece = self.partial(by_length(&lengths, a), by_length(&lengths, b));
        for s in &mut piece.subpaths {
            s.closed = false;
        }
        piece
    }
}

/// The real roots of the polynomial of `coefficients` (the lowest power first), by the
/// Durand-Kerner method: 500 steps from the powers of 0.4 + 0.9i. A root is real when its
/// imaginary part is below 1e-7.
pub fn real_roots(coefficients: &[f64]) -> Vec<f64> {
    type Z = [f64; 2];
    let mut c = coefficients;
    while c.len() > 1 && c[c.len() - 1] == 0.0 {
        c = &c[..c.len() - 1];
    }
    if c.len() < 2 {
        return vec![];
    }
    let degree = c.len() - 1;
    let lead = c[degree];
    let monic: Vec<f64> = c.iter().map(|x| x / lead).collect();
    let mul = |a: Z, b: Z| -> Z { [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]] };
    let div = |a: Z, b: Z| -> Z {
        let d = b[0] * b[0] + b[1] * b[1];
        [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]
    };
    let eval = |z: Z| -> Z {
        let mut r = [1.0, 0.0];
        for i in (0..degree).rev() {
            let rz = mul(r, z);
            r = [rz[0] + monic[i], rz[1]];
        }
        r
    };
    let mut roots: Vec<Z> =
        (0..degree).map(|i| (0..i).fold([1.0, 0.0], |z, _| mul(z, [0.4, 0.9]))).collect();
    for _ in 0..500 {
        roots = roots
            .iter()
            .enumerate()
            .map(|(i, &r)| {
                let d = roots
                    .iter()
                    .enumerate()
                    .filter(|&(j, _)| j != i)
                    .fold([1.0, 0.0], |d, (_, s)| mul(d, [r[0] - s[0], r[1] - s[1]]));
                let step = div(eval(r), d);
                [r[0] - step[0], r[1] - step[1]]
            })
            .collect();
    }
    roots.into_iter().filter(|r| r[1].abs() < 1e-7).map(|r| r[0]).collect()
}

/// The proportions `t` from 0 to 1 where the curve of `control_points` passes through
/// `point`, rounded to `round_to` (Manim `proportions_along_bezier_curve_for_point`).
pub fn proportions_along_bezier_curve_for_point(
    point: P,
    control_points: &[P],
    round_to: f64,
) -> Vec<f64> {
    let Some(n) = control_points.len().checked_sub(1) else {
        return vec![];
    };
    let digits = js_round((1.0 / round_to).log10());
    let scale = 10f64.powf(digits);
    let rounded = |x: f64| js_round(x * scale) / scale;
    let mut per_axis: Vec<Vec<f64>> = vec![];
    for dim in 0..2 {
        let coords: Vec<f64> = control_points.iter().map(|p| p[dim]).collect();
        let mut terms = vec![0.0; n + 1];
        for (k, term) in terms.iter_mut().enumerate() {
            let mut sum = 0.0;
            for (i, &coord) in coords.iter().enumerate().take(k + 1) {
                let sign = if (k - i) % 2 == 0 { 1.0 } else { -1.0 };
                sum += choose(k as f64, i as f64) * sign * coord;
            }
            *term = choose(n as f64, k as f64) * sum;
        }
        terms[0] -= point[dim];
        if terms.iter().all(|&x| x == 0.0) {
            continue;
        }
        per_axis.push(real_roots(&terms).into_iter().map(rounded).collect());
    }
    let Some((first, others)) = per_axis.split_first() else {
        return vec![];
    };
    let mut common: Vec<f64> = vec![];
    for &r in first {
        if common.contains(&r) {
            continue;
        }
        if others.iter().all(|a| a.contains(&r)) && (0.0..=1.0).contains(&r) {
            common.push(r);
        }
    }
    common.sort_by(f64::total_cmp);
    common
}

/// The points at progress `alpha` between `starts` and `ends` on arcs of `arc_angle`
/// (counter-clockwise for a positive angle; a straight line below 0.01 radians).
pub fn arc_path(starts: &[P], ends: &[P], alpha: f64, arc_angle: f64) -> Vec<P> {
    let straight = arc_angle.abs() < 0.01;
    starts
        .iter()
        .enumerate()
        .map(|(i, &p)| {
            let q = ends.get(i).copied().unwrap_or(p);
            if straight {
                return lerp_point(p, q, alpha);
            }
            let v = [q[0] - p[0], q[1] - p[1]];
            let mut center = [p[0] + v[0] / 2.0, p[1] + v[1] / 2.0];
            if arc_angle != std::f64::consts::PI {
                let k = 1.0 / (arc_angle / 2.0).tan();
                center = [center[0] - (v[1] / 2.0) * k, center[1] + (v[0] / 2.0) * k];
            }
            rotate_vector_about(p, alpha * arc_angle, center)
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_real_roots_of_a_cubic() {
        // (x - 1)(x - 2)(x + 3) = x³ - 7x + 6, and x² + 1 has no real root.
        let mut roots = real_roots(&[6.0, -7.0, 0.0, 1.0]);
        roots.sort_by(f64::total_cmp);
        assert_eq!(roots.len(), 3);
        for (r, want) in roots.iter().zip([-3.0, 1.0, 2.0]) {
            assert!((r - want).abs() < 1e-9, "{roots:?}");
        }
        assert!(real_roots(&[1.0, 0.0, 1.0]).is_empty());
        assert!(real_roots(&[5.0, 0.0]).is_empty());
    }

    #[test]
    fn align_and_lerp() {
        let mut a = Path::polyline(&[[0.0, 0.0], [1.0, 0.0]], false);
        let mut b = Path::polyline(&[[0.0, 1.0], [1.0, 1.0], [2.0, 1.0], [3.0, 1.0]], false);
        Path::align(&mut a, &mut b, [0.0, 0.0], [0.0, 0.0]);
        assert_eq!(a.subpaths[0].curves.len(), 3);
        let mid = Path::lerp(&a, &b, 0.5);
        assert_eq!(mid.first_point(), Some([0.0, 0.5]));
        assert_eq!(mid.last_point(), Some([2.0, 0.5]));
    }

    #[test]
    fn insert_n_curves_splits_evenly() {
        let line = Path::polyline(&[[0.0, 0.0], [1.0, 0.0]], false);
        let flat: Vec<P> = line.tuples().into_iter().flatten().collect();
        let grown = insert_n_curves(&flat, 2);
        assert_eq!(grown.len(), 12);
        assert_eq!(grown[0], [0.0, 0.0]);
        assert_eq!(grown[11], [1.0, 0.0]);
        assert_eq!(insert_n_curves(&flat, 0), flat);
        assert_eq!(insert_n_curves(&[[2.0, 3.0]], 2).len(), 8);
    }

    #[test]
    fn align_drops_closing_curves_of_length_zero() {
        // Manim's align_points drops the last curves that stay on the anchor before them.
        let mut a =
            Path::polyline(&[[0.0, 0.0], [1.0, 0.0], [1.0, 1.0], [0.0, 0.0], [0.0, 0.0]], false);
        let mut b = Path::polyline(&[[0.0, 1.0], [1.0, 1.0], [2.0, 1.0], [3.0, 1.0]], false);
        Path::align(&mut a, &mut b, [0.0, 0.0], [0.0, 0.0]);
        assert_eq!(a.subpaths[0].curves.len(), 3);
        assert_eq!(b.subpaths[0].curves.len(), 3);
    }

    #[test]
    fn partial_halves() {
        let p = Path::polyline(&[[0.0, 0.0], [1.0, 0.0], [2.0, 0.0]], false);
        let half = p.partial(0.0, 0.5);
        assert_eq!(half.last_point(), Some([1.0, 0.0]));
        let q = p.subcurve(0.25, 0.75);
        assert!((q.first_point().unwrap()[0] - 0.5).abs() < 1e-9);
    }

    #[test]
    fn partial_ends_with_a_curve_of_no_length_at_a_curve_start() {
        // Manim: a square from 0 to 0.5 has three curves, the third one a point at (-1, -1).
        let p = Path::polyline(&[[1.0, 1.0], [-1.0, 1.0], [-1.0, -1.0], [1.0, -1.0]], true);
        let half = p.partial(0.0, 0.5);
        assert_eq!(half.subpaths[0].curves.len(), 3);
        assert_eq!(half.subpaths[0].curves[2], [[-1.0, -1.0]; 3]);
        // At 0.75 the fourth curve is a point at (1, -1).
        let most = p.partial(0.0, 0.75);
        assert_eq!(most.subpaths[0].curves.len(), 4);
        assert_eq!(most.subpaths[0].curves[3], [[1.0, -1.0]; 3]);
    }

    #[test]
    fn curves_of_any_degree() {
        let quad = [[0.0, 0.0], [1.0, 2.0], [2.0, 0.0]];
        assert_eq!(curve_point(&quad, 0.5), [1.0, 1.0]);
        let halves = curve_split(&quad, 0.5);
        assert_eq!(
            halves,
            [[0.0, 0.0], [0.5, 1.0], [1.0, 1.0], [1.0, 1.0], [1.5, 1.0], [2.0, 0.0]]
        );
        assert_eq!(curve_partial(&quad, 0.0, 0.5), halves[..3]);
        assert_eq!(curve_partial(&quad, 1.0, 1.0), [[2.0, 0.0]; 3]);
        let cubic = [[0.0, 0.0], [1.0, 1.0], [2.0, 1.0], [3.0, 0.0]];
        assert_eq!(curve_partial(&cubic, 0.25, 0.75), cubic_partial(&cubic, 0.25, 0.75));
    }

    #[test]
    fn remap_gives_the_earlier_curves_more() {
        let a = vec![[0.0, 0.0], [1.0, 0.0]];
        let b = vec![[1.0, 0.0], [1.0, 1.0]];
        let out = remap(&[a, b], 3);
        assert_eq!(
            out,
            [
                vec![[0.0, 0.0], [0.5, 0.0]],
                vec![[0.5, 0.0], [1.0, 0.0]],
                vec![[1.0, 0.0], [1.0, 1.0]]
            ]
        );
    }

    #[test]
    fn length_and_part_by_curves() {
        // A line of length 1, then one of length 3.
        let line = |a: P, b: P| [a, a.lerp(b, 1.0 / 3.0), a.lerp(b, 2.0 / 3.0), b];
        let points: Vec<P> = [line([0.0, 0.0], [1.0, 0.0]), line([1.0, 0.0], [4.0, 0.0])].concat();
        assert!((path_length(&points) - 4.0).abs() < 1e-12);
        // Half of two curves is the first one, and a point curve at the start of the second.
        let part = path_part(&points, 0.0, 0.5);
        assert_eq!(part.len(), 8);
        assert_eq!(part[3], [1.0, 0.0]);
        assert_eq!(part[4..], [[1.0, 0.0]; 4]);
        let late = path_part(&points, 0.75, 1.0);
        assert!((late[0][0] - 2.5).abs() < 1e-12 && late[3] == [4.0, 0.0]);
        assert!(path_part(&points, 0.5, 0.5).is_empty());
    }
}
