//! The key shapes of a leaf that code changes: which steps of a play the scene keeps.
//!
//! The engine runs such a play in steps of 1/240 second ([`aula_stage::chapter::STEPS`]), and
//! the recorder gives each new look of the leaf to a [`Thinning`], with its place: the progress of
//! the play. The painter draws a line between two keys. So the thinning keeps only the steps that
//! a line between the keys around them does not give within [`POINT_ERROR`] and [`PAINT_ERROR`].
//!
//! **One pass.** The thinning looks at each step one time, when it comes, and keeps no step that
//! it leaves out. For each number of the shape, it knows the slopes of the lines from the last key
//! that pass near enough to all the steps after it. A step on such a line can end the line. When a
//! step is not on one, the step before it is a key, and a new line starts there. So the time grows
//! with the steps, and the memory with the keys.
//!
//! **A step of the shape.** There is a line between two looks only when they have the same paths,
//! the same number of points in each path, open or closed, and the same letter ([`aula_mobject::Mob::letter`]).
//! Else the shape changes in one step: the key before it has [`ShapeKey::step`]. No rule looks at
//! the distance: a jump of a function is a line of 1/240 second.

use crate::record::{Bez, Look};
use crate::scene::{Outlines, Paint, ShapeKey};

/// The most that x or y of a point (a vertex or a handle) or the width of a stroke may be from the
/// shape that the code drew, in pixels: so a point is at most 0.1 pixels away.
pub(crate) const POINT_ERROR: f64 = 0.1 * std::f64::consts::FRAC_1_SQRT_2;
/// The most that a colour channel or an opacity may be from that of the code (0 to 1): a quarter
/// of one level of an 8-bit channel.
pub(crate) const PAINT_ERROR: f64 = 0.001;

/// The most that x or y of a corner of the camera frame, or of the view of the zoomed camera, may be from that
/// of the code, in pixels: the screen shows this part larger, up to ten times in a close view, and the error with it.
pub(crate) const VIEW_ERROR: f64 = POINT_ERROR / 10.0;

/// To 0.001: the points of a path. The player halves a curve until its handles are within
/// 0.1 px of the chord, as Cairo does, and some curves are near that limit: the handles of the
/// halves of Manim's `Arc` are 0.0965 px from their chords. Points rounded to 0.01 px move them
/// past 0.1, and the player draws more chords than Cairo (#470).
pub(crate) fn r3(x: f64) -> f64 {
    (x * 1000.0).round() / 1000.0 + 0.0
}
pub(crate) fn r4(x: f64) -> f64 {
    (x * 10000.0).round() / 10000.0 + 0.0
}

/// A look as numbers, each in the unit of its error: the points of its paths, then its paint.
#[derive(Clone, Default)]
struct Numbers {
    /// The number of points of each path and whether it is closed, then the letter.
    form: Vec<u64>,
    values: Vec<f64>,
}

impl Numbers {
    /// Reads `look`, whose points have the error `point_error`.
    fn read(&mut self, look: &Look, point_error: f64) {
        self.form.clear();
        self.values.clear();
        for path in &look.paths {
            let before = self.values.len();
            path.points(|p| self.values.extend(p.map(|x| x / point_error)));
            self.form.extend([(self.values.len() - before) as u64, u64::from(path.closed)]);
        }
        self.form.push(look.letter);
        self.values.extend(look.fill.iter().chain(&look.stroke[..4]).map(|x| x / PAINT_ERROR));
        self.values.push(look.stroke[4] / POINT_ERROR);
    }
}

/// The slopes of the lines from the last key that are near enough to each step after it, for one
/// number.
#[derive(Clone, Copy)]
struct Slopes {
    least: f64,
    most: f64,
}

impl Slopes {
    const ALL: Slopes = Slopes { least: f64::NEG_INFINITY, most: f64::INFINITY };
}

/// The key shapes of one leaf in one play, while its steps come ([the module](self)).
pub(crate) struct Thinning {
    keys: Vec<ShapeKey>,
    /// The look and the place of the last key.
    key: Numbers,
    key_at: f64,
    /// The look and the place of the last step.
    now: Numbers,
    now_at: f64,
    slopes: Vec<Slopes>,
    /// The numbers of the step that comes, kept for its memory.
    next: Numbers,
    /// The most that a point may be from that of the code: [`POINT_ERROR`] or [`VIEW_ERROR`].
    point_error: f64,
    /// Each step is a key (a recording for the tests: [`crate::Recording::oracle`]).
    every: bool,
}

/// The key of `look` at `at`.
fn key(at: f64, look: &Look, pool: &mut Outlines) -> ShapeKey {
    ShapeKey { at, step: false, outline: pool.add(&look.paths), paint: paint_of(look) }
}

/// The paint of a look as the scene stores it.
pub(crate) fn paint_of(look: &Look) -> Paint {
    let mut paint = [0.0; 9];
    for (to, from) in paint.iter_mut().zip(look.fill.iter().chain(&look.stroke)) {
        *to = *from as f32;
    }
    paint
}

impl Thinning {
    /// The keys of a leaf that has `look` at `at`, each point at most `point_error` from that of the
    /// code on each axis.
    pub(crate) fn new(
        at: f64,
        look: &Look,
        point_error: f64,
        every: bool,
        pool: &mut Outlines,
    ) -> Thinning {
        let mut numbers = Numbers::default();
        numbers.read(look, point_error);
        Thinning {
            keys: vec![key(at, look, pool)],
            slopes: vec![Slopes::ALL; numbers.values.len()],
            now: numbers.clone(),
            now_at: at,
            next: Numbers::default(),
            key: numbers,
            key_at: at,
            point_error,
            every,
        }
    }

    /// The place of the last step.
    pub(crate) fn at(&self) -> f64 {
        self.now_at
    }

    /// The leaf has `look` at `at`, after the last step, where it had the look `last`.
    pub(crate) fn step(&mut self, at: f64, look: &Look, last: &Look, pool: &mut Outlines) {
        self.next.read(look, self.point_error);
        let line = self.next.form == self.now.form;
        if self.now_at > self.key_at && (self.every || !line || !self.fits(at)) {
            self.keep(last, pool);
        }
        std::mem::swap(&mut self.now, &mut self.next);
        self.now_at = at;
        if line {
            self.narrow();
        } else {
            self.keys.last_mut().expect("the first key").step = true;
            self.keep(look, pool);
        }
    }

    /// The keys, when the last step had the look `last`.
    pub(crate) fn end(mut self, last: &Look, pool: &mut Outlines) -> Vec<ShapeKey> {
        if self.now.values != self.key.values {
            self.keep(last, pool);
        }
        self.keys
    }

    /// The number of its keys.
    pub(crate) fn keys(&self) -> usize {
        self.keys.len()
    }

    /// The bytes of its keys and its buffers.
    pub(crate) fn bytes(&self) -> usize {
        size_of::<ShapeKey>() * self.keys.len()
            + (3 * size_of::<f64>() + size_of::<Slopes>()) * self.slopes.len()
    }

    /// Whether the line from the last key to the step that comes at `at` is near enough to each
    /// step between them.
    fn fits(&self, at: f64) -> bool {
        let length = at - self.key_at;
        let numbers = self.key.values.iter().zip(&self.next.values).zip(&self.slopes);
        numbers.fold(true, |fits, ((from, to), slopes)| {
            let slope = (to - from) / length;
            fits & (slope >= slopes.least) & (slope <= slopes.most)
        })
    }

    /// The last step is a key, with the look `last`.
    fn keep(&mut self, last: &Look, pool: &mut Outlines) {
        self.keys.push(key(self.now_at, last, pool));
        self.key.clone_from(&self.now);
        self.key_at = self.now_at;
        self.slopes.clear();
        self.slopes.resize(self.key.values.len(), Slopes::ALL);
    }

    /// Leaves only the slopes that are near enough to the last step.
    fn narrow(&mut self) {
        let length = self.now_at - self.key_at;
        let numbers = self.key.values.iter().zip(&self.now.values);
        for (slopes, (from, to)) in self.slopes.iter_mut().zip(numbers) {
            let move_ = to - from;
            slopes.least = slopes.least.max((move_ - 1.0) / length);
            slopes.most = slopes.most.min((move_ + 1.0) / length);
        }
    }
}

/// A base path narrower than this (pixels) on an axis is not scaled on that axis.
const MIN_BASE: f64 = 4.0;
/// The smallest scale of a path that is stored as another one, scaled.
const MIN_SCALE: f64 = 0.05;
/// The largest scale of a path that is stored as another one, scaled.
const MAX_SCALE: f64 = 20.0;

/// Per-axis scale and offset that map path `a` onto `b`, if `b` is `a` moved and
/// scaled (positive scales).
pub(crate) fn fit(a: &[Bez], b: &[Bez]) -> Option<[f64; 4]> {
    if a.len() != b.len()
        || a.iter().zip(b).any(|(p, q)| p.v.len() != q.v.len() || p.closed != q.closed)
    {
        return None;
    }
    let bounds = |paths: &[Bez], axis: usize| {
        let values = paths.iter().flat_map(|p| p.v.iter().map(move |v| v[axis]));
        values.fold((f64::INFINITY, f64::NEG_INFINITY), |(lo, hi), x| (lo.min(x), hi.max(x)))
    };
    let mut m = [1.0, 1.0, 0.0, 0.0];
    for axis in 0..2 {
        let (a0, a1) = bounds(a, axis);
        let (b0, b1) = bounds(b, axis);
        // A base only a few pixels across (a shape growing from a point) is rounded in
        // the file; scaling it up would scale the rounding too and misplace the shape.
        let scale = if a1 - a0 > MIN_BASE { (b1 - b0) / (a1 - a0) } else { 1.0 };
        if !(MIN_SCALE..=MAX_SCALE).contains(&scale) {
            return None;
        }
        m[axis] = scale;
        m[2 + axis] = b0 - scale * a0;
    }
    let close = |x: f64, y: f64| (x - y).abs() < 0.01;
    for (p, q) in a.iter().zip(b) {
        for k in 0..p.v.len() {
            for axis in 0..2 {
                let (s, t) = (m[axis], m[2 + axis]);
                if !close(s * p.v[k][axis] + t, q.v[k][axis])
                    || !close(s * p.i[k][axis], q.i[k][axis])
                    || !close(s * p.o[k][axis], q.o[k][axis])
                {
                    return None;
                }
            }
        }
    }
    Some(m)
}
