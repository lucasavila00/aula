//! More Manim animations and live values: [`rotate`], [`rotating`], [`move_along_path`], [`fade_transform`],
//! [`fade_transform_pieces`], [`fade_out_to`], [`ValueTracker`] and [`always_redraw`].
//! Updaters themselves are on [`Mob`] (`add_updater`); the engine runs them on each step.

use std::cell::Cell;
use std::collections::{HashMap, HashSet};
use std::rc::Rc;

use crate::anim::{Anim, Animation, Morph, Stage, align_children, lag, one_curve, sub_alpha};
use crate::color::{Color, color_at};
use crate::geometry::P;
use crate::graphing::arange;
use crate::limits::{CURVES, Count, FIELD_STEPS, product};
use crate::mobject::Mob;
use crate::path::Path;
use crate::random::Random;
use crate::rate::{Named, Rate};

// --- Rotate --------------------------------------------------------------------------

/// The point that a rotation turns about.
#[derive(Clone, Copy)]
pub enum Pivot {
    /// This point.
    Point(P),
    /// The critical point of the object in this direction, when the rotation begins
    /// ([`Mob::critical`]).
    Edge(P),
}

struct Rotation {
    mob: Mob,
    angle: f64,
    pivot: Pivot,
    /// The point of `pivot`, from `begin`.
    about: P,
    /// The lag between the members of `Rotate`. None for `Rotating`, which turns the whole object at
    /// each step, as in Manim: a lag has no effect.
    lag_ratio: Option<f64>,
    suspend: bool,
    remover: bool,
    /// Each member with points, its path at the start, and its token when the rotation declared it (or 0).
    start: Vec<(Mob, Path, u32)>,
    rate: Rate,
    declared: bool,
}

impl Animation for Rotation {
    fn begin(&mut self, stage: &mut Stage) {
        if self.suspend {
            self.mob.suspend_updating();
        }
        self.about = match self.pivot {
            Pivot::Point(p) => p,
            Pivot::Edge(direction) => self.mob.critical(direction),
        };
        let clock = stage.outbox.clock;
        self.declared = clock.is_some();
        let members = self.mob.family_with_points();
        let (count, lag_ratio) = (members.len(), self.lag_ratio.unwrap_or(0.0));
        // A leaf that is more than one time in the family shows its last place: each frame writes
        // it last. That place declares it, and the others mark it with the same token.
        let last: HashMap<usize, usize> =
            members.iter().enumerate().map(|(i, m)| (m.id(), i)).collect();
        self.start = members
            .into_iter()
            .enumerate()
            .map(|(i, m)| {
                let path = m.node().path.clone();
                let token = match clock {
                    Some(clock) if last[&m.id()] == i => {
                        if crate::declare::same_form(&m, &path, &path) {
                            let kind = crate::declare::DeclaredKind::Rotate {
                                path: path.clone(),
                                style: m.style(),
                                about: self.about,
                                angle: self.angle,
                            };
                            let (a, b) = lag(i, count, lag_ratio);
                            stage.outbox.segment(&m, (clock, a, b), &self.rate, kind)
                        } else {
                            self.declared = false;
                            0
                        }
                    }
                    _ => 0,
                };
                (m, path, token)
            })
            .collect();
        for i in 0..count {
            self.start[i].2 = self.start[last[&self.start[i].0.id()]].2;
        }
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let o = self.about;
        let (count, lag_ratio) = (self.start.len(), self.lag_ratio.unwrap_or(0.0));
        for (i, (m, p, token)) in self.start.iter().enumerate() {
            let t = sub_alpha(alpha, i, count, lag_ratio, &|t| self.rate.at(t));
            let (s, c) = (self.angle * t).sin_cos();
            let mut p = p.clone();
            p.map(&|q: P| {
                let d = [q[0] - o[0], q[1] - o[1]];
                [o[0] + d[0] * c - d[1] * s, o[1] + d[0] * s + d[1] * c]
            });
            m.node_mut().path = p;
            if *token != 0 {
                m.own(*token);
            }
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.interpolate(1.0, stage);
        if self.suspend {
            self.mob.resume_updating();
        }
        if self.remover {
            stage.remove(&self.mob);
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn curve(&self) -> Option<Rate> {
        one_curve(&self.rate, self.start.len(), self.lag_ratio.unwrap_or(0.0))
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = self.lag_ratio.map(|_| lag_ratio);
    }
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn set_suspend_updating(&mut self, suspend: bool) {
        self.suspend = suspend;
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// Manim `Rotate(mob, angle, about_point=about)`: turns along the arc.
pub fn rotate(mob: &Mob, angle: f64, about: P) -> Anim {
    turn(mob, angle, Pivot::Point(about), Named::Smooth, false, Some(0.0))
}

/// Manim `Rotating(mob, angle)`: turns about `pivot` at one speed. The updaters of `mob` pause.
pub fn rotating(mob: &Mob, angle: f64, pivot: Pivot) -> Anim {
    turn(mob, angle, pivot, Named::Linear, true, None)
}

fn turn(
    mob: &Mob,
    angle: f64,
    pivot: Pivot,
    rate: Named,
    suspend: bool,
    lag_ratio: Option<f64>,
) -> Anim {
    Anim::new(Box::new(Rotation {
        mob: mob.clone(),
        angle,
        pivot,
        about: [0.0, 0.0],
        lag_ratio,
        suspend,
        remover: false,
        start: vec![],
        rate: Rate::Named(rate),
        declared: false,
    }))
}

// --- MoveAlongPath ---------------------------------------------------------------------

/// A member with points of the object of a [`MoveAlong`].
struct Follower {
    leaf: Mob,
    /// The mark of the declaration of the leaf.
    token: u32,
    /// The count of the writes of the leaf when it was declared.
    writes: u32,
}

struct MoveAlong {
    mob: Mob,
    route: Mob,
    rate: Rate,
    suspend: bool,
    remover: bool,
    /// The leaves that follow their declaration: none when the animation did not declare them, or
    /// from the frame on which the object or the route is another one than at the start.
    followers: Vec<Follower>,
    /// The path of the route when the animation declared it, and the count of its writes.
    declared_route: (Path, u32),
    declared: bool,
}

impl MoveAlong {
    /// Moves the centre of the object to its point of the route at linear progress `alpha`. The
    /// object moves from where it is: an updater of it can turn it on the way.
    fn place(&self, alpha: f64) {
        self.mob.move_to(self.route.point_from_proportion(self.rate.at(alpha)));
    }

    /// Declares each leaf of the object on the clock that the animation begins on, if any.
    fn declare(&mut self, stage: &mut Stage) {
        let Some(clock) = stage.outbox.clock else { return };
        let leaves = self.mob.family_with_points();
        // A leaf that is more than one time in the family moves more than one time on each frame.
        let once = leaves.iter().map(Mob::id).collect::<HashSet<usize>>().len() == leaves.len();
        let drawn = |m: &Mob| {
            let path = &m.node().path;
            crate::declare::same_form(m, path, path)
        };
        self.declared = once && leaves.iter().all(drawn);
        if !self.declared {
            return;
        }
        let route = self.route.node().path.clone();
        self.declared_route = (route.clone(), self.route.writes());
        stage.outbox.follow(&self.route);
        let centre = self.mob.get_center();
        for leaf in leaves {
            let kind = crate::declare::DeclaredKind::Along {
                path: leaf.node().path.clone(),
                style: leaf.style(),
                route: route.clone(),
                centre,
            };
            let writes = leaf.writes();
            let token = stage.outbox.segment(&leaf, (clock, 1.0, 0.0), &self.rate, kind);
            self.followers.push(Follower { leaf, token, writes });
        }
    }

    /// Whether the object and the route are as the declaration says: only this animation wrote
    /// the leaves, and the route has the path of the start.
    fn as_declared(&self) -> bool {
        let (route, writes) = &self.declared_route;
        (self.route.writes() == *writes || self.route.node().path == *route)
            && self
                .followers
                .iter()
                .all(|f| f.leaf.owner() == f.token || f.leaf.writes() == f.writes)
    }
}

impl Animation for MoveAlong {
    fn begin(&mut self, stage: &mut Stage) {
        if self.suspend {
            self.mob.suspend_updating();
        }
        self.place(0.0);
        self.declare(stage);
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        if !self.as_declared() {
            self.followers.clear();
        }
        self.place(alpha);
        for f in &self.followers {
            f.leaf.own(f.token);
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.interpolate(1.0, stage);
        if self.suspend {
            self.mob.resume_updating();
        }
        if self.remover {
            stage.remove(&self.mob);
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn curve(&self) -> Option<Rate> {
        Some(self.rate.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn set_suspend_updating(&mut self, suspend: bool) {
        self.suspend = suspend;
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// Manim `MoveAlongPath(mob, route)`: the centre of `mob` goes along the path of `route`, by its
/// length. The updaters of `mob` run ([`Animation::set_suspend_updating`]).
pub fn move_along_path(mob: &Mob, route: &Mob) -> Anim {
    Anim::new(Box::new(MoveAlong {
        mob: mob.clone(),
        route: route.clone(),
        rate: Rate::Named(Named::Smooth),
        suspend: false,
        remover: false,
        followers: vec![],
        declared_route: (Path::default(), 0),
        declared: false,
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
    let mut m = fade_morph(a, b, stretch, dim, pieces);
    m.introducer = true;
    m.remover = true;
    m.restore_after_remove = true;
    m.replace_with = Some(b.clone());
    Anim::new(Box::new(m))
}

/// The morph of [`fade_transform`] and [`fade_transform_pieces`], without what they do to the
/// stage: its object is the group of `a` and a copy of `b`.
pub(crate) fn fade_morph(a: &Mob, b: &Mob, stretch: bool, dim: usize, pieces: bool) -> Morph {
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
    Morph::new(&group, start, end)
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
            rate: Rate::Named(Named::Smooth),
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
        self.cell.set(self.from + (self.to - self.from) * self.rate.at(alpha));
    }
    fn finish(&mut self, _stage: &mut Stage) {
        self.cell.set(self.to);
    }
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn formula(&self) -> bool {
        false
    }
    fn curve(&self) -> Option<Rate> {
        Some(self.rate.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
}

/// Manim `always_redraw(make)`: an object rebuilt by `make` on each step of each play.
pub fn always_redraw(make: impl Fn() -> Mob + 'static) -> Mob {
    let m = make();
    let holder = Mob::group([]);
    holder.become_copy_of(&m);
    holder.add_updater(move |h| {
        h.become_copy_of(&make());
    });
    holder
}

/// The point of a homotopy: `f` takes the point relative to `about` and its result is moved back
/// by `about` (`p - about` given to `f`, then `f(relative) + about`).
pub fn homotopy_point(p: P, about: P, f: impl FnOnce(P) -> P) -> P {
    let relative = [p[0] - about[0], p[1] - about[1]];
    let r = f(relative);
    [r[0] + about[0], r[1] + about[1]]
}

/// The time step of `PhaseFlow` at progress `t` from `last`: `virtual_time * (t - last)`.
pub fn phase_flow_dt(virtual_time: f64, t: f64, last: f64) -> f64 {
    virtual_time * (t - last)
}

/// The point of `PhaseFlow`: `p + dt * v`.
pub fn phase_flow_point(p: P, v: P, dt: f64) -> P {
    [p[0] + dt * v[0], p[1] + dt * v[1]]
}

/// The colour of a vector field at `value`: `colors` spread evenly from `min` to `max`, mixed
/// as `interpolateColor` (Manim `VectorField.pos_to_color`). `colors` has one colour or more.
pub fn vector_field_color(value: f64, min: f64, max: f64, colors: &[Color]) -> Color {
    let share = if max == min { 0.0 } else { (value - min) / (max - min) };
    color_at(colors, share.clamp(0.0, 1.0) * (colors.len() - 1) as f64)
}

/// The colours of `values` for `getVectorizedRgbaGradientFunction`: each value scaled from
/// `start`..`end` to the gradient of `colors`, as `[r, g, b, opacity]` from 0 to 1.
pub fn vectorized_rgba_gradient(
    values: &[f64],
    start: f64,
    end: f64,
    colors: &[Color],
    opacity: f64,
) -> Vec<[f64; 4]> {
    values
        .iter()
        .map(|&v| {
            let hex = vector_field_color(v, start, end, colors).to_hex();
            let [r, g, b, _] = crate::color::channels(&hex, 1.0).unwrap_or([0.0, 0.0, 0.0, 1.0]);
            [r, g, b, opacity]
        })
        .collect()
}

/// The points of a field range: `x` and `y` are `[min, max]` or `[min, max, step]` (the step
/// is 0.5), the frame by default, and the end is included (Manim `field_ranges`). The grid of
/// both ranges has a limit of points.
pub fn field_ranges(
    x: Option<(f64, f64, Option<f64>)>,
    y: Option<(f64, f64, Option<f64>)>,
) -> Result<(Vec<f64>, Vec<f64>), String> {
    let full = |r: Option<(f64, f64, Option<f64>)>, half: f64, name: &str| {
        let (lo, hi, d) = match r {
            Some((lo, hi, step)) => (lo, hi, step.unwrap_or(0.5)),
            None => ((-half).floor(), half.ceil(), 0.5),
        };
        arange(lo, hi + d, d).map_err(|e| format!("{name} {e}"))
    };
    let xs = full(x, crate::FRAME_WIDTH / 2.0, "xRange")?;
    let ys = full(y, crate::FRAME_HEIGHT / 2.0, "yRange")?;
    product(&[("xRange", xs.len()), ("yRange", ys.len())], CURVES)?;
    Ok((xs, ys))
}

/// The step of a field range: its third value, or 0.5.
fn field_step(r: Option<(f64, f64, Option<f64>)>) -> f64 {
    r.and_then(|r| r.2).unwrap_or(0.5)
}

/// One line of `StreamLines`: its anchors and the centre used for its colour.
pub struct StreamLine {
    /// The anchors of the line, before smoothing.
    pub anchors: Vec<P>,
    /// The middle anchor, for the colour of the field.
    pub middle: P,
}

/// The lines of `StreamLines`: agents start near each grid point of `x_range` × `y_range` and
/// move with `func` for `virtual_time`, in steps of `dt`. `noise_factor` is how far each start
/// moves (half the y step by default); `padding` is how far an agent can leave the area;
/// `max_anchors_per_line` (1 or more) thins its points (Manim `StreamLines`).
pub fn stream_lines(
    func: impl Fn(P) -> Option<P>,
    x_range: Option<(f64, f64, Option<f64>)>,
    y_range: Option<(f64, f64, Option<f64>)>,
    noise_factor: Option<f64>,
    n_repeats: Count,
    dt: f64,
    virtual_time: f64,
    max_anchors_per_line: Count,
    padding: f64,
) -> Result<Vec<StreamLine>, String> {
    let (xs, ys) = field_ranges(x_range, y_range)?;
    let (x_step, y_step) = (field_step(x_range), field_step(y_range));
    let noise = noise_factor.unwrap_or(y_step / 2.0);
    let mut random = Random::new(0);
    let x_min = xs.first().copied().unwrap_or(0.0);
    let x_max = xs.last().copied().unwrap_or(0.0) + x_step;
    let y_min = ys.first().copied().unwrap_or(0.0);
    let y_max = ys.last().copied().unwrap_or(0.0) + y_step;
    let outside = |p: P| {
        p[0] < x_min - padding
            || p[0] > x_max + padding - x_step
            || p[1] < y_min - padding
            || p[1] > y_max + padding - y_step
    };
    let max_steps = Count::of_steps(dt, (virtual_time / dt).ceil() + 1.0)
        .map_err(|e| format!("virtualTime {e}"))?;
    let grid = [("nRepeats", n_repeats.get()), ("xRange", xs.len()), ("yRange", ys.len())];
    product(&grid, CURVES)?;
    product(&[&grid[..], &[("virtualTime / dt", max_steps.get())]].concat(), FIELD_STEPS)?;
    let mut out = Vec::new();
    for _ in 0..n_repeats.get() {
        for &x in &xs {
            for &y in &ys {
                let (r1, r2) = (random.next(), random.next());
                let start = [x - noise / 2.0 + noise * r1, y - noise / 2.0 + noise * r2];
                let mut points = vec![start];
                for _ in 0..max_steps.get() {
                    let last = *points.last().unwrap_or(&start);
                    let Some(v) = func(last) else { break };
                    let next = [last[0] + v[0] * dt, last[1] + v[1] * dt];
                    if outside(next) {
                        break;
                    }
                    points.push(next);
                }
                let every = (points.len() / max_anchors_per_line.get()).max(1);
                let anchors: Vec<P> = points.into_iter().step_by(every).collect();
                if anchors.len() < 2 {
                    continue;
                }
                let middle = anchors[anchors.len() / 2];
                out.push(StreamLine { anchors, middle });
            }
        }
    }
    Ok(out)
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
        let t = ValueTracker::new(0.2);
        let drawn = always_redraw({
            let t = t.clone();
            move || line([0.0, 0.0], [1.0, t.get_value()])
        });
        play(t.animate_to(1.0), &mut stage, 3);
        drawn.update_of(true);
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
        assert!(stage.mobjects().is_empty());
        assert!((a.width() - 1.0).abs() < 1e-9);
    }

    // Manim's `align_submobjects`: the source gets as many children as the target.
    #[test]
    fn fade_transform_pieces_aligns_the_children() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0)]);
        let b = Mob::group([rectangle(1.0, 1.0).shift([2.0, 0.0]), rectangle(1.0, 1.0)]);
        stage.add(&a);
        play(fade_transform_pieces(&a, &b, true, 1), &mut stage, 4);
        assert_eq!(stage.mobjects(), [b]);
        assert_eq!(a.children().len(), 2);
    }
}
