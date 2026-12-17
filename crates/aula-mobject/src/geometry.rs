//! Plain geometry: 2-D points and their arithmetic.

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
/// coordinate, with Kahan summation). The label point and the graph layouts use it, so they
/// give the numbers of the TypeScript that they replace: their cells and steps can tie.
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

#[cfg(test)]
mod tests {
    use super::*;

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
        // The point of the TypeScript `polylabel` that this replaces.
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
