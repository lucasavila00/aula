//! More Manim animations and live values: [`move_along_path`], [`rotate`],
//! [`fade_transform`], [`fade_transform_pieces`], [`fade_out_to`], [`ValueTracker`] and
//! [`always_redraw`]. Updaters themselves are on [`Mob`] (`add_updater`); the engine
//! runs them on every frame.

use std::cell::Cell;
use std::rc::Rc;

use crate::anim::{Anim, Animation, Morph, Stage, align_children};
use crate::geometry::P;
use crate::mobject::Mob;
use crate::path::Path;
use crate::rate::{Rate, smooth};

// --- MoveAlongPath -------------------------------------------------------------------

struct AlongPath {
    mob: Mob,
    path: Path,
    rate: Rate,
}

impl Animation for AlongPath {
    fn begin(&mut self, _stage: &mut Stage) {}
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        self.mob.move_to(self.path.point_from_proportion((self.rate)(alpha)));
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.interpolate(1.0, stage);
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
}

/// Manim `MoveAlongPath(mob, path)`: the centre of `mob` follows `path` by arc length.
pub fn move_along_path(mob: &Mob, path: &Mob) -> Anim {
    let path = path.node().path.clone();
    Anim::new(Box::new(AlongPath { mob: mob.clone(), path, rate: Rc::new(smooth) }))
}

// --- Rotate --------------------------------------------------------------------------

struct Rotation {
    mob: Mob,
    angle: f64,
    about: P,
    start: Vec<(Mob, Path)>,
    rate: Rate,
}

impl Animation for Rotation {
    fn begin(&mut self, _stage: &mut Stage) {
        self.start =
            self.mob.family().into_iter().map(|m| (m.clone(), m.node().path.clone())).collect();
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let (s, c) = (self.angle * (self.rate)(alpha)).sin_cos();
        let o = self.about;
        for (m, p) in &self.start {
            let mut p = p.clone();
            p.map(&|q: P| {
                let d = [q[0] - o[0], q[1] - o[1]];
                [o[0] + d[0] * c - d[1] * s, o[1] + d[0] * s + d[1] * c]
            });
            m.node_mut().path = p;
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.interpolate(1.0, stage);
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
}

/// Manim `Rotate(mob, angle, about_point=about)`: turns along the arc.
pub fn rotate(mob: &Mob, angle: f64, about: P) -> Anim {
    Anim::new(Box::new(Rotation {
        mob: mob.clone(),
        angle,
        about,
        start: vec![],
        rate: Rc::new(smooth),
    }))
}

// --- fades ---------------------------------------------------------------------------

/// Manim `FadeTransform(a, b)`: `a` stretches onto `b` while fading out, and `b`
/// grows from `a`'s box while fading in; then `b` replaces `a`, which is restored. With
/// `stretch` false, each fits the other's size along `dim` (0 x, 1 y) and keeps its shape.
pub fn fade_transform(a: &Mob, b: &Mob, stretch: bool, dim: usize) -> Anim {
    fade(a, b, stretch, dim, false)
}

/// Manim `FadeTransformPieces(a, b)`: [`fade_transform`] member by member. First `a` gets
/// as many children as `b` (and `b`'s copy as many as `a`). Then each member of the family
/// of one takes the box of the member at the same place in the family of the other. It is
/// one animation, as in Manim: the rate and the lag ratio apply to all the members with
/// points together.
pub fn fade_transform_pieces(a: &Mob, b: &Mob, stretch: bool, dim: usize) -> Anim {
    fade(a, b, stretch, dim, true)
}

fn fade(a: &Mob, b: &Mob, stretch: bool, dim: usize, pieces: bool) -> Anim {
    let ghost = b.copy();
    let group = Mob::group([a.clone(), ghost]);
    let to = move |source: &Mob, target: &Mob| {
        if pieces {
            for (s, t) in source.family().iter().zip(target.family()) {
                ghost_to(s, &t, stretch, dim);
            }
        } else {
            ghost_to(source, target, stretch, dim);
        }
    };
    let start = Box::new(move |g: &Mob| {
        let s = g.copy();
        let (from, to_mob) = (s.child(0), s.child(1));
        to(&to_mob, &from);
        s
    });
    let end = Box::new(move |g: &Mob| {
        // Manim's `FadeTransformPieces.begin`: `align_submobjects` before the copies.
        if pieces {
            align_children(&g.child(0), &g.child(1));
        }
        let e = g.copy();
        let (from, to_mob) = (e.child(0), e.child(1));
        to(&from, &to_mob);
        e
    });
    let mut m = Morph::new(&group, start, end);
    m.introducer = true;
    m.remover = true;
    m.restore_after_remove = true;
    m.replace_with = Some(b.clone());
    Anim::new(Box::new(m))
}

/// Manim's `FadeTransform.ghost_to`: `source` takes the box of `target` (when it has points
/// or members), then becomes invisible.
fn ghost_to(source: &Mob, target: &Mob, stretch: bool, dim: usize) {
    if target.has_points() || !target.children().is_empty() {
        if stretch {
            source.replace_stretched(target);
        } else {
            if dim == 0 {
                source.scale_to_fit_width(target.width());
            } else {
                source.scale_to_fit_height(target.height());
            }
            source.move_to_mob(target);
        }
    }
    source.set_opacity(0.0);
}

/// Manim `FadeOut(m, target_position=point)`: fades out while moving to `point`.
pub fn fade_out_to(mob: &Mob, point: P) -> Anim {
    let mut m =
        Morph::new(mob, Box::new(Mob::copy), Box::new(move |m| m.copy().move_to(point).fade(1.0)));
    m.remover = true;
    m.restore_after_remove = true;
    Anim::new(Box::new(m))
}

// --- ValueTracker --------------------------------------------------------------------

/// Manim `ValueTracker`: a number that animations change and updaters read. It is not
/// drawn and not on stage. Clones share the value.
#[derive(Clone, Debug)]
pub struct ValueTracker(Rc<Cell<f64>>);

impl ValueTracker {
    /// A tracker holding `value`.
    pub fn new(value: f64) -> ValueTracker {
        ValueTracker(Rc::new(Cell::new(value)))
    }
    /// The value now.
    pub fn get_value(&self) -> f64 {
        self.0.get()
    }
    /// Sets the value now.
    pub fn set_value(&self, value: f64) {
        self.0.set(value);
    }
    /// Manim `tracker.animate.set_value(value)`.
    pub fn animate_to(&self, value: f64) -> Anim {
        Anim::new(Box::new(Track {
            cell: self.0.clone(),
            from: 0.0,
            to: value,
            rate: Rc::new(smooth),
        }))
    }
    /// Manim `tracker.animate.increment_value(delta)`.
    pub fn animate_by(&self, delta: f64) -> Anim {
        self.animate_to(self.get_value() + delta)
    }
}

struct Track {
    cell: Rc<Cell<f64>>,
    from: f64,
    to: f64,
    rate: Rate,
}

impl Animation for Track {
    fn begin(&mut self, _stage: &mut Stage) {
        self.from = self.cell.get();
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        self.cell.set(self.from + (self.to - self.from) * (self.rate)(alpha));
    }
    fn finish(&mut self, _stage: &mut Stage) {
        self.cell.set(self.to);
    }
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
}

/// Manim `always_redraw(make)`: an object rebuilt by `make` on every frame.
pub fn always_redraw(make: impl Fn() -> Mob + 'static) -> Mob {
    let m = make();
    let holder = Mob::group([]);
    holder.become_copy_of(&m);
    holder.add_updater(move |h, _| {
        h.become_copy_of(&make());
    });
    holder
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::shapes::{line, rectangle};

    fn play(mut a: Anim, stage: &mut Stage, frames: usize) {
        a.0.begin(stage);
        for k in 0..frames {
            a.0.interpolate((k + 1) as f64 / frames as f64, stage);
        }
        a.0.finish(stage);
    }

    #[test]
    fn motions_and_trackers() {
        let mut stage = Stage::default();
        let r = rectangle(0.2, 0.2);
        play(move_along_path(&r, &line([0.0, 0.0], [2.0, 0.0])), &mut stage, 4);
        assert!((r.x() - 2.0).abs() < 1e-9);

        let t = ValueTracker::new(0.2);
        let drawn = always_redraw({
            let t = t.clone();
            move || line([0.0, 0.0], [1.0, t.get_value()])
        });
        play(t.animate_to(1.0), &mut stage, 3);
        drawn.update(0.1);
        assert!((drawn.top() - 1.0).abs() < 1e-9);

        let (a, b) = (rectangle(1.0, 1.0), rectangle(2.0, 2.0).shift([3.0, 0.0]));
        stage.add(&a);
        play(
            crate::anim::succession(vec![
                fade_transform(&a, &b, true, 1),
                crate::anim::fade_out(&b),
            ]),
            &mut stage,
            6,
        );
        assert!(stage.mobjects.is_empty());
        assert!((a.width() - 1.0).abs() < 1e-9);
    }

    // Manim CE 0.22.1 applies the rate of `FadeTransformPieces` once, to the whole
    // transform: with `t * t`, at progress 0.5 each square is a quarter of the way.
    #[test]
    fn fade_transform_pieces_follows_its_rate() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(2.0, 2.0), rectangle(2.0, 2.0).shift([2.0, 0.0])]);
        let b = Mob::group([
            crate::shapes::circle(1.0).shift([3.0, 0.0]),
            crate::shapes::circle(1.0).shift([5.0, 0.0]),
        ]);
        stage.add(&a);
        let mut anim = fade_transform_pieces(&a, &b, true, 1).rate(|t| t * t);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.5, &mut stage);
        assert!((a.child(0).x() - 0.75).abs() < 1e-9, "{}", a.child(0).x());
        assert!((a.child(1).x() - 2.75).abs() < 1e-9, "{}", a.child(1).x());
        anim.0.finish(&mut stage);
        assert_eq!(stage.mobjects, vec![b.clone()]);
        assert!(a.child(0).x().abs() < 1e-9);
    }

    // Manim's `align_submobjects`: the source gets as many children as the target.
    #[test]
    fn fade_transform_pieces_aligns_the_children() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0)]);
        let b = Mob::group([rectangle(1.0, 1.0).shift([2.0, 0.0]), rectangle(1.0, 1.0)]);
        stage.add(&a);
        play(fade_transform_pieces(&a, &b, true, 1), &mut stage, 4);
        assert_eq!(stage.mobjects, vec![b]);
        assert_eq!(a.children().len(), 2);
    }
}
