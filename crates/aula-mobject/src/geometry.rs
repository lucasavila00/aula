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

#[cfg(test)]
mod tests {
    use super::*;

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
