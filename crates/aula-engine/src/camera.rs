//! The hold modes (#762): how the picture of a chapter moves during its holds.
//!
//! A hold is the time after a move ends and before the next move starts. A picture that does
//! not move for more than a few seconds looks dead, so each chapter chooses a **hold mode**
//! (`defineChapter({ hold })`). The mode moves the content of the chapter with a camera: a
//! scale about the centre of the frame, and a small shift. The chrome (the card and the docked
//! heading) does not move.
//!
//! The rules of every mode:
//!
//! - **No jumps.** Each change of the camera is one eased segment ([`EASE`]) from one key to the
//!   next, and two keys on the same frame have the same value.
//! - **Back to rest.** The camera goes back to rest during the next move (or in the hold itself,
//!   for `breathe`), so the motion never grows over the chapter.
//! - **A function of the timeline.** [`keys`] reads only the frames of the moves and the clips.
//! - **Bounded.** The camera never goes past the most of its mode ([`HoldMode::most`]). The
//!   checks of `aula check` use that frame.
//!
//! [`MODES`] has the values of each mode: tune them there.

/// How the motion of a mode goes in one hold.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Shape {
    /// No motion.
    Still,
    /// Away from rest during the hold, and back to rest during the next move. A clip holds it.
    Away,
    /// Away from rest in the first half of the hold, and back to rest in the second half.
    Breath,
}

/// A hold mode: a named motion of the camera during the holds of a chapter.
#[derive(Clone, Copy, Debug, PartialEq)]
pub struct HoldMode {
    /// The name that `defineChapter({ hold })` gives.
    pub name: &'static str,
    /// How the motion goes in one hold.
    pub shape: Shape,
    /// The scale at the most of the motion, above 1: `0.04` is 4 % larger.
    pub zoom: f64,
    /// The shift of the content at the most of the motion, in frame units (x to the right, y
    /// up).
    pub shift: [f64; 2],
    /// The shift goes the other way in every second hold.
    pub turns: bool,
    /// The seconds that the motion takes to its most. A shorter hold goes a part of the way:
    /// so the speed of the camera is never more than the most over these seconds.
    pub seconds: f64,
}

/// The hold modes. Tune the values here: each command draws and checks with them.
pub const MODES: [HoldMode; 4] = [
    // A slow push-in: 4 % in 6 s, back during the next move.
    HoldMode {
        name: "push-in",
        shape: Shape::Away,
        zoom: 0.04,
        shift: [0.0, 0.0],
        turns: false,
        seconds: 6.0,
    },
    // A slow move to one side: 0.25 units (about 2 % of the width of the frame) in 6 s, to the
    // right and then to the left in the next hold, back during the next move.
    HoldMode {
        name: "drift",
        shape: Shape::Away,
        zoom: 0.0,
        shift: [0.25, 0.0],
        turns: true,
        seconds: 6.0,
    },
    // A very slow push-in and back in the hold: 2.5 % in 4 s, then back in 4 s.
    HoldMode {
        name: "breathe",
        shape: Shape::Breath,
        zoom: 0.025,
        shift: [0.0, 0.0],
        turns: false,
        seconds: 4.0,
    },
    // No motion: the frames of a chapter with no camera.
    HoldMode {
        name: "off",
        shape: Shape::Still,
        zoom: 0.0,
        shift: [0.0, 0.0],
        turns: false,
        seconds: 1.0,
    },
];

/// A hold shorter than this, in seconds, does not move the camera.
pub const MIN_HOLD: f64 = 1.0;

/// The ease of each segment of the camera, as the cubic Bézier of a Lottie keyframe: the
/// handle out of the first key (`x1`, `y1`) and the handle into the next (`x2`, `y2`). A soft
/// ease in and out, with no speed at each key.
pub const EASE: [f64; 4] = [0.37, 0.0, 0.63, 1.0];

impl HoldMode {
    /// The mode of `name`, if there is one.
    pub fn named(name: &str) -> Option<&'static HoldMode> {
        MODES.iter().find(|m| m.name == name)
    }

    /// The mode with no motion.
    pub fn off() -> &'static HoldMode {
        &MODES[3]
    }

    /// The names of the modes, as a list for a message: `push-in`, `drift`, ….
    pub fn names() -> String {
        MODES.iter().map(|m| format!("`{}`", m.name)).collect::<Vec<_>>().join(", ")
    }

    /// The camera at the most of the motion: one view, or two when the shift turns (one for
    /// each side). None for a mode with no motion.
    pub fn most(&self) -> Vec<View> {
        if self.shape == Shape::Still {
            return vec![];
        }
        let view = |sign: f64| View {
            zoom: self.zoom,
            shift: [sign * self.shift[0], sign * self.shift[1]],
        };
        if self.turns { vec![view(1.0), view(-1.0)] } else { vec![view(1.0)] }
    }

    fn at(&self, amount: f64, sign: f64) -> View {
        View {
            zoom: amount * self.zoom,
            shift: [amount * sign * self.shift[0], amount * sign * self.shift[1]],
        }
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

/// A time in which the camera does not hold: a move, or a clip.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Busy {
    /// A move that changes the picture, from its first output frame to the frame after it.
    Move(i64, i64),
    /// A clip (`embed`): nothing moves while it plays.
    Clip(i64, i64),
}

impl Busy {
    fn span(&self) -> (i64, i64) {
        match *self {
            Busy::Move(a, b) | Busy::Clip(a, b) => (a, b),
        }
    }
}

/// The keys of the camera of a chapter of `end` output frames, at `fps` frames a second, in
/// mode `mode`, with the moves and the clips `busy` in time order. The holds are the times
/// between them, after the end of the first move. Before the first key, and with no key, the
/// camera is at rest.
pub fn keys(mode: &HoldMode, busy: &[Busy], end: i64, fps: f64) -> Vec<Key> {
    let mut out: Vec<Key> = vec![];
    if mode.shape == Shape::Still {
        return out;
    }
    let mut key = |frame: i64, view: View| out.push(Key { frame, view });
    // The amount of the motion now (0 at rest, 1 at the most), its side, and the holds so far.
    let (mut amount, mut sign, mut holds) = (0.0_f64, 1.0_f64, 0_usize);
    let mut hold =
        |from: i64, to: i64, amount: &mut f64, sign: &mut f64, key: &mut dyn FnMut(i64, View)| {
            let seconds = (to - from) as f64 / fps;
            if seconds < MIN_HOLD {
                return;
            }
            match mode.shape {
                Shape::Still => {}
                Shape::Away => {
                    if *amount == 0.0 {
                        *sign = if mode.turns && holds % 2 == 1 { -1.0 } else { 1.0 };
                        holds += 1;
                    }
                    let most = (*amount + seconds / mode.seconds).min(1.0);
                    key(from, mode.at(*amount, *sign));
                    key(to, mode.at(most, *sign));
                    *amount = most;
                }
                Shape::Breath => {
                    let most = (seconds / 2.0 / mode.seconds).min(1.0);
                    key(from, View::default());
                    key(from + (to - from) / 2, mode.at(most, 1.0));
                    key(to, View::default());
                }
            }
        };
    // The end of the last move or clip after the first move: the start of the next hold.
    let mut after: Option<i64> = None;
    for b in busy {
        let (start, stop) = b.span();
        if let Some(from) = after {
            hold(from, start, &mut amount, &mut sign, &mut key);
        }
        match b {
            Busy::Move(..) => {
                if amount > 0.0 {
                    key(start, mode.at(amount, sign));
                    key(stop, View::default());
                    amount = 0.0;
                }
                after = Some(stop);
            }
            Busy::Clip(..) => {
                if after.is_some() {
                    after = Some(stop);
                }
            }
        }
    }
    if let Some(from) = after {
        hold(from, end.max(from), &mut amount, &mut sign, &mut key);
    }
    tidy(out)
}

/// Leaves out a key on the frame of the key before it (they have the same view), and a key
/// between two keys with its view (the camera stays there).
fn tidy(keys: Vec<Key>) -> Vec<Key> {
    let mut out: Vec<Key> = Vec::with_capacity(keys.len());
    for k in keys {
        if out.last().is_some_and(|last| last.frame == k.frame) {
            continue;
        }
        if out.len() >= 2 && out[out.len() - 1].view == k.view && out[out.len() - 2].view == k.view
        {
            out.pop();
        }
        out.push(k);
    }
    out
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

#[cfg(test)]
mod tests {
    use super::*;

    const FPS: f64 = 60.0;

    fn mode(name: &str) -> &'static HoldMode {
        HoldMode::named(name).unwrap()
    }

    /// A chapter of 30 s: moves of 1 s at 2 s, 8 s and 10 s (a short hold before it), a clip
    /// of 3 s at 20 s, and a move at 25 s.
    fn timeline() -> (Vec<Busy>, i64) {
        let s = |x: f64| (x * FPS) as i64;
        let busy = vec![
            Busy::Move(s(2.0), s(3.0)),
            Busy::Move(s(8.0), s(9.0)),
            Busy::Move(s(9.5), s(10.5)),
            Busy::Clip(s(20.0), s(23.0)),
            Busy::Move(s(25.0), s(26.0)),
        ];
        (busy, s(30.0))
    }

    /// The view of each output frame, with 4 samples between two frames.
    fn views(keys: &[Key], end: i64) -> Vec<View> {
        (0..end * 4).map(|q| view_at(keys, q as f64 / 4.0)).collect()
    }

    #[test]
    fn the_ease_starts_and_ends_with_no_speed() {
        assert_eq!(ease(0.0), 0.0);
        assert!((ease(1.0) - 1.0).abs() < 1e-12);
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
        let (busy, end) = timeline();
        assert!(keys(mode("off"), &busy, end, FPS).is_empty());
        assert!(mode("off").most().is_empty());
    }

    #[test]
    fn the_camera_never_jumps_and_stays_in_its_bounds() {
        let (busy, end) = timeline();
        for m in &MODES {
            let keys = keys(m, &busy, end, FPS);
            for pair in keys.windows(2) {
                assert!(pair[0].frame < pair[1].frame, "{}: {keys:?}", m.name);
            }
            let views = views(&keys, end);
            // A sample a quarter of a frame after another changes by a small part of the range
            // of the mode: the shortest segment here is a move of 1 s (240 samples).
            let step = 0.02 * (m.zoom.abs() + m.shift[0].abs() + m.shift[1].abs());
            for pair in views.windows(2) {
                let (a, b) = (pair[0], pair[1]);
                let change = (a.zoom - b.zoom).abs()
                    + (a.shift[0] - b.shift[0]).abs()
                    + (a.shift[1] - b.shift[1]).abs();
                assert!(change <= step + 1e-9, "{}: a jump of {change}", m.name);
            }
            for v in &views {
                assert!(v.zoom >= 0.0 && v.zoom <= m.zoom + 1e-12, "{}", m.name);
                assert!(v.shift[0].abs() <= m.shift[0].abs() + 1e-12, "{}", m.name);
            }
        }
    }

    #[test]
    fn the_camera_rests_before_the_first_move_and_goes_back_in_each_move() {
        let (busy, end) = timeline();
        let s = |x: f64| x * FPS;
        for name in ["push-in", "drift"] {
            let keys = keys(mode(name), &busy, end, FPS);
            // At rest up to the end of the first move.
            assert_eq!(view_at(&keys, s(3.0)), View::default(), "{name}");
            // Away in the hold after it, and back at rest at the end of the next move.
            assert_ne!(view_at(&keys, s(8.0)), View::default(), "{name}");
            assert_eq!(view_at(&keys, s(9.0)), View::default(), "{name}");
            // The hold of 0.5 s before the third move does not move it.
            assert_eq!(view_at(&keys, s(9.5)), View::default(), "{name}");
            // A clip holds the camera where it is.
            assert_eq!(view_at(&keys, s(20.0)), view_at(&keys, s(23.0)), "{name}");
            assert_eq!(view_at(&keys, s(26.0)), View::default(), "{name}");
        }
        let keys = keys(mode("breathe"), &busy, end, FPS);
        // In the hold from 3 s to 8 s, out and back.
        assert_eq!(view_at(&keys, s(8.0)), View::default());
        assert!(view_at(&keys, s(5.5)).zoom > 0.0);
    }

    #[test]
    fn a_long_hold_goes_to_the_most_and_no_further() {
        let s = |x: f64| (x * FPS) as i64;
        let busy = [Busy::Move(s(1.0), s(2.0)), Busy::Move(s(40.0), s(41.0))];
        let keys = keys(mode("push-in"), &busy, s(50.0), FPS);
        let at = view_at(&keys, s(40.0) as f64);
        assert!((at.zoom - 0.04).abs() < 1e-12);
        // A hold of 3 s goes half of the way.
        let busy = [Busy::Move(s(1.0), s(2.0)), Busy::Move(s(5.0), s(6.0))];
        let keys = super::keys(mode("push-in"), &busy, s(10.0), FPS);
        assert!((view_at(&keys, s(5.0) as f64).zoom - 0.02).abs() < 1e-12);
    }

    #[test]
    fn drift_turns_in_each_hold() {
        let s = |x: f64| (x * FPS) as i64;
        let busy = [Busy::Move(s(1.0), s(2.0)), Busy::Move(s(8.0), s(9.0))];
        let keys = keys(mode("drift"), &busy, s(15.0), FPS);
        assert!(view_at(&keys, s(8.0) as f64).shift[0] > 0.0);
        assert!(view_at(&keys, s(15.0) as f64).shift[0] < 0.0);
        assert_eq!(mode("drift").most().len(), 2);
    }

    #[test]
    fn the_keys_are_the_same_on_each_run() {
        let (busy, end) = timeline();
        for m in &MODES {
            assert_eq!(keys(m, &busy, end, FPS), keys(m, &busy, end, FPS));
        }
    }
}
