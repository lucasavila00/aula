//! The camera modes (#762): how the picture of a chapter moves over the chapter.
//!
//! A picture that does not move for more than a few seconds looks dead, so each chapter chooses
//! a **camera mode** (`defineChapter({ camera })`). The mode moves the content of the chapter
//! with a camera: a scale about the centre of the frame, and a small shift. The chrome (the card
//! and the docked heading) does not move.
//!
//! The camera makes **one continuous motion for each chapter**. It starts at rest on the first
//! frame of the chapter and ends at the most of its mode on the last frame (`breathe` goes to
//! its most at the middle of the chapter and back to rest at its end). It eases only at these
//! keys. So:
//!
//! - **A function of the chapter only.** [`keys`] reads only the number of the chapter and its
//!   length. The moves, the holds and the clips do not change the camera.
//! - **The same extent for each chapter.** A chapter of 20 s and one of 90 s both end at the
//!   most of the mode. Only the speed changes.
//! - **No jumps.** Each segment is one eased curve ([`EASE`]). The next chapter starts at rest:
//!   its card covers the cut.
//! - **Bounded.** The camera never goes past the most of its mode ([`CameraMode::most`]).
//!
//! [`MODES`] has the values of each mode: tune them there.
//!
//! ## The safe area
//!
//! The checks of `aula check` do not look at the camera. The content of every chapter, with each
//! mode (`off` too), must stay in the **safe area** ([`safe_area`]): the frame less a margin on
//! each side, and clear of the chrome (the docked heading) by the same margin. The margin is
//! computed from [`MODES`]: it is the smallest margin for which no mode, at any frame, moves a
//! point of the safe area out of the frame or onto the chrome. So the choice of a mode never
//! changes the result of `check`, and a change to [`MODES`] changes only the margin.

/// How the camera of a mode moves over a chapter.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    /// No motion.
    Still,
    /// From rest at the start of the chapter to the most at its end.
    Away,
    /// From rest to the most at the middle of the chapter, and back to rest at its end.
    Breath,
}

use aula_core::{FRAME_HEIGHT, FRAME_WIDTH};

/// A camera mode: a named motion of the camera over a chapter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct CameraMode {
    /// The name that `defineChapter({ camera })` gives.
    pub name: &'static str,
    /// How the camera moves over the chapter.
    pub shape: Shape,
    /// The scale at the most of the motion, above 1: `0.04` is 4 % larger.
    pub zoom: f64,
    /// The shift of the content at the most of the motion, in frame units (x to the right, y
    /// up).
    pub shift: [f64; 2],
    /// The shift goes the other way in each second chapter (chapters 2, 4, …).
    pub turns: bool,
}

/// The camera modes. Tune the values here: each command draws and checks with them.
pub const MODES: [CameraMode; 4] = [
    // A slow push-in over the chapter: from 1.00 to 1.04.
    CameraMode { name: "push-in", shape: Shape::Away, zoom: 0.04, shift: [0.0, 0.0], turns: false },
    // A slow move to one side over the chapter: 0.25 units (about 2 % of the width of the
    // frame), to the right in chapters 1, 3, … and to the left in chapters 2, 4, ….
    CameraMode { name: "drift", shape: Shape::Away, zoom: 0.0, shift: [0.25, 0.0], turns: true },
    // A slow push-in and back over the chapter: 2.5 % at its middle.
    CameraMode {
        name: "breathe",
        shape: Shape::Breath,
        zoom: 0.025,
        shift: [0.0, 0.0],
        turns: false,
    },
    // No motion: the frames of a chapter with no camera.
    CameraMode { name: "off", shape: Shape::Still, zoom: 0.0, shift: [0.0, 0.0], turns: false },
];

/// The ease of each segment of the camera, as the cubic Bézier of a Lottie keyframe: the
/// handle out of the first key (`x1`, `y1`) and the handle into the next (`x2`, `y2`). A soft
/// ease in and out, with no speed at each key.
pub const EASE: [f64; 4] = [0.37, 0.0, 0.63, 1.0];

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

    /// The side of the shift in chapter `chapter` (from 1): 1, or -1 when the mode turns and the
    /// chapter is even.
    fn sign(&self, chapter: usize) -> f64 {
        if self.turns && chapter.is_multiple_of(2) { -1.0 } else { 1.0 }
    }

    /// The view at the most of the motion in chapter `chapter` (from 1). None for a mode with no
    /// motion.
    pub fn most(&self, chapter: usize) -> Option<View> {
        (self.shape != Shape::Still).then(|| View {
            zoom: self.zoom,
            shift: [self.sign(chapter) * self.shift[0], self.sign(chapter) * self.shift[1]],
        })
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

/// One key of the camera: its view at an output frame. From one key to the next, the view
/// changes on the curve [`EASE`].
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct Key {
    /// The output frame.
    pub frame: i64,
    /// The view there.
    pub view: View,
}

/// The keys of the camera of chapter `chapter` (from 1) in mode `mode`, from output frame 0 to
/// its last frame `end`. None for `off`, or for a chapter of less than two frames.
pub fn keys(mode: &CameraMode, chapter: usize, end: i64) -> Vec<Key> {
    let Some(most) = mode.most(chapter) else { return vec![] };
    if end < 2 {
        return vec![];
    }
    let rest = Key { frame: 0, view: View::default() };
    match mode.shape {
        Shape::Breath => {
            vec![
                rest,
                Key { frame: end / 2, view: most },
                Key { frame: end, view: View::default() },
            ]
        }
        _ => vec![rest, Key { frame: end, view: most }],
    }
}

/// The ease [`EASE`] at `t` (0 to 1): the cubic Bézier through (0, 0), (`x1`, `y1`), (`x2`,
/// `y2`) and (1, 1), whose x is `t`, as a player draws a Lottie keyframe.
pub fn ease(t: f64) -> f64 {
    let [x1, y1, x2, y2] = EASE;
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

/// The view of the camera of `keys` at output frame `frame` (not always whole).
pub fn view_at(keys: &[Key], frame: f64) -> View {
    let Some(first) = keys.first() else { return View::default() };
    if frame <= first.frame as f64 {
        return first.view;
    }
    for pair in keys.windows(2) {
        let (a, b) = (pair[0], pair[1]);
        if frame <= b.frame as f64 {
            let t = (frame - a.frame as f64) / (b.frame - a.frame) as f64;
            return a.view.lerp(&b.view, ease(t));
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

/// The views to which a mode moves the camera: the view of each key and of each frame of a long
/// chapter, in an odd and in an even chapter (so both sides of a shift that turns). Any curve
/// shape of a mode is in it.
fn reach(mode: &CameraMode) -> Vec<View> {
    let end = 120 * 60;
    let mut views = vec![View::default()];
    for chapter in [1, 2] {
        let keys = keys(mode, chapter, end);
        views.extend(keys.iter().map(|k| k.view));
        views.extend((0..=end).map(|f| view_at(&keys, f as f64)));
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

/// The safe area ([`SafeArea`]), computed once from [`MODES`]: the largest margin of any view of
/// any mode.
pub fn safe_area() -> &'static SafeArea {
    static AREA: std::sync::OnceLock<SafeArea> = std::sync::OnceLock::new();
    AREA.get_or_init(|| {
        let mut margin = [0.0_f64; 2];
        for v in MODES.iter().flat_map(reach) {
            margin[0] = margin[0].max(axis_margin(v.zoom, v.shift[0], FRAME_WIDTH / 2.0));
            margin[1] = margin[1].max(axis_margin(v.zoom, v.shift[1], FRAME_HEIGHT / 2.0));
        }
        SafeArea { margin }
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    const FPS: f64 = 60.0;

    fn mode(name: &str) -> &'static CameraMode {
        CameraMode::named(name).unwrap()
    }

    /// The view at each quarter of an output frame of a chapter of `end` frames.
    fn views(keys: &[Key], end: i64) -> Vec<View> {
        (0..=end * 4).map(|q| view_at(keys, q as f64 / 4.0)).collect()
    }

    #[test]
    fn the_ease_starts_and_ends_with_no_speed() {
        assert_eq!(ease(0.0), 0.0);
        assert_eq!(ease(1.0), 1.0);
        assert!((ease(0.5) - 0.5).abs() < 1e-9);
        assert!(ease(0.01) < 0.001 && ease(0.99) > 0.999);
        let mut last = 0.0;
        for k in 1..=100 {
            let e = ease(k as f64 / 100.0);
            assert!(e >= last);
            last = e;
        }
    }

    #[test]
    fn off_has_no_key() {
        assert!(keys(mode("off"), 1, 600).is_empty());
        assert!(mode("off").most(1).is_none());
    }

    #[test]
    fn the_camera_starts_at_rest_never_jumps_and_stays_in_its_bounds() {
        for seconds in [20.0, 90.0] {
            let end = (seconds * FPS) as i64;
            for m in &MODES {
                let views = views(&keys(m, 1, end), end);
                assert_eq!(views[0], View::default(), "{}", m.name);
                // A quarter of a frame changes the view by a very small part of its range.
                let step = 0.002 * (m.zoom + m.shift[0].abs() + m.shift[1].abs());
                for pair in views.windows(2) {
                    let (a, b) = (pair[0], pair[1]);
                    let change = (a.zoom - b.zoom).abs()
                        + (a.shift[0] - b.shift[0]).abs()
                        + (a.shift[1] - b.shift[1]).abs();
                    assert!(change <= step + 1e-12, "{}: a jump of {change}", m.name);
                }
                for v in &views {
                    assert!(v.zoom >= 0.0 && v.zoom <= m.zoom + 1e-12, "{}", m.name);
                    assert!(v.shift[0].abs() <= m.shift[0].abs() + 1e-12, "{}", m.name);
                }
            }
        }
    }

    #[test]
    fn a_short_and_a_long_chapter_reach_the_same_most() {
        for seconds in [20.0, 90.0] {
            let end = (seconds * FPS) as i64;
            for name in ["push-in", "drift"] {
                let keys = keys(mode(name), 1, end);
                assert_eq!(view_at(&keys, end as f64), mode(name).most(1).unwrap(), "{name}");
            }
            let keys = keys(mode("breathe"), 1, end);
            assert_eq!(view_at(&keys, (end / 2) as f64), mode("breathe").most(1).unwrap());
            assert_eq!(view_at(&keys, end as f64), View::default());
        }
        // Push-in grows from 1.00 to 1.04.
        assert_eq!(mode("push-in").most(1).unwrap().zoom, 0.04);
    }

    #[test]
    fn drift_turns_from_chapter_to_chapter() {
        let m = mode("drift");
        assert!(view_at(&keys(m, 1, 600), 600.0).shift[0] > 0.0);
        assert!(view_at(&keys(m, 2, 600), 600.0).shift[0] < 0.0);
        assert!(view_at(&keys(m, 3, 600), 600.0).shift[0] > 0.0);
        assert_eq!(m.most(2).unwrap().shift[0], -0.25);
    }

    #[test]
    fn the_keys_are_the_same_on_each_run() {
        for m in &MODES {
            assert_eq!(keys(m, 3, 1234), keys(m, 3, 1234));
        }
    }

    /// Each point that the views of each mode reach, at each quarter of a frame of a chapter of
    /// 20 s and of 90 s, odd and even.
    fn every_view(m: &CameraMode) -> Vec<View> {
        let mut all = vec![];
        for seconds in [20.0, 90.0] {
            let end = (seconds * FPS) as i64;
            for chapter in [1, 2, 3] {
                all.extend(views(&keys(m, chapter, end), end));
            }
        }
        all
    }

    #[test]
    fn no_mode_moves_the_safe_area_out_of_the_frame() {
        let [w, h] = safe_area().half();
        let (fw, fh) = (FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0);
        for m in &MODES {
            for v in every_view(m) {
                for corner in [[w, h], [-w, h], [w, -h], [-w, -h]] {
                    let [x, y] = v.apply(corner);
                    let tol = 1e-9;
                    assert!(x.abs() <= fw + tol && y.abs() <= fh + tol, "{}: {v:?}", m.name);
                }
            }
        }
    }

    #[test]
    fn no_mode_moves_the_safe_area_onto_the_chrome() {
        let [mx, my] = safe_area().margin;
        let [w, h] = safe_area().half();
        // Chrome boxes (left, bottom, right, top): a docked heading in the top left, a long one,
        // and a box in the middle of the frame.
        let chrome = [[-6.76, 3.3, -2.0, 3.65], [-6.76, 3.3, 5.0, 3.65], [-1.0, -1.0, 1.0, 1.0]];
        for [l, b, r, t] in chrome {
            // The points of the safe area at the margin from the box: its border grown by the
            // margin, cut to the safe area.
            let mut border = vec![];
            for k in 0..=200 {
                let a = k as f64 / 200.0;
                let x = (l - mx) + a * (r - l + 2.0 * mx);
                let y = (b - my) + a * (t - b + 2.0 * my);
                border.extend([[x, b - my], [x, t + my], [l - mx, y], [r + mx, y]]);
            }
            border.retain(|p| p[0].abs() <= w && p[1].abs() <= h);
            assert!(!border.is_empty());
            for m in &MODES {
                for v in every_view(m) {
                    for p in &border {
                        let [x, y] = v.apply(*p);
                        let tol = 1e-9;
                        let inside = x > l + tol && x < r - tol && y > b + tol && y < t - tol;
                        assert!(!inside, "{}: {v:?} moves {p:?} onto the chrome", m.name);
                    }
                }
            }
        }
    }

    #[test]
    fn the_margin_is_the_smallest_that_is_safe() {
        // A smaller margin lets the mode that sets it move a corner of the frame out.
        let [mx, my] = safe_area().margin;
        assert!(mx > 0.0 && my > 0.0);
        let (fw, fh) = (FRAME_WIDTH / 2.0, FRAME_HEIGHT / 2.0);
        let out = |w: f64, h: f64| {
            MODES.iter().flat_map(every_view).any(|v| {
                let [x, y] = v.apply([w, h]);
                x.abs() > fw + 1e-9 || y.abs() > fh + 1e-9
            })
        };
        assert!(out(fw - mx + 0.01, 0.0));
        assert!(out(0.0, fh - my + 0.01));
    }
}
