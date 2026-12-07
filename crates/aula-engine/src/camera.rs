//! The camera modes (#762, #777): how the picture of a chapter moves while the chapter plays.
//!
//! A picture that does not move for more than a few seconds looks dead, so each chapter chooses
//! a **camera mode** (`defineChapter({ camera })`). The mode moves the content of the chapter
//! with a camera: a scale about the centre of the frame, or a small shift. The chrome (the card
//! and the docked heading) does not move.
//!
//! Each mode is a **slow periodic pulse** with a fixed period and a fixed amplitude:
//!
//! - **A function of the time only.** The view of the camera is a function of the time since
//!   the chapter starts ([`pulse`]). The length of the chapter, the moves, the holds and the
//!   clips do not change it. A short chapter and a long chapter move the same at the same time.
//! - **Smooth.** A pulse is a raised cosine (rest, most, rest) and a sway is a cosine about
//!   the rest. Each chapter starts at rest, with no speed: a sway goes to its first side on a
//!   half cosine ([`CameraMode::start`]). The card of the next chapter covers the cut.
//! - **Bounded.** The camera never goes past the most of its mode ([`CameraMode::most`]). The
//!   checks of `aula check` use these views.
//!
//! The Lottie file has a key at each rest and at each most ([`keys`]), with the Bézier ease of a
//! sine between them ([`EASE`], [`EASE_OUT`], [`EASE_IN`]): velato and lottie-web draw the same curve.
//!
//! [`MODES`] has the values of each mode: tune them there.

use std::f64::consts::PI;

/// How the camera of a mode moves.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    /// No motion.
    Still,
    /// A raised cosine: from rest to the most and back to rest, in each period.
    Pulse,
    /// A sine: from rest to one side, to the other side, and back to rest, in each period.
    Sway,
}

/// A camera mode: a named periodic motion of the camera.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CameraMode {
    /// The name that `defineChapter({ camera })` gives.
    pub name: &'static str,
    /// How the camera moves.
    pub shape: Shape,
    /// The scale at the most of the motion, above 1: `0.04` is 4 % larger.
    pub zoom: f64,
    /// The shift of the content at the most of the motion, in frame units (x to the right, y
    /// up). A sway goes to this side and to the other side.
    pub shift: [f64; 2],
    /// The time of one cycle, in seconds.
    pub period: f64,
}

/// The camera modes. Tune the values here: each command draws and checks with them.
pub const MODES: [CameraMode; 4] = [
    // A slow push-in and back: 1.00, 1.04, 1.00 in 12 s.
    CameraMode {
        name: "push-in",
        shape: Shape::Pulse,
        zoom: 0.04,
        shift: [0.0, 0.0],
        period: 12.0,
    },
    // A slow move from side to side: 0, +0.25, 0, -0.25, 0 units in 16 s (0.25 units is about 2 %
    // of the width of the frame).
    CameraMode { name: "drift", shape: Shape::Sway, zoom: 0.0, shift: [0.25, 0.0], period: 16.0 },
    // A smaller, quicker pulse than push-in: 1.00, 1.02, 1.00 in 6 s.
    CameraMode { name: "breathe", shape: Shape::Pulse, zoom: 0.02, shift: [0.0, 0.0], period: 6.0 },
    // No motion: the frames of a chapter with no camera.
    CameraMode { name: "off", shape: Shape::Still, zoom: 0.0, shift: [0.0, 0.0], period: 1.0 },
];

/// The ease from one extreme of a raised cosine to the next (from rest to the most, or back), as the cubic Bézier of a Lottie keyframe: the handle out of the first key
/// (`x1`, `y1`) and the handle into the next (`x2`, `y2`). It has no speed at each key.
pub const EASE: [f64; 4] = [0.37, 0.0, 0.63, 1.0];

/// The ease of a quarter of a sine from rest to one side: full speed at rest, no speed at the
/// side.
pub const EASE_OUT: [f64; 4] = [0.61, 1.0, 0.88, 1.0];

/// The ease of a quarter of a sine from one side back to rest: no speed at the side, full speed
/// at rest.
pub const EASE_IN: [f64; 4] = [0.12, 0.0, 0.39, 0.0];

impl CameraMode {
    /// The mode of `name`, if there is one.
    pub fn named(name: &str) -> Option<&'static CameraMode> {
        MODES.iter().find(|m| m.name == name)
    }

    /// The mode with no motion.
    pub fn off() -> &'static CameraMode {
        &MODES[3]
    }

    /// The names of the modes, as a list for a message: `push-in`, `drift`, ….
    pub fn names() -> String {
        MODES.iter().map(|m| format!("`{}`", m.name)).collect::<Vec<_>>().join(", ")
    }

    /// The views at the most of the motion: one for a pulse, the two sides for a sway, none
    /// for a mode with no motion.
    pub fn most(&self) -> Vec<View> {
        match self.shape {
            Shape::Still => vec![],
            Shape::Pulse => vec![self.at(1.0)],
            Shape::Sway => vec![self.at(1.0), self.at(-1.0)],
        }
    }

    /// The time, in seconds, that a sway takes from rest to its first side: a half cosine with
    /// no speed at rest. Its speed and its acceleration at the side are those of the sway that
    /// follows. 0 for the other shapes, which start at rest by themselves.
    pub fn start(&self) -> f64 {
        if self.shape == Shape::Sway { self.period / (2.0 * 2.0_f64.sqrt()) } else { 0.0 }
    }

    /// The view at `amount` of the most (-1 to 1).
    fn at(&self, amount: f64) -> View {
        View { zoom: amount * self.zoom, shift: [amount * self.shift[0], amount * self.shift[1]] }
    }
}

/// The view of the camera of `mode`, `seconds` after the chapter starts: the exact curve that
/// the keys of [`keys`] follow.
pub fn pulse(mode: &CameraMode, seconds: f64) -> View {
    let phase = 2.0 * PI * seconds / mode.period;
    let start = mode.start();
    match mode.shape {
        Shape::Still => View::default(),
        Shape::Pulse => mode.at((1.0 - phase.cos()) / 2.0),
        Shape::Sway if seconds < start => mode.at((1.0 - (PI * seconds / start).cos()) / 2.0),
        Shape::Sway => mode.at((2.0 * PI * (seconds - start) / mode.period).cos()),
    }
}

/// What the camera does to the content: `p` goes to `(1 + zoom) p + shift`, in frame units
/// from the centre of the frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct View {
    /// The scale above 1.
    pub zoom: f64,
    /// The shift, in frame units (y up).
    pub shift: [f64; 2],
}

impl View {
    /// Where the camera puts point `p`.
    pub fn apply(&self, p: [f64; 2]) -> [f64; 2] {
        [(1.0 + self.zoom) * p[0] + self.shift[0], (1.0 + self.zoom) * p[1] + self.shift[1]]
    }

    fn lerp(&self, to: &View, e: f64) -> View {
        let mix = |a: f64, b: f64| a + (b - a) * e;
        View {
            zoom: mix(self.zoom, to.zoom),
            shift: [mix(self.shift[0], to.shift[0]), mix(self.shift[1], to.shift[1])],
        }
    }
}

/// One key of the camera: its view at an output frame, and the ease to the next key.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    /// The output frame.
    pub frame: i64,
    /// The view there.
    pub view: View,
    /// The ease from this key to the next ([`EASE`], [`EASE_OUT`] or [`EASE_IN`]).
    pub ease: [f64; 4],
}

/// The keys of the camera of mode `mode` for a chapter of `end` output frames at `fps`: a key
/// at each rest and at each most (and at each crossing of a sway), from frame 0 to the first key at or after `end`. None for
/// `off`, or for a chapter with no frames.
pub fn keys(mode: &CameraMode, end: i64, fps: f64) -> Vec<Key> {
    if mode.shape == Shape::Still || end < 1 {
        return vec![];
    }
    // The time from one extreme to the next: half a period.
    let half = mode.period * fps / 2.0;
    let frame = |t: f64| t.round() as i64;
    let mut keys = vec![];
    match mode.shape {
        Shape::Still => {}
        Shape::Pulse => {
            for k in 0.. {
                let at = frame(k as f64 * half);
                let view = if k % 2 == 0 { View::default() } else { mode.at(1.0) };
                keys.push(Key { frame: at, view, ease: EASE });
                if at >= end {
                    break;
                }
            }
        }
        Shape::Sway => {
            // From rest to the first side on a half cosine, then a key at each quarter: the
            // side, rest, the other side, rest.
            let start = frame(mode.start() * fps);
            keys.push(Key { frame: 0, view: View::default(), ease: EASE });
            for k in 0.. {
                let at = start + frame(k as f64 * half / 2.0);
                let (amount, ease) = match k % 4 {
                    0 => (1.0, EASE_IN),
                    1 => (0.0, EASE_OUT),
                    2 => (-1.0, EASE_IN),
                    _ => (0.0, EASE_OUT),
                };
                keys.push(Key { frame: at, view: mode.at(amount), ease });
                if at >= end {
                    break;
                }
            }
        }
    }
    keys
}

/// The ease `curve` at `t` (0 to 1): the cubic Bézier through (0, 0), (`x1`, `y1`), (`x2`,
/// `y2`) and (1, 1), whose x is `t`, as a player draws a Lottie keyframe.
pub fn ease(curve: [f64; 4], t: f64) -> f64 {
    let [x1, y1, x2, y2] = curve;
    let bezier = |a: f64, b: f64, s: f64| {
        let r = 1.0 - s;
        3.0 * r * r * s * a + 3.0 * r * s * s * b + s * s * s
    };
    if t <= 0.0 {
        return 0.0;
    }
    if t >= 1.0 {
        return 1.0;
    }
    let (mut lo, mut hi) = (0.0_f64, 1.0_f64);
    for _ in 0..60 {
        let mid = (lo + hi) / 2.0;
        if bezier(x1, x2, mid) < t {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    bezier(y1, y2, (lo + hi) / 2.0)
}

/// The view of the camera of `keys` at output frame `frame` (not always whole), as a player
/// draws it.
pub fn view_at(keys: &[Key], frame: f64) -> View {
    let Some(first) = keys.first() else { return View::default() };
    if frame <= first.frame as f64 {
        return first.view;
    }
    for pair in keys.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if frame <= b.frame as f64 {
            let t = (frame - a.frame as f64) / (b.frame - a.frame) as f64;
            return a.view.lerp(&b.view, ease(a.ease, t));
        }
    }
    keys[keys.len() - 1].view
}

#[cfg(test)]
mod tests {
    use super::*;

    const FPS: f64 = 60.0;

    fn mode(name: &str) -> &'static CameraMode {
        CameraMode::named(name).unwrap()
    }

    /// The sum of the differences of two views.
    fn gap(a: View, b: View) -> f64 {
        (a.zoom - b.zoom).abs() + (a.shift[0] - b.shift[0]).abs() + (a.shift[1] - b.shift[1]).abs()
    }

    /// The amplitude of a mode: its zoom and its shift.
    fn range(m: &CameraMode) -> f64 {
        m.zoom + m.shift[0].abs() + m.shift[1].abs()
    }

    fn moving() -> impl Iterator<Item = &'static CameraMode> {
        MODES.iter().filter(|m| m.shape != Shape::Still)
    }

    #[test]
    fn the_eases_start_and_end_at_their_keys() {
        for curve in [EASE, EASE_OUT, EASE_IN] {
            assert_eq!(ease(curve, 0.0), 0.0);
            assert_eq!(ease(curve, 1.0), 1.0);
            let mut last = 0.0;
            for k in 1..=100 {
                let e = ease(curve, k as f64 / 100.0);
                assert!(e >= last);
                last = e;
            }
        }
        assert!((ease(EASE, 0.5) - 0.5).abs() < 1e-9);
    }

    #[test]
    fn off_has_no_key() {
        assert!(keys(mode("off"), 600, FPS).is_empty());
        assert!(mode("off").most().is_empty());
    }

    #[test]
    fn the_keys_follow_the_exact_curve_and_stay_in_its_bounds() {
        let end = (40.0 * FPS) as i64;
        for m in moving() {
            let keys = keys(m, end, FPS);
            assert_eq!((keys[0].frame, keys[0].view), (0, View::default()), "{}", m.name);
            for q in 0..=end * 4 {
                let frame = q as f64 / 4.0;
                let drawn = view_at(&keys, frame);
                // The Bézier eases are within 1 % of the amplitude of the exact curve.
                let exact = pulse(m, frame / FPS);
                assert!(gap(drawn, exact) <= 0.01 * range(m), "{} at {frame}", m.name);
                assert!(drawn.zoom >= -1e-12 && drawn.zoom <= m.zoom + 1e-12, "{}", m.name);
                assert!(drawn.shift[0].abs() <= m.shift[0].abs() + 1e-12, "{}", m.name);
            }
        }
    }

    #[test]
    fn the_camera_never_jumps() {
        let end = (40.0 * FPS) as i64;
        for m in moving() {
            let keys = keys(m, end, FPS);
            // The most speed of the exact curve for a quarter of a frame, with room for the
            // Bézier.
            let step = 1.5 * 2.0 * PI * range(m) / m.period / (4.0 * FPS);
            let mut last = view_at(&keys, 0.0);
            for q in 1..=end * 4 {
                let now = view_at(&keys, q as f64 / 4.0);
                assert!(gap(now, last) <= step, "{}: a jump at {q}", m.name);
                last = now;
            }
        }
    }

    #[test]
    fn the_camera_repeats_each_period() {
        let end = (60.0 * FPS) as i64;
        for m in moving() {
            let keys = keys(m, end, FPS);
            let period = m.period * FPS;
            // A sway repeats after its start.
            let start = (m.start() * FPS).round() as i64;
            for q in start * 4..(end - period as i64) * 4 {
                let t = q as f64 / 4.0;
                let (a, b) = (view_at(&keys, t), view_at(&keys, t + period));
                assert!(gap(a, b) < 1e-12, "{} at {t}", m.name);
            }
        }
    }

    #[test]
    fn each_mode_starts_at_rest_with_no_speed() {
        for m in moving() {
            let keys = keys(m, 600, FPS);
            assert_eq!(view_at(&keys, 0.0), View::default(), "{}", m.name);
            // A quarter of a frame after the start, the camera has moved by almost nothing.
            let moved = gap(view_at(&keys, 0.25), View::default());
            assert!(moved <= 1e-5 * range(m), "{}: {moved}", m.name);
            let exact = gap(pulse(m, 0.25 / FPS), View::default());
            assert!(exact <= 1e-5 * range(m), "{}: {exact}", m.name);
        }
    }

    #[test]
    fn a_short_and_a_long_chapter_move_the_same() {
        for m in &MODES {
            let short = keys(m, (20.0 * FPS) as i64, FPS);
            let long = keys(m, (90.0 * FPS) as i64, FPS);
            for q in 0..=(20.0 * FPS) as i64 * 4 {
                let t = q as f64 / 4.0;
                assert_eq!(view_at(&short, t), view_at(&long, t), "{}", m.name);
            }
        }
    }

    #[test]
    fn the_values_of_the_modes() {
        let at = |name: &str, seconds: f64| pulse(mode(name), seconds);
        assert!((at("push-in", 6.0).zoom - 0.04).abs() < 1e-12);
        assert!(at("push-in", 12.0).zoom.abs() < 1e-12);
        assert!((at("breathe", 3.0).zoom - 0.02).abs() < 1e-12);
        let start = mode("drift").start();
        assert!((at("drift", start).shift[0] - 0.25).abs() < 1e-12);
        assert!((at("drift", start + 8.0).shift[0] + 0.25).abs() < 1e-12);
        assert_eq!(mode("drift").most().len(), 2);
    }

    #[test]
    fn the_keys_are_the_same_on_each_run() {
        for m in &MODES {
            assert_eq!(keys(m, 1234, FPS), keys(m, 1234, FPS));
        }
    }
}
