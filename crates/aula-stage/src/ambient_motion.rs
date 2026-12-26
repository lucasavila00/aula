//! The ambient motions (#762, #777): how the picture of a chapter moves while the chapter plays.
//!
//! A picture that does not move for more than a few seconds looks dead, so each chapter chooses
//! an **ambient motion** (`AulaChapter({ ambientMotion })`). The ambient motion moves the content of the chapter
//! with a scale about the centre of the frame, or a small shift. The chrome (the card
//! and the docked heading) does not move.
//!
//! Each ambient motion is a **slow periodic pulse** with a fixed period and a fixed amplitude:
//!
//! - **A function of the time only.** The view of the ambient motion is a function of the time since
//!   the chapter starts ([`pulse`]). The length of the chapter, the moves, the holds and the
//!   clips do not change it. A short chapter and a long chapter move the same at the same time.
//! - **In real time at every speed.** The web player at speed `k` draws frame `n` with the
//!   ambient motion of frame `n / k` (issue #1247): the period and the speed of an ambient motion are the same in
//!   real time at every speed. At `k ≥ 1` the ambient motion reaches only views that it reaches at 1×,
//!   so the safe area holds.
//! - **Smooth.** A pulse is a raised cosine (rest, most, rest) and a sway is a cosine about
//!   the rest. Each chapter starts at rest, with no speed: a sway goes to its first side on a
//!   half cosine ([`AmbientMotion::start`]). The card of the next chapter covers the cut.
//! - **Bounded.** The ambient motion never goes past its most ([`AmbientMotion::most`]).
//!
//! The scene has a key at each rest and at each most ([`keys`]), with the Bézier ease of a
//! sine between them ([`EASE`], [`EASE_OUT`], [`EASE_IN`]): the export and the web app draw the same curve.
//!
//! [`AMBIENT_MOTIONS`] has the values of each ambient motion: tune them there.
//!
//! ## The safe area
//!
//! The checks of `aula check` do not look at the ambient motion. The content of every chapter, with each
//! ambient motion (`off` too), must stay in the **safe area** ([`SAFE_AREA`]): the frame less a margin on
//! each side, and clear of the chrome (the docked heading) by the same margin. The margin is the
//! smallest one for which no ambient motion, at any frame, moves a point of the safe area out of the frame or
//! onto the chrome. So the choice of an ambient motion never changes the result of `check`. The margin is a
//! constant: after a change to [`AMBIENT_MOTIONS`] that needs another margin, a test fails and gives it.

use std::f64::consts::PI;

use aula_mobject::{FRAME_HEIGHT, FRAME_WIDTH};

use crate::clock::Clock;

/// How an ambient motion moves.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    /// No motion.
    Still,
    /// A raised cosine: from rest to the most and back to rest, in each period.
    Pulse,
    /// A sine: from rest to one side, to the other side, and back to rest, in each period.
    Sway,
}

/// An ambient motion: a named periodic movement of the content.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct AmbientMotion {
    /// The name that `AulaChapter({ ambientMotion })` gives.
    pub name: &'static str,
    /// How the ambient motion moves.
    pub shape: Shape,
    /// The scale at the most of the motion, above 1: `0.02` is 2 % larger.
    pub zoom: f64,
    /// The shift of the content at the most of the motion, in frame units (x to the right, y
    /// up). A sway goes to this side and to the other side.
    pub shift: [f64; 2],
    /// The time of one cycle, in seconds.
    pub period: f64,
}

/// The ambient motions. Tune the values here: each command draws and checks with them.
///
/// A viewer must not see the movement (#782, #854, #3221). Each ambient motion moves the content,
/// on average, at most 0.0058 units a second: a pan moves every point, a zoom
/// moves the edges most. Each half of a period is one slow move of 24 s or more, so it turns back at most once in 24 s, with no speed at the turn. The periods
/// (48 s or more, 0.021 Hz or less) are far below the 0.2 to 0.4 Hz where an oscillating zoom
/// makes viewers sick. The amplitudes set the safe area ([`SAFE_AREA`]).
pub const AMBIENT_MOTIONS: [AmbientMotion; 3] = [
    // A slow zoom in and back: 1.00, 1.02, 1.00 in 48 s (24 s in, 24 s out). At most 0.13 % a
    // second: 1.25 px a second at the left and right edges of a 1080p frame.
    AmbientMotion {
        name: "breathe",
        shape: Shape::Pulse,
        zoom: 0.02,
        shift: [0.0, 0.0],
        period: 48.0,
    },
    // A slow move from side to side: 0, +0.11, 0, -0.11, 0 units in 128 s (0.11 units is about 1 %
    // of the width of the frame). At most 0.0054 units a second: 0.73 px a second at 1080p, for
    // every point of the content.
    AmbientMotion {
        name: "drift",
        shape: Shape::Sway,
        zoom: 0.0,
        shift: [0.11, 0.0],
        period: 128.0,
    },
    // No motion: the frames of a chapter with no ambient motion.
    AmbientMotion { name: "off", shape: Shape::Still, zoom: 0.0, shift: [0.0, 0.0], period: 1.0 },
];

/// The ease from one extreme of a raised cosine to the next (from rest to the most, or back), as the cubic Bézier of a key of the scene: the handle out of the first key
/// (`x1`, `y1`) and the handle into the next (`x2`, `y2`). It has no speed at each key.
pub const EASE: [f64; 4] = [0.37, 0.0, 0.63, 1.0];

/// The ease of a quarter of a sine from rest to one side: full speed at rest, no speed at the
/// side.
pub const EASE_OUT: [f64; 4] = [0.61, 1.0, 0.88, 1.0];

/// The ease of a quarter of a sine from one side back to rest: no speed at the side, full speed
/// at rest.
pub const EASE_IN: [f64; 4] = [0.12, 0.0, 0.39, 0.0];

impl AmbientMotion {
    /// The ambient motion of `name`, if there is one.
    pub fn named(name: &str) -> Option<&'static AmbientMotion> {
        AMBIENT_MOTIONS.iter().find(|m| m.name == name)
    }

    /// The ambient motion with no motion.
    pub fn off() -> &'static AmbientMotion {
        &AMBIENT_MOTIONS[2]
    }

    /// The names of the ambient motions, as a list for a message: `breathe`, `drift`, ….
    pub fn names() -> String {
        AMBIENT_MOTIONS.iter().map(|m| format!("`{}`", m.name)).collect::<Vec<_>>().join(", ")
    }

    /// The views at the most of the motion: one for a pulse, the two sides for a sway, none
    /// for an ambient motion with no motion.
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

/// The view of `ambient_motion`, `seconds` after the chapter starts: the exact curve that
/// the keys of [`keys`] follow.
pub fn pulse(ambient_motion: &AmbientMotion, seconds: f64) -> View {
    let phase = 2.0 * PI * seconds / ambient_motion.period;
    let start = ambient_motion.start();
    match ambient_motion.shape {
        Shape::Still => View::default(),
        Shape::Pulse => ambient_motion.at((1.0 - phase.cos()) / 2.0),
        Shape::Sway if seconds < start => {
            ambient_motion.at((1.0 - (PI * seconds / start).cos()) / 2.0)
        }
        Shape::Sway => {
            ambient_motion.at((2.0 * PI * (seconds - start) / ambient_motion.period).cos())
        }
    }
}

/// What the ambient motion does to the content: `p` goes to `(1 + zoom) p + shift`, in frame units
/// from the centre of the frame.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct View {
    /// The scale above 1.
    pub zoom: f64,
    /// The shift, in frame units (y up).
    pub shift: [f64; 2],
}

impl View {
    fn lerp(&self, to: &View, e: f64) -> View {
        let mix = |a: f64, b: f64| a + (b - a) * e;
        View {
            zoom: mix(self.zoom, to.zoom),
            shift: [mix(self.shift[0], to.shift[0]), mix(self.shift[1], to.shift[1])],
        }
    }
}

/// One key of the ambient motion: its view at an output frame, and the ease to the next key.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    /// The output frame.
    pub frame: i64,
    /// The view there.
    pub view: View,
    /// The ease from this key to the next ([`EASE`], [`EASE_OUT`] or [`EASE_IN`]).
    pub ease: [f64; 4],
}

/// The keys of the ambient motion `ambient_motion` for a chapter of `end` output frames at `fps`: a key
/// at each rest and at each most (and at each crossing of a sway), from frame 0 to the first key at or after `end`. None for
/// `off`, or for a chapter with no frames.
pub fn keys(ambient_motion: &AmbientMotion, end: i64, fps: f64) -> Vec<Key> {
    if ambient_motion.shape == Shape::Still || end < 1 {
        return vec![];
    }
    // `Clock::frames` reads only the frame rate.
    let clock = Clock { rate: fps, fps };
    // The seconds from one extreme to the next: half a period.
    let half = ambient_motion.period / 2.0;
    let mut keys = vec![];
    match ambient_motion.shape {
        Shape::Still => {}
        Shape::Pulse => {
            for k in 0.. {
                let at = clock.frames(k as f64 * half);
                let view = if k % 2 == 0 { View::default() } else { ambient_motion.at(1.0) };
                keys.push(Key { frame: at, view, ease: EASE });
                if at >= end {
                    break;
                }
            }
        }
        Shape::Sway => {
            // From rest to the first side on a half cosine, then a key at each quarter: the
            // side, rest, the other side, rest.
            let start = clock.frames(ambient_motion.start());
            keys.push(Key { frame: 0, view: View::default(), ease: EASE });
            for k in 0.. {
                let at = start + clock.frames(k as f64 * half / 2.0);
                let (amount, ease) = match k % 4 {
                    0 => (1.0, EASE_IN),
                    1 => (0.0, EASE_OUT),
                    2 => (-1.0, EASE_IN),
                    _ => (0.0, EASE_OUT),
                };
                keys.push(Key { frame: at, view: ambient_motion.at(amount), ease });
                if at >= end {
                    break;
                }
            }
        }
    }
    keys
}

/// The ease `curve` at `t` (0 to 1): the cubic Bézier through (0, 0), (`x1`, `y1`), (`x2`,
/// `y2`) and (1, 1), whose x is `t`, as the sampler draws a key of the ambient motion.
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

/// The view of the ambient motion of `keys` at output frame `frame` (not always whole), as a player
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

/// The safe area of every chapter ([the module](self)): the frame less [`SafeArea::margin`] on
/// each side, and clear of the chrome by the same margin.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct SafeArea {
    /// The margin on the left and on the right (x), and at the top and at the bottom (y), in
    /// scene units.
    pub margin: [f64; 2],
}

impl SafeArea {
    /// Half the width and half the height of the safe area, about the centre of the frame.
    pub fn half(&self) -> [f64; 2] {
        [FRAME_WIDTH / 2.0 - self.margin[0], FRAME_HEIGHT / 2.0 - self.margin[1]]
    }
}

/// The safe area ([`SafeArea`]): its margin is the largest one of any view of any ambient motion of [`AMBIENT_MOTIONS`]. A test computes it.
pub const SAFE_AREA: SafeArea =
    SafeArea { margin: [0.139_433_551_198_257_07, 0.078_431_372_549_019_6] };

#[cfg(test)]
mod tests {
    use super::*;

    const FPS: f64 = 60.0;

    /// The views to which an ambient motion moves the content, whatever the shape of its curve: the exact curve
    /// ([`pulse`]) and the curve that a player draws from the keys ([`keys`], [`view_at`]), at each
    /// quarter of a frame of two minutes at 60 fps (full cycles of a pulse, and both sides of a
    /// sway), and the view of each key and of each most.
    fn reach(ambient_motion: &AmbientMotion) -> Vec<View> {
        let fps = 60.0;
        let end = (120.0 * fps) as i64;
        let keys = keys(ambient_motion, end, fps);
        let mut views = vec![View::default()];
        views.extend(ambient_motion.most());
        views.extend(keys.iter().map(|k| k.view));
        for q in 0..=end * 4 {
            let frame = q as f64 / 4.0;
            views.push(view_at(&keys, frame));
            views.push(pulse(ambient_motion, frame / fps));
        }
        views
    }

    /// The margin on one axis for view `v`, with half the frame `half` on that axis and the zoom and
    /// the shift of `v` on it (`zoom`, `shift`).
    ///
    /// The view moves a point `p` by `zoom × p + shift`. A point of the safe area has `|p| ≤ half −
    /// m`, so it moves by at most `|zoom| (half − m) + |shift|`. That is at most `m` when `m ≥
    /// (|zoom| × half + |shift|) / (1 + |zoom|)`. Then a point at `m` or more from the edge of the
    /// frame stays in the frame, and a point at `m` or more from the chrome (which does not move)
    /// stays off it.
    fn axis_margin(zoom: f64, shift: f64, half: f64) -> f64 {
        (zoom.abs() * half + shift.abs()) / (1.0 + zoom.abs())
    }

    #[test]
    fn the_safe_area_has_the_largest_margin_of_the_ambient_motions() {
        let mut margin = [0.0_f64; 2];
        for v in AMBIENT_MOTIONS.iter().flat_map(reach) {
            margin[0] = margin[0].max(axis_margin(v.zoom, v.shift[0], FRAME_WIDTH / 2.0));
            margin[1] = margin[1].max(axis_margin(v.zoom, v.shift[1], FRAME_HEIGHT / 2.0));
        }
        assert_eq!(
            SAFE_AREA,
            SafeArea { margin },
            "AMBIENT_MOTIONS changed: give SAFE_AREA this margin"
        );
    }

    /// The most mean speed of the content, in frame units a second (#854): the mean, over the
    /// points of the safe area, of the speed at which the ambient motion that a player draws moves them.
    /// It is a little more than the speed of `drift` (0.0054 units a second on its exact curve):
    /// 0.78 px a second at 1080p, about 0.8 arcmin a second at 3 picture heights, below the lower
    /// threshold of motion. A pan moves every point at its
    /// speed; a zoom moves the edges most and the centre not at all.
    const MOST_SPEED: f64 = 0.0058;

    fn ambient_motion(name: &str) -> &'static AmbientMotion {
        AmbientMotion::named(name).unwrap()
    }

    /// Where ambient motion view `view` puts point `p`: `(1 + zoom) p + shift`.
    fn apply(view: &View, p: [f64; 2]) -> [f64; 2] {
        [(1.0 + view.zoom) * p[0] + view.shift[0], (1.0 + view.zoom) * p[1] + view.shift[1]]
    }

    /// The sum of the differences of two views.
    fn gap(a: View, b: View) -> f64 {
        (a.zoom - b.zoom).abs() + (a.shift[0] - b.shift[0]).abs() + (a.shift[1] - b.shift[1]).abs()
    }

    /// The amplitude of an ambient motion: its zoom and its shift.
    fn range(m: &AmbientMotion) -> f64 {
        m.zoom + m.shift[0].abs() + m.shift[1].abs()
    }

    fn moving() -> impl Iterator<Item = &'static AmbientMotion> {
        AMBIENT_MOTIONS.iter().filter(|m| m.shape != Shape::Still)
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
        assert!(keys(ambient_motion("off"), 600, FPS).is_empty());
        assert!(ambient_motion("off").most().is_empty());
    }

    #[test]
    fn the_keys_follow_the_exact_curve_and_stay_in_its_bounds() {
        let end = (150.0 * FPS) as i64;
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
    fn the_ambient_motion_never_jumps() {
        let end = (150.0 * FPS) as i64;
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
    fn the_ambient_motion_repeats_each_period() {
        let end = (300.0 * FPS) as i64;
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
    fn each_ambient_motion_starts_at_rest_with_no_speed() {
        for m in moving() {
            let keys = keys(m, 600, FPS);
            assert_eq!(view_at(&keys, 0.0), View::default(), "{}", m.name);
            // A quarter of a frame after the start, the ambient motion has moved by almost nothing.
            let moved = gap(view_at(&keys, 0.25), View::default());
            assert!(moved <= 1e-5 * range(m), "{}: {moved}", m.name);
            let exact = gap(pulse(m, 0.25 / FPS), View::default());
            assert!(exact <= 1e-5 * range(m), "{}: {exact}", m.name);
        }
    }

    #[test]
    fn a_short_and_a_long_chapter_move_the_same() {
        for m in &AMBIENT_MOTIONS {
            let short = keys(m, (20.0 * FPS) as i64, FPS);
            let long = keys(m, (90.0 * FPS) as i64, FPS);
            for q in 0..=(20.0 * FPS) as i64 * 4 {
                let t = q as f64 / 4.0;
                assert_eq!(view_at(&short, t), view_at(&long, t), "{}", m.name);
            }
        }
    }

    #[test]
    fn the_values_of_the_ambient_motions() {
        let at = |name: &str, seconds: f64| pulse(ambient_motion(name), seconds);
        assert!((at("breathe", 24.0).zoom - 0.02).abs() < 1e-12);
        assert!(at("breathe", 48.0).zoom.abs() < 1e-12);
        let start = ambient_motion("drift").start();
        assert!((at("drift", start).shift[0] - 0.11).abs() < 1e-12);
        assert!((at("drift", start + 64.0).shift[0] + 0.11).abs() < 1e-12);
        assert_eq!(ambient_motion("drift").most().len(), 2);
    }

    /// The highest mean speed of the content (in units a second) that a player draws for ambient motion
    /// `m`: from its keys, at each quarter of a frame at 60 fps for 200 s, the mean over a grid of
    /// points of the safe area of the distance that the view moves each point, a second.
    fn content_speed(m: &AmbientMotion) -> f64 {
        let end = (200.0 * FPS) as i64;
        let keys = keys(m, end, FPS);
        let [w, h] = SAFE_AREA.half();
        // The centres of the cells of a grid of 32 by 32 on the safe area.
        let n = 32;
        let at = |k: i32, half: f64| -half + 2.0 * half * (k as f64 + 0.5) / n as f64;
        let grid: Vec<[f64; 2]> =
            (0..n).flat_map(|i| (0..n).map(move |j| [at(i, w), at(j, h)])).collect();
        let per_second = 4.0 * FPS;
        let mut most = 0.0_f64;
        let mut last = view_at(&keys, 0.0);
        for q in 1..=end * 4 {
            let now = view_at(&keys, q as f64 / 4.0);
            let sum: f64 = grid
                .iter()
                .map(|p| {
                    let (a, b) = (apply(&last, *p), apply(&now, *p));
                    (b[0] - a[0]).hypot(b[1] - a[1])
                })
                .sum();
            most = most.max(sum / grid.len() as f64 * per_second);
            last = now;
        }
        most
    }

    /// One speed limit for every ambient motion, on the content (#854): the mean speed of the points of
    /// the safe area is at most [`MOST_SPEED`], for a pan and for a zoom. Each ambient motion turns back at
    /// most once in 24 s.
    #[test]
    fn the_content_moves_slowly() {
        for m in &AMBIENT_MOTIONS {
            let speed = content_speed(m);
            assert!(speed <= MOST_SPEED, "{}: {speed} units a second", m.name);
            assert!(m.shape == Shape::Still || m.period / 2.0 >= 24.0, "{}", m.name);
        }
        // A drift with a cycle of 64 s moves the content too fast.
        let old = AmbientMotion { period: 64.0, ..*ambient_motion("drift") };
        assert!(content_speed(&old) > MOST_SPEED);
    }

    #[test]
    fn the_keys_are_the_same_on_each_run() {
        for m in &AMBIENT_MOTIONS {
            assert_eq!(keys(m, 1234, FPS), keys(m, 1234, FPS));
        }
    }

    /// The views that a player draws for each ambient motion, at each quarter of a frame of a chapter of
    /// 20 s and of 120 s (both sides of a sway).
    fn every_view(m: &AmbientMotion) -> Vec<View> {
        let mut all = vec![];
        for seconds in [20.0, 120.0] {
            let end = (seconds * FPS) as i64;
            let keys = keys(m, end, FPS);
            all.extend((0..=end * 4).map(|q| view_at(&keys, q as f64 / 4.0)));
        }
        all
    }

    #[test]
    fn no_ambient_motion_moves_the_safe_area_out_of_the_frame() {
        let [w, h] = SAFE_AREA.half();
        let (fw, fh) = (FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0);
        for m in &AMBIENT_MOTIONS {
            for v in every_view(m) {
                for corner in [[w, h], [-w, h], [w, -h], [-w, -h]] {
                    let [x, y] = apply(&v, corner);
                    let tol = 1e-9;
                    assert!(x.abs() <= fw + tol && y.abs() <= fh + tol, "{}: {v:?}", m.name);
                }
            }
        }
    }

    #[test]
    fn no_ambient_motion_moves_the_safe_area_onto_the_chrome() {
        let [mx, my] = SAFE_AREA.margin;
        let [w, h] = SAFE_AREA.half();
        // Chrome boxes (left, bottom, right, top): a docked heading in the top left, a long one,
        // and a box in the middle of the frame.
        let chrome = [[-6.76, 3.3, -2.0, 3.65], [-6.76, 3.3, 5.0, 3.65], [-1.0, -1.0, 1.0, 1.0]];
        let views: Vec<View> = AMBIENT_MOTIONS.iter().flat_map(every_view).collect();
        for [l, b, r, t] in chrome {
            // The points of the safe area at the margin from the box: its border grown by the
            // margin, cut to the safe area.
            let mut border = vec![];
            for k in 0..=100 {
                let a = k as f64 / 100.0;
                let x = (l - mx) + a * (r - l + 2.0 * mx);
                let y = (b - my) + a * (t - b + 2.0 * my);
                border.extend([[x, b - my], [x, t + my], [l - mx, y], [r + mx, y]]);
            }
            border.retain(|p: &[f64; 2]| p[0].abs() <= w && p[1].abs() <= h);
            assert!(!border.is_empty());
            for v in &views {
                for p in &border {
                    let [x, y] = apply(v, *p);
                    let tol = 1e-9;
                    let inside = x > l + tol && x < r - tol && y > b + tol && y < t - tol;
                    assert!(!inside, "{v:?} moves {p:?} onto the chrome");
                }
            }
        }
    }

    #[test]
    fn the_margin_is_the_smallest_that_is_safe() {
        // With a smaller margin, a view of an ambient motion moves a point of the edge out of the frame.
        let [mx, my] = SAFE_AREA.margin;
        assert!(mx > 0.0 && my > 0.0);
        let (fw, fh) = (FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0);
        let views: Vec<View> = AMBIENT_MOTIONS.iter().flat_map(every_view).collect();
        let out = |p: [f64; 2]| {
            views.iter().any(|v| {
                let [x, y] = apply(v, p);
                x.abs() > fw + 1e-9 || y.abs() > fh + 1e-9
            })
        };
        assert!(out([fw - mx + 0.01, 0.0]) || out([-(fw - mx + 0.01), 0.0]));
        assert!(out([0.0, fh - my + 0.01]) || out([0.0, -(fh - my + 0.01)]));
    }
}
