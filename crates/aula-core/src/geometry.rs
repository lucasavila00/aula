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
