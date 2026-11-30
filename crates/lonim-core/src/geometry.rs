//! Plain geometry: 2-D points and the segment tests of the layout audit (a port of
//! `lonim/geometry.py`).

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

/// A box as (centre x, centre y, half width, half height).
pub type HalfBox = (f64, f64, f64, f64);

/// True when `point` lies inside `rect` grown by `margin` on every side.
pub fn near_box(point: P, rect: HalfBox, margin: f64) -> bool {
    let (x, y, hw, hh) = rect;
    (point[0] - x).abs() < hw + margin && (point[1] - y).abs() < hh + margin
}

/// True when the segment `start`→`end` passes through the interior of `rect` (exact
/// clip, so a long line cannot step over a small label).
pub fn crosses_box(start: P, end: P, rect: HalfBox) -> bool {
    let (x, y, hw, hh) = rect;
    let (mut t0, mut t1) = (0.0f64, 1.0f64);
    for (p0, d, lo, hi) in [
        (start[0], end[0] - start[0], x - hw, x + hw),
        (start[1], end[1] - start[1], y - hh, y + hh),
    ] {
        if d.abs() < 1e-12 {
            if !(lo < p0 && p0 < hi) {
                return false;
            }
            continue;
        }
        let (a, b) = ((lo - p0) / d, (hi - p0) / d);
        let (a, b) = if a < b { (a, b) } else { (b, a) };
        t0 = t0.max(a);
        t1 = t1.min(b);
    }
    t0 < t1
}

/// `(start, end)` of each cubic Bézier `[a0, h0, h1, a1]` that is drawn straight: both
/// handles within `tolerance` of the chord. Curves (arcs, circles) are left out.
pub fn straight_pieces(curves: &[[P; 4]], tolerance: f64) -> Vec<(P, P)> {
    let mut out = Vec::new();
    for &[a0, h0, h1, a1] in curves {
        let (dx, dy) = (a1[0] - a0[0], a1[1] - a0[1]);
        let length = dx.hypot(dy);
        if length < 1e-3 {
            continue;
        }
        let off = |h: P| ((h[0] - a0[0]) * dy - (h[1] - a0[1]) * dx).abs() / length;
        if off(h0) < tolerance && off(h1) < tolerance {
            out.push((a0, a1));
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn crossing() {
        let rect = (0.0, 0.0, 1.0, 0.5);
        assert!(crosses_box([-2.0, 0.0], [2.0, 0.0], rect));
        assert!(!crosses_box([-2.0, 1.0], [2.0, 1.0], rect));
        assert!(!crosses_box([-2.0, 0.0], [-1.5, 0.0], rect));
        assert!(near_box([1.05, 0.0], rect, 0.1));
    }

    #[test]
    fn straight_only() {
        let line = [[0.0, 0.0], [1.0, 0.0], [2.0, 0.0], [3.0, 0.0]];
        let arc = [[0.0, 0.0], [0.0, 1.0], [1.0, 1.0], [1.0, 0.0]];
        assert_eq!(straight_pieces(&[line, arc], 0.01).len(), 1);
    }
}
