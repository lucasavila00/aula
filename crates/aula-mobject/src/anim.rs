//! Animations, ported from Manim's semantics.
//!
//! An [`Anim`] wraps any [`Animation`]. The engine plays animations together: it calls
//! `begin` on each, then `interpolate` once per frame with the linear progress
//! (0..=1, the animation applies its own rate function), then `finish`.
//!
//! Most animations are a `Morph`: every family member with points moves from a start
//! state to a target state (Manim's `Transform`, after `align_data`). The constructors
//! below set the two states:
//!
//! | Manim | here |
//! |---|---|
//! | `Transform(a, b)` | [`transform`] |
//! | `ReplacementTransform(a, b)` | [`replacement_transform`] |
//! | `FadeIn(m, shift=v)` / `FadeOut(m, shift=v)` | [`fade_in`], [`fade_out`] + [`Anim::shift`] |
//! | `GrowFromEdge(m, edge)`, `GrowFromCenter`, `GrowArrow` | [`grow_from_edge`], [`grow_from_center`], [`grow_arrow`] |
//! | `m.animate.shift(v).set_opacity(0)` | `animate(&m, \|t\| { t.shift(v); t.set_opacity(0.0); })` |
//! | `MoveToTarget(m)` | [`move_to_target`] |
//! | `Indicate(m, scale_factor, color)` | [`indicate`] |
//! | `TransformMatchingTex(a, b)` | [`transform_matching`] |
//! | `Create(m)` / `Uncreate(m)` | [`create`], [`uncreate`] |
//! | `LaggedStart(*anims, lag_ratio=r)` / `AnimationGroup` | [`lagged_start`], [`group`] |
//! | `Succession(*anims)` / `Wait()` | [`succession`], [`wait`] |
//!
//! Change the rate function with [`Anim::rate`], the stagger of family members with
//! [`Anim::lag_ratio`] and the run time with [`Anim::with_run_time`].

use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::f64::consts::TAU;
use std::rc::Rc;

use crate::camera_effect::CameraEffects;
use crate::color::Color;
use crate::declare::{
    DeclaredClock, DeclaredKind, DeclaredSegment, Outbox, Window, drawable, same_ends, same_form,
};
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Mob, Style};
use crate::path::Path;
use crate::rate::{Named, Rate};

/// Manim's `path_func`: the points at progress `t`, from the start points and the end
/// points of one member, in order.
pub(crate) type PathFunc = Rc<dyn Fn(&[P], &[P], f64) -> Vec<P>>;

/// The stage: the list of top-level objects, in drawing order (Manim's `Scene.mobjects`).
#[derive(Default, Debug)]
pub struct Stage {
    /// Top-level objects.
    mobjects: Vec<Mob>,
    /// Manim's `foreground_mobjects`: each `add` moves them back to the front.
    pub foreground: Vec<Mob>,
    /// The serial numbers of the members of the objects on stage ([`Stage::ids`]).
    ids: RefCell<Ids>,
    /// What the animations declare ([`crate::declare`]).
    pub(crate) outbox: Outbox,
    /// The camera frame, from its first use ([`Stage::camera_frame`]).
    pub(crate) camera_frame: Option<Mob>,
    /// The light and the focus of the camera, from their first use ([`crate::camera_effect`]).
    pub(crate) effects: Option<CameraEffects>,
    /// The zoomed camera, from its first use ([`Stage::zoomed`]).
    pub(crate) zoomed: Option<crate::zoomed::Zoomed>,
}

/// The serial numbers of the members of the objects on stage, each with the number of times that
/// it is a member, and the count of the changes of children ([`crate::mobject::structure`]) when
/// they were found. A change of children makes them old.
#[derive(Default, Debug)]
struct Ids {
    valid: bool,
    structure: u64,
    set: HashMap<usize, u32>,
}

/// True when `m` or a member of it is in `remove`.
fn holds_any(m: &Mob, remove: &HashSet<usize>) -> bool {
    remove.contains(&m.id()) || m.node().children().iter().any(|c| holds_any(c, remove))
}

fn restructure(list: &[Mob], remove: &HashSet<usize>) -> Vec<Mob> {
    let mut out = Vec::new();
    for m in list {
        if remove.contains(&m.id()) {
            continue;
        }
        if holds_any(m, remove) {
            // Manim splits a parent whose member is added or removed on its own.
            out.extend(restructure(&m.children(), remove));
        } else {
            out.push(m.clone());
        }
    }
    out
}

/// The serial numbers of the members of `ms`.
fn family_ids<'a>(ms: impl IntoIterator<Item = &'a Mob>) -> HashSet<usize> {
    ms.into_iter().flat_map(Mob::family).map(|m| m.id()).collect()
}

/// The serial numbers of the members of `ms`, each with the number of times that it is a member.
fn family_counts<'a>(ms: impl IntoIterator<Item = &'a Mob>) -> HashMap<usize, u32> {
    let mut counts = HashMap::new();
    for m in ms.into_iter().flat_map(Mob::family) {
        *counts.entry(m.id()).or_insert(0) += 1;
    }
    counts
}

impl Stage {
    /// A stage with `mobjects` on it, in drawing order.
    #[cfg(any(test, feature = "test-support"))]
    pub fn of(mobjects: Vec<Mob>) -> Stage {
        Stage { mobjects, ..Stage::default() }
    }

    /// The top-level objects, in drawing order.
    pub fn mobjects(&self) -> &[Mob] {
        &self.mobjects
    }

    /// Starts the animations of a play, each on its own clock of as many steps as `steps` has at its place. With
    /// `declares`, they declare what they change ([`crate::declare`]), and [`Stage::declared`] gives it.
    pub fn begin(&mut self, anims: &mut [Anim], steps: &[usize], declares: bool) {
        self.outbox.record(declares);
        for (anim, &steps) in anims.iter_mut().zip(steps) {
            self.outbox.clock = self.outbox.root(steps);
            anim.0.begin(self);
        }
        self.outbox.clock = None;
    }

    /// The clocks and the segments that the animations declared since the last call.
    pub fn declared(&mut self) -> (Vec<DeclaredClock>, Vec<DeclaredSegment>) {
        self.outbox.take()
    }

    /// Whether what the animations declared since the last [`Stage::declared`] is not enough to draw the play: an
    /// object follows a route that moves, or the camera frame changes in a way that a segment does not have. Then
    /// the frame sink must see each step.
    pub fn needs_steps(&self) -> bool {
        self.outbox.moves_a_route() || self.outbox.reads_steps()
    }

    /// The sink records `steps` steps for each frame of the play that began: its clocks count these steps.
    pub fn steps_in_frame(&mut self, steps: usize) {
        self.outbox.in_steps(steps);
    }

    /// Ends the play: an animation that begins now declares nothing.
    pub fn end(&mut self) {
        self.outbox.record(false);
    }

    /// Keeps only the top-level objects for which `keep` is true.
    pub fn retain(&mut self, keep: impl FnMut(&Mob) -> bool) {
        self.mobjects.retain(keep);
        self.ids.get_mut().valid = false;
    }

    /// The serial numbers of every member of the objects on stage.
    fn ids(&self) -> std::cell::Ref<'_, HashMap<usize, u32>> {
        let structure = crate::mobject::structure();
        {
            let mut ids = self.ids.borrow_mut();
            if !ids.valid || ids.structure != structure {
                ids.set = family_counts(&self.mobjects);
                ids.valid = true;
                ids.structure = structure;
            }
        }
        std::cell::Ref::map(self.ids.borrow(), |ids| &ids.set)
    }

    /// Manim's `Scene.add`: moves `m` to the end; a parent that holds `m` (or any of its
    /// members) is split into its other members.
    /// The foreground objects go back to the front (Manim adds them after `m`).
    /// The camera frame is not in the list: nothing changes for it.
    pub fn add(&mut self, m: &Mob) {
        if m.is_camera_frame() {
            return;
        }
        let added: Vec<Mob> = std::iter::once(m.clone())
            .chain(self.foreground.iter().filter(|f| *f != m).cloned())
            .collect();
        let family = family_counts(&added);
        let (on_stage, alone) = {
            let ids = self.ids();
            let on_stage = family.keys().any(|id| ids.contains_key(id));
            // Each member is on the stage only as often as in `added`: no other object holds it.
            (on_stage, family.iter().all(|(id, n)| ids.get(id) == Some(n)))
        };
        if on_stage && alone && self.mobjects.ends_with(&added) {
            // `added` is already at the end, and no other object holds a member of it: the stage
            // stays as it is (a group of animations adds an object that its animation adds
            // again).
            return;
        }
        if on_stage {
            let family: HashSet<usize> = family.into_keys().collect();
            self.mobjects = restructure(&self.mobjects, &family);
            self.ids.get_mut().valid = false;
        } else {
            let ids = &mut self.ids.get_mut().set;
            for (id, n) in family {
                *ids.entry(id).or_insert(0) += n;
            }
        }
        self.mobjects.extend(added);
    }

    /// Manim's `Scene.remove`: removes `m`; a parent that holds it is split into its other
    /// members. It also leaves the foreground. As in Manim (which does not extract the family),
    /// a member of `m` that is also on the stage by itself stays: the cursor of
    /// `UntypeWithCursor` is a member of the text and on the stage. When `m` is not on the
    /// stage, its members leave it: `remove(&Mob::group([a, b]))` removes `a` and `b`. A member of `m`
    /// that is in the foreground leaves too: `add` put it on the stage by itself, and not the author
    /// (`FadeOut` of a group of two foreground objects removes both).
    pub fn remove(&mut self, m: &Mob) {
        let family = family_ids([m]);
        let gone: HashSet<usize> = if self.contains(m) {
            let kept_in_front =
                self.foreground.iter().map(Mob::id).filter(|id| family.contains(id));
            kept_in_front.chain([m.id()]).collect()
        } else {
            family
        };
        self.mobjects = restructure(&self.mobjects, &gone);
        self.foreground = restructure(&self.foreground, &gone);
        self.ids.get_mut().valid = false;
    }

    /// Manim's `Scene.add_foreground_mobjects`: `ms` go to the end of the foreground, then
    /// to the front of the stage.
    pub fn add_foreground(&mut self, ms: &[Mob]) {
        self.foreground.retain(|f| !ms.contains(f));
        self.foreground.extend(ms.iter().cloned());
        for m in ms {
            self.add(m);
        }
    }

    /// Manim's `Scene.remove_foreground_mobjects`: `ms` leave the foreground and stay on
    /// the stage.
    pub fn remove_foreground(&mut self, ms: &[Mob]) {
        self.foreground = restructure(&self.foreground, &family_ids(ms));
    }

    /// Manim's `Scene.replace(old, new)`: `new` takes the place of `old` on the stage, in
    /// the foreground or inside a member; false when `old` is not there.
    pub fn replace(&mut self, old: &Mob, new: &Mob) -> bool {
        let mut done = false;
        for list in [&mut self.mobjects, &mut self.foreground] {
            if let Some(i) = list.iter().position(|m| m == old) {
                list[i] = new.clone();
                done = true;
            } else if !done {
                done = list.iter().any(|m| m.replace_child(old, new));
            }
        }
        self.ids.get_mut().valid = false;
        done
    }

    /// Manim's `Scene.bring_to_back`: moves `ms` to the start, in their order; a parent
    /// that holds one of them (or any of its members) is split into its other members. An
    /// object that is not on stage is added at the back.
    pub fn bring_to_back(&mut self, ms: &[Mob]) {
        let rest = restructure(&self.mobjects, &family_ids(ms));
        let back = ms.iter().filter(|m| !m.is_camera_frame()).cloned();
        self.mobjects = back.chain(rest).collect();
        self.ids.get_mut().valid = false;
    }

    /// Runs the updaters of every object on stage (Manim `update_mobjects`), then those of the camera
    /// frame: it can follow an object that an updater moves. Then the light and the focus follow their
    /// areas.
    pub fn update(&self) {
        if crate::mobject::updaters_alive() > 0 {
            self.run_updaters();
        }
        self.follow_areas();
    }

    fn run_updaters(&self) {
        // The camera frame can also be in a group on the stage, which then updates it.
        let camera = self.camera_frame.clone().filter(|m| !self.ids().contains_key(&m.id()));
        for m in self.mobjects.iter().cloned().chain(camera).collect::<Vec<_>>() {
            m.update_of(true);
        }
    }

    /// Every object on stage and all their members.
    pub fn family(&self) -> Vec<Mob> {
        self.mobjects.iter().flat_map(|m| m.family()).collect()
    }

    /// True when `m` is on stage, alone or inside another object. Also for an object that an animation
    /// must not add: the camera frame, and a leaf or an area of the light or of the focus.
    pub fn contains(&self, m: &Mob) -> bool {
        m.is_camera_frame() || m.camera_effect().is_some() || self.shows(m) || self.is_area(m)
    }

    /// True when `m` is on stage, alone or inside another object.
    pub(crate) fn shows(&self, m: &Mob) -> bool {
        self.ids().contains_key(&m.id())
    }
}

/// One animation. See the module documentation.
pub trait Animation {
    /// Prepares the start and target states; adds introduced objects to the stage.
    fn begin(&mut self, stage: &mut Stage);
    /// Sets the state at linear progress `alpha` (the rate function is applied inside).
    /// Only a succession changes the stage here: each of its animations begins and
    /// finishes at its turn.
    fn interpolate(&mut self, alpha: f64, stage: &mut Stage);
    /// Sets the final state and removes removed objects from the stage.
    fn finish(&mut self, stage: &mut Stage);
    /// The animated object, which the engine adds to the stage if it is not there.
    fn mobject(&self) -> Option<Mob>;
    /// True when `begin` adds the object to the stage (Manim `is_introducer`): a fade in,
    /// a create, a write. A succession adds such an object only at its turn.
    fn introduces(&self) -> bool {
        false
    }
    /// Sets the rate function.
    fn set_rate(&mut self, rate: Rate);
    /// Sets the stagger between family members (0: all together).
    fn set_lag_ratio(&mut self, lag_ratio: f64);
    /// The run time when none is set: [`RUN_TIME`], or the length of a group.
    fn default_run_time(&self) -> f64 {
        RUN_TIME
    }
    /// Moves the start (fade in) or end (fade out) state by `v`; others ignore it.
    fn set_shift(&mut self, _v: P) {}
    /// Scales the start (fade in) or end (fade out) state by `k`; others ignore it.
    fn set_scale(&mut self, _k: f64) {}
    /// Removes the object from the stage at the end (Manim `remover=True`); others
    /// ignore it.
    fn set_remover(&mut self) {}
    /// Moves points along an arc of `angle` radians (Manim `path_arc`); others ignore it.
    fn set_path_arc(&mut self, _angle: f64) {}
    /// Places the points with `f` (Manim `path_func`); others ignore it.
    fn set_path_func(&mut self, _f: PathFunc) {}
    /// Keeps the updaters of the object running during the animation (Manim
    /// `suspend_mobject_updating=False`); others ignore it.
    fn set_suspend_updating(&mut self, _suspend: bool) {}
    /// The levels of animations in this one: 1, or 1 more than the deepest animation that a
    /// group or a succession holds. A group keeps it from its construction, so no call
    /// recurses (`limits::ANIMATION_DEPTH`).
    fn depth(&self) -> usize {
        1
    }
    /// The objects that the animation changes or shows ([`crate::looping::Saved`]).
    fn objects(&self) -> Vec<Mob> {
        self.mobject().into_iter().collect()
    }
    /// False for an animation that a function computes on each step: a loop needs a formula
    /// ([`crate::looping`]).
    fn formula(&self) -> bool {
        true
    }
    /// After `begin`: true when the animation declared each leaf that it changes
    /// ([`crate::declare`]), so the frames between `begin` and `finish` need no `interpolate`.
    fn declared(&self) -> bool {
        false
    }
    /// After `begin`: the speed curve of all that the animation changes, when it has one: what it
    /// changes at a time depends only on the value of this curve. The keys of a shape that code
    /// draws again in the play can then be on this curve. None for an animation whose objects
    /// have more than one curve or start at other times.
    fn curve(&self) -> Option<Rate> {
        None
    }
}

/// The speed curve of `count` members that follow `rate` ([`Animation::curve`]): with a lag, two
/// members have two.
pub(crate) fn one_curve(rate: &Rate, count: usize, lag_ratio: f64) -> Option<Rate> {
    (lag_ratio == 0.0 || count < 2).then(|| rate.clone())
}

/// The speed curve that all of `anims` have ([`Animation::curve`]), if they have one. The caller
/// knows that they have the same length.
pub fn shared_curve(anims: &[Anim]) -> Option<Rate> {
    let first = anims.first()?.0.curve()?;
    let same = anims[1..].iter().all(|a| a.0.curve().is_some_and(|rate| rate.same(&first)));
    same.then_some(first)
}

/// Manim's default run time of an animation, in seconds.
pub const RUN_TIME: f64 = 1.0;

/// A boxed animation, with the run time that was set (Manim's `run_time=`).
pub struct Anim(pub Box<dyn Animation>, Option<f64>);

impl Anim {
    /// The levels of animations in this one ([`Animation::depth`]).
    pub(crate) fn depth(&self) -> usize {
        self.0.depth()
    }
    /// An animation with no run time set.
    pub(crate) fn new(a: Box<dyn Animation>) -> Anim {
        Anim(a, None)
    }
    /// The same animation with run time `seconds`.
    pub fn with_run_time(mut self, seconds: f64) -> Anim {
        self.1 = Some(seconds);
        self
    }
    /// The run time: the one that was set, or the default of the animation.
    pub fn length(&self) -> f64 {
        self.1.unwrap_or_else(|| self.0.default_run_time())
    }
    /// The same animation with rate function `rate`.
    pub fn rate(mut self, rate: impl Into<Rate>) -> Anim {
        self.0.set_rate(rate.into());
        self
    }
    /// The same animation with family members staggered by `lag_ratio`.
    pub fn lag_ratio(mut self, lag_ratio: f64) -> Anim {
        self.0.set_lag_ratio(lag_ratio);
        self
    }
    /// A fade that also moves by `v` (Manim's `shift=`).
    pub fn shift(mut self, v: P) -> Anim {
        self.0.set_shift(v);
        self
    }
    /// A fade that also scales from (in) or to (out) `k` times the size (Manim's
    /// `scale=`).
    pub fn scale(mut self, k: f64) -> Anim {
        self.0.set_scale(k);
        self
    }
    /// The same animation, removing its object from the stage at the end (Manim
    /// `remover=True`): a piece that lands somewhere and disappears.
    pub fn remover(mut self) -> Anim {
        self.0.set_remover();
        self
    }
    /// The same morph, with points travelling along an arc of `angle` radians (Manim
    /// `path_arc`; negative is clockwise).
    pub fn path_arc(mut self, angle: f64) -> Anim {
        self.0.set_path_arc(angle);
        self
    }
    /// The same morph, with points placed by `f` (Manim `path_func`).
    pub fn path_func(mut self, f: PathFunc) -> Anim {
        self.0.set_path_func(f);
        self
    }
    /// The same animation, with the updaters of its object paused or not.
    pub fn suspend_updating(mut self, suspend: bool) -> Anim {
        self.0.set_suspend_updating(suspend);
        self
    }
}

/// The clock of member `index` of `count` with `lag_ratio` ([`sub_alpha`]): its progress is
/// `rate(clamp(a × alpha − b))`; `(a, b)`.
pub(crate) fn lag(index: usize, count: usize, lag_ratio: f64) -> (f64, f64) {
    ((count.saturating_sub(1)) as f64 * lag_ratio + 1.0, index as f64 * lag_ratio)
}

/// The clock of member `index` of `count` with `lag_ratio` at linear progress `alpha`
/// (Manim's `get_sub_alpha` before the rate function), clamped to 0..1.
pub fn sub_alpha_clock(alpha: f64, index: f64, count: f64, lag_ratio: f64) -> f64 {
    let full = (count - 1.0) * lag_ratio + 1.0;
    let raw = alpha * full - index * lag_ratio;
    raw.clamp(0.0, 1.0)
}

/// Manim's `get_sub_alpha`: the progress of member `index` of `count`.
pub(crate) fn sub_alpha(
    alpha: f64,
    index: usize,
    count: usize,
    lag_ratio: f64,
    rate: &dyn Fn(f64) -> f64,
) -> f64 {
    rate(sub_alpha_clock(alpha, index as f64, count as f64, lag_ratio))
}

// --- family alignment (Manim's align_data) -------------------------------------------

fn push_self_into_children(m: &Mob) {
    let copy = m.copy();
    copy.set_children(Vec::new());
    m.node_mut().path = Path::default();
    m.add(&copy);
}

fn point_child(m: &Mob) -> Mob {
    let centre = m.get_center();
    let p = crate::shapes::path(Path::polyline(&[centre], false));
    p.node_mut().style = m.style();
    p
}

fn add_more_children(m: &Mob, n: usize) {
    if n == 0 {
        return;
    }
    let current = m.children();
    if current.is_empty() {
        let points: Vec<Mob> = (0..n).map(|_| point_child(m)).collect();
        m.set_children(points);
        return;
    }
    let target = current.len() + n;
    let mut factors = vec![0usize; current.len()];
    for i in 0..target {
        factors[crate::limits::place(i, current.len(), target)] += 1;
    }
    let mut children = Vec::with_capacity(target);
    for (child, factor) in current.iter().zip(factors) {
        children.push(child.clone());
        for _ in 1..factor {
            let copy = child.copy();
            let s = child.style();
            if s.fill_opacity < 1.0 {
                copy.set_fill_opacity(0.0);
            }
            if s.stroke_opacity < 1.0 {
                copy.set_stroke_opacity(0.0);
            }
            children.push(copy);
        }
    }
    m.set_children(children);
}

/// Gives `a` and `b` the same number of children, and no more (Manim's
/// `align_submobjects`).
pub(crate) fn align_children(a: &Mob, b: &Mob) {
    let (n1, n2) = (a.children().len(), b.children().len());
    add_more_children(a, n2.saturating_sub(n1));
    add_more_children(b, n1.saturating_sub(n2));
}

/// Gives `a` and `b` the same tree shape and point counts (Manim's `align_data`).
fn align_data(a: &Mob, b: &Mob) {
    for (m1, m2) in [(a, b), (b, a)] {
        if !m1.has_points() && m2.has_points() {
            push_self_into_children(m2);
        }
    }
    let (n1, n2) = (a.children().len(), b.children().len());
    add_more_children(a, n2.saturating_sub(n1));
    add_more_children(b, n1.saturating_sub(n2));
    let (ca, cb) = (a.get_center(), b.get_center());
    {
        let (mut na, mut nb) = (a.node_mut(), b.node_mut());
        Path::align(&mut na.path, &mut nb.path, ca, cb);
    }
    if a.has_points() && b.has_points() {
        crate::looping::takes(a, b);
    }
    for (x, y) in a.children().iter().zip(b.children()) {
        align_data(x, &y);
    }
}

// --- Morph ------------------------------------------------------------------------

pub(crate) type Build = Box<dyn FnOnce(&Mob) -> Mob>;

/// A morph of `mob` from a start state to a target state. See the module docs.
pub(crate) struct Morph {
    mob: Mob,
    make_target: Option<Build>,
    make_start: Option<Build>,
    members: Vec<Mob>,
    start: Vec<(Path, Style)>,
    target: Vec<(Path, Style)>,
    rate: Rate,
    lag_ratio: f64,
    pub(crate) introducer: bool,
    pub(crate) remover: bool,
    pub(crate) restore_after_remove: bool,
    pub(crate) replace_with: Option<Mob>,
    shift: P,
    shift_start: bool,
    scale: f64,
    path_arc: f64,
    path_func: Option<PathFunc>,
    suspend: bool,
    /// The members with points at the start or at the target, by their place in `members`.
    moving: Vec<usize>,
    /// The token of each member of `moving` that the morph declared, or 0.
    tokens: Vec<u32>,
    /// It declared each member of `moving`.
    declared: bool,
}

impl Morph {
    pub(crate) fn new(mob: &Mob, make_start: Build, make_target: Build) -> Morph {
        Morph {
            mob: mob.clone(),
            make_target: Some(make_target),
            make_start: Some(make_start),
            members: vec![],
            start: vec![],
            target: vec![],
            rate: Rate::Named(Named::Smooth),
            lag_ratio: 0.0,
            introducer: false,
            remover: false,
            restore_after_remove: false,
            replace_with: None,
            shift: [0.0, 0.0],
            shift_start: false,
            scale: 1.0,
            path_arc: 0.0,
            path_func: None,
            suspend: true,
            moving: vec![],
            tokens: vec![],
            declared: false,
        }
    }

    /// Declares each member of `moving` that has the same form at the start and at the target
    /// on the clock that it begins on, if any. A leaf that is more than one time in the family
    /// (a child of two groups of it) shows its last place: each frame writes it last. That
    /// place declares it, and the others mark it with the same token.
    fn declare(&mut self, stage: &mut Stage) {
        self.tokens = vec![0; self.moving.len()];
        let Some(clock) = stage.outbox.clock else { return };
        self.declared = true;
        let count = self.moving.len();
        let last: HashMap<usize, usize> =
            self.moving.iter().enumerate().map(|(k, &i)| (self.members[i].id(), k)).collect();
        for (k, &i) in self.moving.iter().enumerate() {
            let ((sp, ss), (tp, ts)) = (&self.start[i], &self.target[i]);
            let m = &self.members[i];
            if last[&m.id()] != k {
                continue;
            }
            if self.path_func.is_some() || !same_form(m, sp, tp) || !same_ends(ss, ts) {
                self.declared = false;
                continue;
            }
            let (a, b) = lag(k, count, self.lag_ratio);
            let kind = DeclaredKind::Morph {
                start: sp.clone(),
                end: tp.clone(),
                from: *ss,
                to: *ts,
                arc: self.path_arc,
            };
            self.tokens[k] = stage.outbox.segment(m, (clock, a, b), &self.rate, kind);
        }
        for (k, &i) in self.moving.iter().enumerate() {
            self.tokens[k] = self.tokens[last[&self.members[i].id()]];
        }
    }

    fn states(m: &Mob) -> Vec<(Path, Style)> {
        m.family().iter().map(|f| (f.node().path.clone(), f.style())).collect()
    }
}

impl Animation for Morph {
    fn begin(&mut self, stage: &mut Stage) {
        if self.introducer {
            stage.add(&self.mob);
        }
        if self.suspend {
            self.mob.suspend_updating();
        }
        let target = (self.make_target.take().expect("begin twice"))(&self.mob);
        align_data(&self.mob, &target);
        let start = (self.make_start.take().expect("begin twice"))(&self.mob);
        if self.scale != 1.0 {
            if self.shift_start {
                start.scale(self.scale);
            } else {
                target.scale(self.scale);
            }
        }
        let v = self.shift;
        if v != [0.0, 0.0] {
            if self.shift_start {
                start.shift([-v[0], -v[1]]);
            } else {
                target.shift(v);
            }
        }
        self.members = self.mob.family();
        self.start = Morph::states(&start);
        self.target = Morph::states(&target);
        assert_eq!(self.start.len(), self.members.len(), "morph start does not match the object");
        assert_eq!(self.target.len(), self.members.len(), "morph target does not match the object");
        self.moving = (0..self.members.len())
            .filter(|&i| !self.start[i].0.is_empty() || !self.target[i].0.is_empty())
            .collect();
        self.declare(stage);
    }

    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let count = self.moving.len();
        for (k, &i) in self.moving.iter().enumerate() {
            let mut t = sub_alpha(alpha, k, count, self.lag_ratio, &|t| self.rate.at(t));
            if (t - 1.0).abs() < 1e-9 {
                t = 1.0;
            }
            let (sp, ss) = &self.start[i];
            let (tp, ts) = &self.target[i];
            let mut n = self.members[i].node_mut();
            if let Some(f) = self.path_func.as_ref().filter(|_| t < 1.0) {
                let (a, b): (Vec<P>, Vec<P>) = (sp.points().collect(), tp.points().collect());
                n.path = sp.with_points(&f(&a, &b, t));
            } else {
                let angle = self.path_arc;
                n.path.set_between(sp, tp, t, |a, b, t| along_arc(a, b, t, angle));
            }
            n.style = ss.lerp(ts, t);
            drop(n);
            if self.tokens[k] != 0 {
                self.members[i].own(self.tokens[k]);
            }
        }
        // Members without points (text, groups) still take the style: a text faded with
        // `animate(.., set_opacity(0))` ends invisible.
        let t = self.rate.at(alpha.clamp(0.0, 1.0));
        for i in 0..self.members.len() {
            if self.start[i].0.is_empty() && self.target[i].0.is_empty() {
                let (_, ss) = &self.start[i];
                let (_, ts) = &self.target[i];
                self.members[i].node_mut().style = ss.lerp(ts, if alpha >= 1.0 { 1.0 } else { t });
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
            if self.restore_after_remove {
                self.interpolate(0.0, stage);
            }
        }
        if let Some(replacement) = &self.replace_with {
            stage.remove(&self.mob);
            stage.add(replacement);
        }
    }

    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn objects(&self) -> Vec<Mob> {
        std::iter::once(&self.mob).chain(&self.replace_with).cloned().collect()
    }
    fn introduces(&self) -> bool {
        self.introducer
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
    fn set_shift(&mut self, v: P) {
        self.shift = v;
    }
    fn set_scale(&mut self, k: f64) {
        self.scale = k;
    }
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn set_path_arc(&mut self, angle: f64) {
        self.path_arc = angle;
    }
    fn set_path_func(&mut self, f: PathFunc) {
        self.path_func = Some(f);
    }
    fn set_suspend_updating(&mut self, suspend: bool) {
        self.suspend = suspend;
    }
    fn curve(&self) -> Option<Rate> {
        one_curve(&self.rate, self.moving.len(), self.lag_ratio)
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// The arc below which a point goes straight (Manim `STRAIGHT_PATH_THRESHOLD`), in radians.
const STRAIGHT_PATH_THRESHOLD: f64 = 0.01;

/// Manim's `path_along_arc`: the point from `a` to `b` at `t` on an arc of `angle`
/// (counter-clockwise for a positive angle; a straight line below [`STRAIGHT_PATH_THRESHOLD`]).
pub fn along_arc(a: P, b: P, t: f64, angle: f64) -> P {
    if angle.abs() < STRAIGHT_PATH_THRESHOLD {
        return a.lerp(b, t);
    }
    let v = b.sub(a);
    let half = v.mul(0.5);
    let centre = a.add(half).add([-half[1], half[0]].mul(1.0 / (angle / 2.0).tan()));
    let r = a.sub(centre);
    let (sin, cos) = (angle * t).sin_cos();
    centre.add([r[0] * cos - r[1] * sin, r[0] * sin + r[1] * cos])
}

/// Manim `Transform(mob, target)`: `mob` takes the points and style of `target` (which
/// is not added). `mob` keeps its identity, kinds and text attributes.
pub fn transform(mob: &Mob, target: &Mob) -> Anim {
    let target = target.clone();
    Anim::new(Box::new(Morph::new(mob, Box::new(Mob::copy), Box::new(move |_| target.copy()))))
}

/// Manim `ReplacementTransform(mob, target)`: morphs, then `target` takes `mob`'s place.
pub fn replacement_transform(mob: &Mob, target: &Mob) -> Anim {
    let t = target.clone();
    let mut m = Morph::new(mob, Box::new(Mob::copy), Box::new(move |_| t.copy()));
    m.replace_with = Some(target.clone());
    Anim::new(Box::new(m))
}

/// Manim `TransformFromCopy(source, target)`: a copy of `source` morphs into `target`,
/// which is added; `source` stays.
pub fn transform_from_copy(source: &Mob, target: &Mob) -> Anim {
    let source = source.clone();
    let start = Rc::new(std::cell::RefCell::new(None::<Mob>));
    let keep = start.clone();
    let mut m = Morph::new(
        target,
        Box::new(move |_| keep.borrow_mut().take().expect("the start of TransformFromCopy")),
        Box::new(move |m| {
            let s = source.copy();
            align_data(m, &s);
            *start.borrow_mut() = Some(s);
            m.copy()
        }),
    );
    m.introducer = true;
    Anim::new(Box::new(m))
}

/// Manim `MoveToTarget(mob)`: morphs `mob` into its target ([`Mob::generate_target`]);
/// None when it has no target.
pub fn move_to_target(mob: &Mob) -> Option<Anim> {
    mob.target().map(|t| transform(mob, &t))
}

/// Manim `Restore(mob)`: morphs `mob` back into its saved state ([`Mob::save_state`]);
/// None when it has none.
pub fn restore(mob: &Mob) -> Option<Anim> {
    mob.saved_state().map(|s| transform(mob, &s))
}

/// Manim `m.animate....`: morphs to a copy of `mob` changed by `change`, applied now.
pub fn animate(mob: &Mob, change: impl FnOnce(&Mob)) -> Anim {
    let target = mob.copy();
    change(&target);
    animate_to(mob, target)
}

/// Morphs `mob` to `target`, a changed copy of it that the animation takes (Manim's
/// `.animate` builder: the copy is made first, the builder's methods change it).
pub fn animate_to(mob: &Mob, target: Mob) -> Anim {
    Anim::new(Box::new(Morph::new(mob, Box::new(Mob::copy), Box::new(move |_| target))))
}

/// The target of `fade_in`: a copy of `m`. If `m` itself was built hidden (every member at
/// opacity 0, both opacities 0, as `set_opacity(0)` leaves it), the copy is revealed to
/// opacity 1 on every both-zero member. A `m` with any member above opacity 0 ends exactly
/// as built, as in Manim: a hollow shape (fill 0 and stroke 1) stays hollow, a shape at
/// opacity 0.5 ends at 0.5, and a member hidden *inside* a visible composite — a label
/// hidden in place, an outline counterpart drawn at opacity 0, a subgroup not drawn —
/// stays hidden. Only the fully hidden target deviates from Manim, whose fade to a target
/// at 0 stays invisible all the way.
fn fade_in_target(m: &Mob) -> Mob {
    let target = m.copy();
    let family = target.family();
    let hidden = family.iter().all(|member| {
        let style = member.style();
        style.fill_opacity == 0.0 && style.stroke_opacity == 0.0
    });
    if hidden {
        for member in &family {
            let style = member.style();
            if style.fill_opacity == 0.0 && style.stroke_opacity == 0.0 {
                member.restyle(false, |s| {
                    s.fill_opacity = 1.0;
                    s.stroke_opacity = 1.0;
                });
            }
        }
    }
    target
}

/// Manim `FadeIn(m)`: adds `mob` and raises it from transparent. Add a motion with
/// `.shift(v)`: the object arrives moving by `v`. A mobject built hidden as a whole
/// (`set_opacity(0)`) is revealed and ends at full opacity; a visible composite keeps
/// its hidden members hidden; see `fade_in_target`.
pub fn fade_in(mob: &Mob) -> Anim {
    let mut m = Morph::new(mob, Box::new(|m| m.copy().fade(1.0)), Box::new(fade_in_target));
    m.introducer = true;
    m.shift_start = true;
    Anim::new(Box::new(m))
}

/// Manim `FadeOut(m)`: fades `mob` to transparent, then removes it from the stage and
/// restores its state (so it can be added again).
pub fn fade_out(mob: &Mob) -> Anim {
    let mut m = Morph::new(mob, Box::new(Mob::copy), Box::new(|m| m.copy().fade(1.0)));
    m.remover = true;
    m.restore_after_remove = true;
    Anim::new(Box::new(m))
}

/// Manim `GrowFromPoint(m, point)`: adds `mob`, grown from nothing at `point`.
pub fn grow_from_point(mob: &Mob, point: P, point_color: Option<Color>) -> Anim {
    let start = move |m: &Mob| {
        let s = m.copy().scale(0.0).move_to(point);
        match point_color {
            Some(c) => s.set_color(c),
            None => s,
        }
    };
    let mut m = Morph::new(mob, Box::new(start), Box::new(Mob::copy));
    m.introducer = true;
    Anim::new(Box::new(m))
}

/// Manim `GrowFromEdge(m, edge)`: grows from the critical point in direction `edge`.
pub fn grow_from_edge(mob: &Mob, edge: P, point_color: Option<Color>) -> Anim {
    grow_from_point(mob, mob.critical(edge), point_color)
}

/// Manim `GrowFromCenter(m)`.
pub fn grow_from_center(mob: &Mob, point_color: Option<Color>) -> Anim {
    grow_from_point(mob, mob.get_center(), point_color)
}

/// Manim `GrowArrow(arrow, point_color)`: grows from the arrow's tail. As in Manim
/// (`Arrow.scale(0, scale_tips=True)`), the tip and the shaft's stroke width start at 0
/// and grow with the arrow, so a short arrow is not a wide dot. With `point_color`, the arrow
/// starts in that colour.
pub fn grow_arrow(arrow: &Mob, point_color: Option<Color>) -> Anim {
    let point = arrow.start();
    let start = move |m: &Mob| {
        let start = m.copy().scale_about(0.0, point);
        start.node_mut().style.stroke_width = 0.0;
        if let Some(c) = point_color {
            start.set_color(c);
        }
        start
    };
    let mut m = Morph::new(arrow, Box::new(start), Box::new(Mob::copy));
    m.introducer = true;
    Anim::new(Box::new(m))
}

/// Manim `Indicate(m, scale_factor, color)`: scales by `scale_factor` and takes `color`,
/// then goes back (rate `there_and_back`). Manim's defaults are 1.2 and `PURE_YELLOW`.
pub fn indicate(mob: &Mob, scale_factor: f64, color: Color) -> Anim {
    let mut m = Morph::new(
        mob,
        Box::new(Mob::copy),
        Box::new(move |m| m.copy().scale(scale_factor).set_color(color)),
    );
    m.rate = Rate::Named(Named::ThereAndBack);
    Anim::new(Box::new(m))
}

// --- Create ----------------------------------------------------------------------

/// Manim `Create` / `Uncreate`: draws (or undraws) each member's path from its start,
/// members one after another (`lag_ratio` 1).
pub(crate) struct Partial {
    mob: Mob,
    /// Each member, its whole path, and its token when the animation declared it (or 0).
    members: Vec<(Mob, Path, u32)>,
    rate: Rate,
    lag_ratio: f64,
    reverse: bool,
    remover: bool,
    declared: bool,
}

impl Animation for Partial {
    fn begin(&mut self, stage: &mut Stage) {
        crate::looping::reshapes(&self.mob);
        if !self.reverse {
            stage.add(&self.mob);
        }
        let members = self.mob.family_with_points();
        let count = members.len();
        let window = if self.reverse { Window::Uncreate } else { Window::Create };
        let clock = stage.outbox.clock;
        self.declared = clock.is_some();
        self.members = members
            .into_iter()
            .enumerate()
            .map(|(i, m)| {
                let path = m.node().path.clone();
                let token = match clock {
                    Some(clock) if drawable(&m, &path) => {
                        let kind =
                            DeclaredKind::Partial { path: path.clone(), style: m.style(), window };
                        let (a, b) = lag(i, count, self.lag_ratio);
                        stage.outbox.segment(&m, (clock, a, b), &self.rate, kind)
                    }
                    _ => {
                        self.declared = false;
                        0
                    }
                };
                (m, path, token)
            })
            .collect();
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let count = self.members.len();
        for (i, (m, full, token)) in self.members.iter().enumerate() {
            let mut t = sub_alpha(alpha, i, count, self.lag_ratio, &|t| self.rate.at(t));
            if self.reverse {
                t = 1.0 - t;
            }
            m.node_mut().path = full.partial(0.0, t);
            if *token != 0 {
                m.own(*token);
            }
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.interpolate(1.0, stage);
        if self.reverse || self.remover {
            stage.remove(&self.mob);
            for (m, full, _) in &self.members {
                m.node_mut().path = full.clone();
            }
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn introduces(&self) -> bool {
        !self.reverse
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn curve(&self) -> Option<Rate> {
        one_curve(&self.rate, self.members.len(), self.lag_ratio)
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// Manim `Create(m)`: adds `mob` and draws its strokes from the start.
pub fn create(mob: &Mob) -> Anim {
    Anim::new(Box::new(Partial {
        mob: mob.clone(),
        members: vec![],
        rate: Rate::Named(Named::Smooth),
        lag_ratio: 1.0,
        reverse: false,
        remover: false,
        declared: false,
    }))
}

/// Manim `Uncreate(m)`: undraws `mob`, then removes it.
pub fn uncreate(mob: &Mob) -> Anim {
    Anim::new(Box::new(Partial {
        mob: mob.clone(),
        members: vec![],
        rate: Rate::Named(Named::Smooth),
        lag_ratio: 1.0,
        reverse: true,
        remover: true,
        declared: false,
    }))
}

// --- groups ----------------------------------------------------------------------

/// Manim's `AnimationGroup` timings: the start and the run time of each animation. Each
/// starts `lag_ratio` of the run time of the one before it after that one's start.
fn timings(anims: &[Anim], lag_ratio: f64) -> Vec<(f64, f64)> {
    let mut start = 0.0;
    anims
        .iter()
        .map(|a| {
            let run_time = a.length();
            let at = start;
            start += run_time * lag_ratio;
            (at, run_time)
        })
        .collect()
}

/// The time where the last of `timings` ends: the length of the group.
fn group_end(timings: &[(f64, f64)]) -> f64 {
    timings.iter().map(|(start, run_time)| start + run_time).fold(0.0, f64::max)
}

/// The progress of an animation of `timing` at group time `time`.
fn progress(time: f64, (start, run_time): (f64, f64)) -> f64 {
    if run_time > 0.0 {
        ((time - start) / run_time).clamp(0.0, 1.0)
    } else if time >= start {
        1.0
    } else {
        0.0
    }
}

/// Manim `AnimationGroup` / `LaggedStart`: each animation for its own run time, each
/// starting `lag_ratio` of the run time of the previous one after it; the group's rate is
/// linear. A run time set on the group stretches the whole group to it.
pub(crate) struct Group {
    anims: Vec<Anim>,
    lag_ratio: f64,
    rate: Rate,
    depth: usize,
    /// Each animation began on a clock and declared each of its leaves.
    declared: bool,
}

/// The clock of an animation of `timing` in a group of length `end` whose own clock is `group`
/// (its rate applied): [`progress`] of the time `group × end`. None when the animation has no
/// length: it jumps.
fn member_clock(
    stage: &mut Stage,
    group: Option<u32>,
    (start, run): (f64, f64),
    end: f64,
) -> Option<u32> {
    let group = group.filter(|_| run > 0.0 && end > 0.0)?;
    Some(stage.outbox.clock(group, end / run, start / run, crate::rate::Named::Linear.into()))
}

impl Animation for Group {
    fn begin(&mut self, stage: &mut Stage) {
        let parent = stage.outbox.clock;
        let timings = timings(&self.anims, self.lag_ratio);
        let end = group_end(&timings);
        let group = parent.map(|p| stage.outbox.clock(p, 1.0, 0.0, self.rate.clone()));
        self.declared = parent.is_some();
        for (a, timing) in self.anims.iter_mut().zip(timings) {
            if let Some(m) = a.0.mobject()
                && !stage.contains(&m)
            {
                stage.add(&m);
            }
            let clock = member_clock(stage, group, timing, end);
            stage.outbox.clock = clock;
            a.0.begin(stage);
            self.declared &= clock.is_some() && a.0.declared();
        }
        stage.outbox.clock = parent;
    }
    fn interpolate(&mut self, alpha: f64, stage: &mut Stage) {
        let timings = timings(&self.anims, self.lag_ratio);
        let time = self.rate.at(alpha) * group_end(&timings);
        for (a, timing) in self.anims.iter_mut().zip(timings) {
            a.0.interpolate(progress(time, timing), stage);
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        for a in &mut self.anims {
            a.0.finish(stage);
        }
    }
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn objects(&self) -> Vec<Mob> {
        self.anims.iter().flat_map(|a| a.0.objects()).collect()
    }
    fn formula(&self) -> bool {
        self.anims.iter().all(|a| a.0.formula())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
    fn default_run_time(&self) -> f64 {
        group_end(&timings(&self.anims, self.lag_ratio))
    }
    fn depth(&self) -> usize {
        self.depth
    }
    fn curve(&self) -> Option<Rate> {
        let timings = timings(&self.anims, self.lag_ratio);
        let together = timings.iter().all(|timing| *timing == timings[0]);
        let linear = matches!(self.rate, Rate::Named(Named::Linear));
        if together && linear { shared_curve(&self.anims) } else { None }
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// The levels of an animation that holds `anims`.
fn depth_of(anims: &[Anim]) -> usize {
    1 + anims.iter().map(Anim::depth).max().unwrap_or(0)
}

/// Manim `LaggedStart(*anims, lag_ratio=lag_ratio)` (Manim's default lag is 0.05).
pub fn lagged_start(anims: Vec<Anim>, lag_ratio: f64) -> Anim {
    let depth = depth_of(&anims);
    Anim::new(Box::new(Group {
        anims,
        lag_ratio,
        rate: Rate::Named(Named::Linear),
        depth,
        declared: false,
    }))
}

/// Manim `AnimationGroup(*anims)`: all together, as one animation.
pub fn group(anims: Vec<Anim>) -> Anim {
    lagged_start(anims, 0.0)
}

// --- succession, waits and alpha updates ---------------------------------------------

/// Manim `Succession`: animations one after another, each for its own run time. Each
/// begins only when its turn comes, so it starts from the state the previous ones left,
/// and finishes at the end of its turn. An animation that introduces its object (a fade in,
/// a create) adds it at its turn, as in Manim. A run time set on the succession stretches
/// it to that time.
pub(crate) struct Succession {
    anims: Vec<Anim>,
    /// The part of an animation after which the time of the next one starts. The next one begins
    /// only when the one before it ends, as in Manim: with less than 1, it starts at its progress
    /// at that time.
    lag_ratio: f64,
    rate: Rate,
    /// Index of the next animation to begin.
    begun: usize,
    /// Index of the next animation to finish.
    done: usize,
    depth: usize,
    /// Its own clock (its rate applied), when it declares.
    clock: Option<u32>,
}

impl Succession {
    /// Begins the next animation, on its clock.
    fn begin_next(&mut self, stage: &mut Stage) {
        let parent = stage.outbox.clock;
        let timings = timings(&self.anims, self.lag_ratio);
        let i = self.begun;
        stage.outbox.clock = member_clock(stage, self.clock, timings[i], group_end(&timings));
        self.anims[i].0.begin(stage);
        stage.outbox.clock = parent;
        self.begun += 1;
    }

    fn advance_to(&mut self, index: usize, stage: &mut Stage) {
        while self.done < index.min(self.anims.len()) {
            if self.begun == self.done {
                self.begin_next(stage);
            }
            self.anims[self.done].0.finish(stage);
            self.done += 1;
        }
        if index < self.anims.len() && self.begun == index {
            self.begin_next(stage);
        }
    }
}

impl Animation for Succession {
    fn begin(&mut self, stage: &mut Stage) {
        // Manim's group holds the objects of the animations that do not introduce theirs.
        for a in &self.anims {
            if let Some(m) = a.0.mobject()
                && !a.0.introduces()
                && !stage.contains(&m)
            {
                stage.add(&m);
            }
        }
        let rate = self.rate.clone();
        self.clock = stage.outbox.clock.map(|p| stage.outbox.clock(p, 1.0, 0.0, rate));
        self.advance_to(0, stage);
    }
    fn interpolate(&mut self, alpha: f64, stage: &mut Stage) {
        let n = self.anims.len();
        if n == 0 {
            return;
        }
        let timings = timings(&self.anims, self.lag_ratio);
        let time = self.rate.at(alpha) * group_end(&timings);
        // The animation that runs at `time`: the first that has not ended, or the last.
        let index =
            timings.iter().position(|(start, run_time)| time < start + run_time).unwrap_or(n - 1);
        self.advance_to(index, stage);
        self.anims[index].0.interpolate(progress(time, timings[index]), stage);
    }
    fn finish(&mut self, stage: &mut Stage) {
        let n = self.anims.len();
        if n > 0 {
            self.advance_to(n - 1, stage);
            self.anims[n - 1].0.interpolate(1.0, stage);
        }
        self.advance_to(n, stage);
    }
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn objects(&self) -> Vec<Mob> {
        self.anims.iter().flat_map(|a| a.0.objects()).collect()
    }
    fn formula(&self) -> bool {
        self.anims.iter().all(|a| a.0.formula())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
    fn default_run_time(&self) -> f64 {
        group_end(&timings(&self.anims, self.lag_ratio))
    }
    fn depth(&self) -> usize {
        self.depth
    }
}

/// Manim `Succession(*anims)`.
pub fn succession(anims: Vec<Anim>) -> Anim {
    let depth = depth_of(&anims);
    Anim::new(Box::new(Succession {
        anims,
        lag_ratio: 1.0,
        rate: Rate::Named(Named::Linear),
        begun: 0,
        done: 0,
        depth,
        clock: None,
    }))
}

/// Manim `Wait`: an animation that changes nothing, for its run time.
pub(crate) struct Pause;

impl Animation for Pause {
    fn begin(&mut self, _stage: &mut Stage) {}
    fn interpolate(&mut self, _alpha: f64, _stage: &mut Stage) {}
    fn finish(&mut self, _stage: &mut Stage) {}
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn set_rate(&mut self, _rate: Rate) {}
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn declared(&self) -> bool {
        true
    }
}

/// Manim `Wait()`: holds the picture for its run time ([`RUN_TIME`] when none is set).
pub fn wait() -> Anim {
    Anim::new(Box::new(Pause))
}

/// An animation that the host drives (Manim's `Animation` with its own `begin`,
/// `interpolate` and `finish`). The engine adds the object to the stage at the start and
/// gives `step` the linear progress; the host applies the rate function.
pub(crate) struct Driven {
    mob: Option<Mob>,
    begin: Box<dyn FnMut()>,
    step: Box<dyn FnMut(f64)>,
    finish: Box<dyn FnMut()>,
    remover: bool,
    run_time: f64,
}

impl Animation for Driven {
    fn begin(&mut self, _stage: &mut Stage) {
        (self.begin)();
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        (self.step)(alpha);
    }
    fn finish(&mut self, stage: &mut Stage) {
        (self.finish)();
        if let (true, Some(m)) = (self.remover, &self.mob) {
            stage.remove(m);
        }
    }
    fn mobject(&self) -> Option<Mob> {
        self.mob.clone()
    }
    fn formula(&self) -> bool {
        false
    }
    fn set_rate(&mut self, _rate: Rate) {}
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn default_run_time(&self) -> f64 {
        self.run_time
    }
}

/// An animation that the host drives: `begin`, then `step(alpha)` with the linear progress on
/// every frame, then `finish`. Its run time is `run_time` when none is set.
pub fn driven(
    mob: Option<&Mob>,
    begin: impl FnMut() + 'static,
    step: impl FnMut(f64) + 'static,
    finish: impl FnMut() + 'static,
    run_time: f64,
) -> Anim {
    Anim::new(Box::new(Driven {
        mob: mob.cloned(),
        begin: Box::new(begin),
        step: Box::new(step),
        finish: Box::new(finish),
        remover: false,
        run_time,
    }))
}

// --- matching parts ------------------------------------------------------------------

/// Manim `TransformMatchingTex` (and the base of `TransformMatchingShapes`): the parts
/// (children) of `source` and `target` carry keys. All the parts with one key make one
/// group, and the source group morphs into the target group with the same key; the groups
/// that the key map pairs `FadeTransformPieces`; the other source parts fade out toward the
/// other target parts, which fade in. At the end the source parts are as they were and
/// `target` takes the place of `source` (Manim's `clean_up_from_scene`).
pub(crate) struct TransformMatching {
    source: Mob,
    target: Mob,
    incoming: Mob,
    morphs: Vec<Morph>,
    /// The groups that the animation made (Manim's `transform_source` and its key groups).
    groups: HashSet<usize>,
    /// The members that the morphs added to the groups to align them (Manim's
    /// `add_n_more_submobjects`): Manim's scene draws them, so they are on the stage.
    extras: Mob,
}

impl Animation for TransformMatching {
    fn begin(&mut self, stage: &mut Stage) {
        crate::looping::reshapes(&self.source);
        crate::looping::reshapes(&self.target);
        stage.add(&self.incoming);
        for m in &mut self.morphs {
            m.begin(stage);
        }
        let mut extras = Vec::new();
        {
            let ids = stage.ids();
            let mut todo: Vec<Mob> = self.morphs.iter().map(|m| m.mob.clone()).collect();
            while let Some(m) = todo.pop() {
                for c in m.children() {
                    if ids.contains_key(&c.id()) {
                        continue;
                    }
                    if self.groups.contains(&c.id()) {
                        todo.push(c);
                    } else {
                        extras.push(c);
                    }
                }
            }
        }
        self.extras = Mob::group(extras);
        stage.add(&self.extras);
    }
    fn interpolate(&mut self, alpha: f64, stage: &mut Stage) {
        for m in &mut self.morphs {
            m.interpolate(alpha, stage);
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        for m in &mut self.morphs {
            m.finish(stage);
        }
        // Manim's `clean_up_from_scene`: every animation back to 0, so that the source parts
        // are as they were.
        for m in &mut self.morphs {
            m.interpolate(0.0, stage);
        }
        stage.remove(&self.source);
        stage.remove(&self.incoming);
        stage.remove(&self.extras);
        stage.add(&self.target);
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.source.clone())
    }
    fn objects(&self) -> Vec<Mob> {
        vec![self.source.clone(), self.target.clone()]
    }
    fn set_rate(&mut self, rate: Rate) {
        for m in &mut self.morphs {
            m.rate = rate.clone();
        }
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        for m in &mut self.morphs {
            m.lag_ratio = lag_ratio;
        }
    }
    fn set_path_func(&mut self, f: PathFunc) {
        for m in &mut self.morphs {
            m.path_func = Some(f.clone());
        }
    }
    fn set_path_arc(&mut self, angle: f64) {
        for m in &mut self.morphs {
            m.path_arc = angle;
        }
    }
    fn declared(&self) -> bool {
        self.morphs.iter().all(|m| m.declared)
    }
}

/// Manim `TransformMatchingTex(source, target, key_map=key_map)` with the keys of the parts
/// of each (`source_keys[i]` is the key of child `i` of `source`). The keys must be as many
/// as the children.
pub fn transform_matching(
    source: &Mob,
    target: &Mob,
    source_keys: &[String],
    target_keys: &[String],
    key_map: &[(String, String)],
    mismatches: Mismatches,
) -> Result<Anim, String> {
    let children = (source.children(), target.children());
    matching(
        source,
        target,
        &children.0,
        &children.1,
        source_keys,
        target_keys,
        key_map,
        mismatches,
    )
}

/// What [`transform_matching`] does with the parts that have no match (Manim's
/// `transform_mismatches` and `fade_transform_mismatches`).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Mismatches {
    /// The source parts move to the centre of the target parts while they fade out; the
    /// target parts fade in where they are.
    Fade,
    /// The source parts, as one group, morph into the target parts. With no parts on one side,
    /// the other parts shrink to the origin, or grow from it.
    Transform,
    /// Manim's `FadeTransformPieces`: each source part stretches onto the target part at its
    /// place while it fades out, and the target part fades in from its box. Parts on one side
    /// only are an error, as in Manim.
    FadeTransform,
}

/// Manim `TransformMatchingShapes(source, target)`: the members with points of `source` and
/// `target` match when their points are the same after each is centred, scaled to height 1
/// and rounded to 3 decimals. The members with one shape morph, as one group, into the
/// members with that shape; the shapes that `key_map` pairs `FadeTransformPieces`; the others
/// fade.
pub fn transform_matching_shapes(
    source: &Mob,
    target: &Mob,
    key_map: &[(String, String)],
    mismatches: Mismatches,
) -> Result<Anim, String> {
    let (sources, targets) = (source.family_with_points(), target.family_with_points());
    let keys = |parts: &[Mob]| parts.iter().map(shape_key).collect::<Vec<String>>();
    let (source_keys, target_keys) = (keys(&sources), keys(&targets));
    matching(source, target, &sources, &targets, &source_keys, &target_keys, key_map, mismatches)
}

/// Manim's `get_mobject_key` of `TransformMatchingShapes`: the own points, centred, at
/// height 1, rounded to 3 decimals.
pub fn shape_key(m: &Mob) -> String {
    let points = m.points();
    let (lo, hi) =
        points.iter().fold(([f64::INFINITY; 2], [f64::NEG_INFINITY; 2]), |(lo, hi), p| {
            ([lo[0].min(p[0]), lo[1].min(p[1])], [hi[0].max(p[0]), hi[1].max(p[1])])
        });
    let centre = [(lo[0] + hi[0]) / 2.0, (lo[1] + hi[1]) / 2.0];
    let height = hi[1] - lo[1];
    let k = if height > 1e-9 { 1.0 / height } else { 1.0 };
    // `+ 0.0` turns -0 into 0, as Manim does.
    let round = |x: f64| (x * k * 1000.0).round() / 1000.0 + 0.0;
    points
        .iter()
        .map(|p| format!("{},{}", round(p[0] - centre[0]), round(p[1] - centre[1])))
        .collect::<Vec<_>>()
        .join(";")
}

/// Manim's `get_shape_map`: the parts by key, in the order of the first part of each key.
fn by_key(parts: &[Mob], keys: &[String]) -> Vec<(String, Vec<Mob>)> {
    let mut groups: Vec<(String, Vec<Mob>)> = Vec::new();
    let mut index: HashMap<&str, usize> = HashMap::new();
    for (part, key) in parts.iter().zip(keys) {
        let i = *index.entry(key).or_insert_with(|| {
            groups.push((key.clone(), Vec::new()));
            groups.len() - 1
        });
        groups[i].1.push(part.clone());
    }
    groups
}

fn matching(
    source: &Mob,
    target: &Mob,
    sources: &[Mob],
    targets: &[Mob],
    source_keys: &[String],
    target_keys: &[String],
    key_map: &[(String, String)],
    mismatches: Mismatches,
) -> Result<Anim, String> {
    let (mut source_groups, mut target_groups) =
        (by_key(sources, source_keys), by_key(targets, target_keys));
    let mut groups = HashSet::new();
    let group = |groups: &mut HashSet<usize>, parts: Vec<Mob>| {
        let g = Mob::group(parts);
        groups.insert(g.id());
        g
    };
    // Manim's `FadeTransformPieces(from, to)`.
    let pieces = |groups: &mut HashSet<usize>, from: &Mob, to: &Mob| {
        let m = crate::motion::fade_morph(from, to, true, 1, true);
        groups.insert(m.mob.id());
        m
    };
    let copies = |ts: &[Mob]| Mob::group(ts.iter().map(Mob::copy));
    let mut morphs = Vec::new();
    // Manim's `transform_source` and `transform_target`: all the keys are one morph, so a lag goes
    // over all the parts.
    let (mut matched_from, mut matched_to) = (Vec::new(), Vec::new());
    for (key, parts) in &source_groups {
        if let Some((_, ts)) = target_groups.iter().find(|(t, _)| t == key) {
            matched_from.push(group(&mut groups, parts.clone()));
            matched_to.push(copies(ts));
        }
    }
    if !matched_from.is_empty() {
        let from = group(&mut groups, matched_from);
        let to = Mob::group(matched_to);
        morphs.push(Morph::new(&from, Box::new(Mob::copy), Box::new(move |_| to.copy())));
    }
    // Manim's `key_map`: each pair leaves the key maps, and the pairs `FadeTransformPieces`.
    let (mut mapped_from, mut mapped_to) = (Vec::new(), Vec::new());
    for (from, to) in key_map {
        let i = source_groups.iter().position(|(k, _)| k == from);
        let j = target_groups.iter().position(|(k, _)| k == to);
        if let (Some(i), Some(j)) = (i, j) {
            mapped_from.push(group(&mut groups, source_groups.remove(i).1));
            mapped_to.push(copies(&target_groups.remove(j).1));
        }
    }
    if !mapped_from.is_empty() {
        let from = group(&mut groups, mapped_from);
        morphs.push(pieces(&mut groups, &from, &Mob::group(mapped_to)));
    }
    let outgoing: Vec<Mob> = source_groups
        .iter()
        .filter(|(k, _)| !target_groups.iter().any(|(t, _)| t == k))
        .map(|(_, ps)| group(&mut groups, ps.clone()))
        .collect();
    let incoming: Vec<Mob> = target_groups
        .iter()
        .filter(|(k, _)| !source_groups.iter().any(|(s, _)| s == k))
        .map(|(_, ts)| copies(ts))
        .collect();
    let one_side = match (outgoing.is_empty(), incoming.is_empty()) {
        (false, true) => Some(("first", "second")),
        (true, false) => Some(("second", "first")),
        _ => None,
    };
    let mut incoming = Mob::group(incoming);
    match mismatches {
        // Manim's `Transform(fade_source, fade_target)`: no copy of the target parts fades
        // in; they show only at the end, with the target. With no parts on one side, the morph
        // gives this side points at the centre of an empty group, which is the origin.
        Mismatches::Transform => {
            let to = incoming.copy();
            morphs.push(Morph::new(
                &group(&mut groups, outgoing),
                Box::new(Mob::copy),
                Box::new(move |_| to.copy()),
            ));
            incoming = Mob::group([]);
        }
        // Manim's `FadeTransformPieces(fade_source, fade_target)`: it draws a copy of the
        // target parts, so they are not on the stage themselves. With no parts on one side,
        // Manim's pieces do not line up and it fails.
        Mismatches::FadeTransform => {
            if let Some((with, without)) = one_side {
                return Err(format!(
                    "fadeTransformMismatches needs parts with no match in the two objects: the {with} one has some, and the {without} one has none"
                ));
            }
            let from = group(&mut groups, outgoing);
            morphs.push(pieces(&mut groups, &from, &incoming));
            incoming = Mob::group([]);
        }
        Mismatches::Fade => {
            // Manim's `FadeOut(fade_source, target_position=fade_target)`: the source parts
            // move to the centre of the target parts (the origin when there are none).
            // `FadeIn(fade_target_copy, target_position=fade_target)` starts at the centre
            // of the copy itself: the target parts fade in where they are.
            let from = group(&mut groups, outgoing);
            let (a, b) = (from.get_center(), incoming.get_center());
            let shift = [b[0] - a[0], b[1] - a[1]];
            morphs.push(Morph::new(
                &from,
                Box::new(Mob::copy),
                Box::new(move |m| m.copy().fade(1.0).shift(shift)),
            ));
            morphs.push(Morph::new(
                &incoming,
                Box::new(|m| m.copy().fade(1.0)),
                Box::new(Mob::copy),
            ));
        }
    }
    Ok(Anim::new(Box::new(TransformMatching {
        source: source.clone(),
        target: target.clone(),
        incoming,
        morphs,
        groups,
        extras: Mob::group([]),
    })))
}

/// The control points of the part of `points` from `a` to `b` (Manim's `becomePartial` of
/// `Write` and `ShowPartial`), four for each curve: the number of curves stays, with point
/// curves at the ends. None when `points` has no whole curve.
pub fn become_partial_points(points: &[P], a: f64, b: f64) -> Option<Vec<P>> {
    let n = points.len() / 4;
    if n == 0 {
        return None;
    }
    if a <= 0.0 && b >= 1.0 {
        return Some(points.to_vec());
    }
    let origin = [0.0, 0.0];
    let curve = |i: usize| -> [P; 4] {
        let at = |k: usize| points.get(4 * i + k).copied().unwrap_or(origin);
        [at(0), at(1), at(2), at(3)]
    };
    let at = |x: f64| -> (usize, f64) {
        if x >= 1.0 {
            (n - 1, 1.0)
        } else if x <= 0.0 {
            (0, 0.0)
        } else {
            let v = x * n as f64;
            let i = v.floor();
            (i as usize, v - i)
        }
    };
    let (li, lr) = at(a);
    let (ui, ur) = at(b);
    let mut curves: Vec<[P; 4]> = Vec::new();
    if li == ui {
        curves.push(crate::path::cubic_partial(&curve(li), lr, ur));
    } else {
        curves.push(crate::path::cubic_partial(&curve(li), lr, 1.0));
        for i in (li + 1)..ui {
            curves.push(curve(i));
        }
        curves.push(crate::path::cubic_partial(&curve(ui), 0.0, ur));
    }
    let first = curves.first().map(|c| c[0]).unwrap_or(origin);
    let last = curves.last().map(|c| c[3]).unwrap_or(origin);
    let after = n.saturating_sub(li + curves.len());
    let mut out = Vec::with_capacity(n * 4);
    for _ in 0..li {
        out.extend([first; 4]);
    }
    for c in curves {
        out.extend(c);
    }
    for _ in 0..after {
        out.extend([last; 4]);
    }
    Some(out)
}

/// Manim's `path_along_circles(arc, center)`: the points at progress `alpha` between `starts`
/// and `ends`, each turning by `arc` about `center` (a `path_func`).
pub fn path_along_circles(starts: &[P], ends: &[P], alpha: f64, arc: f64, center: P) -> Vec<P> {
    let turn = |p: P, angle: f64| -> P {
        let (s, c) = angle.sin_cos();
        let d = p.sub(center);
        [center[0] + d[0] * c - d[1] * s, center[1] + d[0] * s + d[1] * c]
    };
    starts
        .iter()
        .enumerate()
        .map(|(i, &p)| {
            let back = turn(ends.get(i).copied().unwrap_or(p), -arc);
            let mixed = [p[0] + (back[0] - p[0]) * alpha, p[1] + (back[1] - p[1]) * alpha];
            turn(mixed, alpha * arc)
        })
        .collect()
}

/// Manim's `spiral_path(angle)`: the points at progress `alpha` between `starts` and `ends`,
/// each turning by `(alpha - 1) * angle` about its start (a `path_func`).
pub fn spiral_path(starts: &[P], ends: &[P], alpha: f64, angle: f64) -> Vec<P> {
    starts
        .iter()
        .enumerate()
        .map(|(i, &p)| {
            let e = ends.get(i).copied().unwrap_or(p);
            let (s, c) = ((alpha - 1.0) * angle).sin_cos();
            let d = e.sub(p);
            [p[0] + alpha * (d[0] * c - d[1] * s), p[1] + alpha * (d[0] * s + d[1] * c)]
        })
        .collect()
}

/// `p` mapped by the 2x2 `matrix` `[a, b, c, d]` about `about`: `matrix · (p - about) +
/// about`.
pub fn apply_matrix_point(p: P, matrix: [f64; 4], about: P) -> P {
    let d = p.sub(about);
    [matrix[0] * d[0] + matrix[1] * d[1] + about[0], matrix[2] * d[0] + matrix[3] * d[1] + about[1]]
}

/// The scaled total time of `ChangeSpeed` with `speedinfo` (pairs of a point of the animation
/// and its speed), as Manim's `get_scaled_total_time`.
pub fn speed_total_time(speedinfo: &[P]) -> f64 {
    let mut total = 0.0;
    let mut prev = 0.0;
    let mut speed = speedinfo.first().map_or(1.0, |p| p[1]);
    for &[node, final_speed] in speedinfo.get(1..).unwrap_or(&[]) {
        total += (node - prev) * (2.0 / (speed + final_speed));
        prev = node;
        speed = final_speed;
    }
    total
}

/// The progress of `ChangeSpeed` at its eased progress `t`: Manim's `interpolate` warp on
/// `speedinfo` (pairs of a point of the animation and its speed).
pub fn speed_warp(speedinfo: &[P], t: f64) -> f64 {
    let total = speed_total_time(speedinfo);
    let mut time = 0.0;
    let mut prev = 0.0;
    let mut speed = speedinfo.first().map_or(1.0, |p| p[1]);
    for &[node, final_speed] in speedinfo.get(1..).unwrap_or(&[]) {
        let dur = node - prev;
        let span = (2.0 / (speed + final_speed)) * dur;
        if t * total <= time + span + 1e-12 {
            let x = (total * t - time) / dur;
            return (((final_speed.powi(2) - speed.powi(2)) * x.powi(2)) / 4.0) * dur
                + speed * x * dur
                + prev;
        }
        time += span;
        prev = node;
        speed = final_speed;
    }
    1.0
}

/// The mean of the points of the family of `m` (Manim `get_center_of_mass`), or its center
/// when it has no points.
fn center_of_mass(m: &Mob) -> P {
    let points: Vec<P> = m.family().iter().flat_map(Mob::points).collect();
    if points.is_empty() {
        return m.get_center();
    }
    let mut sum = [0.0, 0.0];
    for p in &points {
        sum[0] += p[0];
        sum[1] += p[1];
    }
    let n = points.len() as f64;
    [sum[0] / n, sum[1] / n]
}

/// Manim `SpiralIn`: the submobjects of `shapes` fly in along a spiral from `scale_factor`
/// times their distance to its centre, and fade in during the first `fade_in_fraction`.
struct SpiralIn {
    mob: Mob,
    originals: Vec<Mob>,
    moves: Vec<(P, P)>,
    shape_center: P,
    fade_in_fraction: f64,
    rate: Rate,
    remover: bool,
    suspend: bool,
}

impl SpiralIn {
    fn apply(&self, alpha: f64) {
        let t = self.rate.at(alpha);
        for (i, shape) in self.mob.children().iter().enumerate() {
            let (Some(original), Some(&(initial, final_))) =
                (self.originals.get(i), self.moves.get(i))
            else {
                continue;
            };
            shape.restore();
            let fill = original.fill_opacity();
            let stroke = original.stroke_opacity();
            shape.shift([(final_[0] - initial[0]) * t, (final_[1] - initial[1]) * t]);
            shape.rotate_about(TAU * t, self.shape_center);
            let center = center_of_mass(shape);
            shape.rotate_about(-TAU * t, center);
            let share = |opacity: f64| opacity.min((t * opacity) / self.fade_in_fraction);
            shape.restyle(true, |s| {
                (s.fill_opacity, s.stroke_opacity) = (share(fill), share(stroke));
            });
        }
    }
}

impl Animation for SpiralIn {
    fn begin(&mut self, _stage: &mut Stage) {
        if self.suspend {
            self.mob.suspend_updating();
        }
        self.apply(0.0);
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        self.apply(alpha);
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.apply(1.0);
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
    fn formula(&self) -> bool {
        false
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
}

/// Manim `SpiralIn(shapes)`: the submobjects of `shapes` fly in on a spiral from `scale_factor`
/// times their distance to its center, and fade in during the first `fade_in_fraction`.
pub fn spiral_in(shapes: &Mob, scale_factor: f64, fade_in_fraction: f64) -> Anim {
    let originals = shapes.copy().children();
    let center = shapes.get_center();
    let moves = shapes
        .children()
        .into_iter()
        .map(|shape| {
            let final_ = shape.get_center();
            let initial = [
                final_[0] + (final_[0] - center[0]) * scale_factor,
                final_[1] + (final_[1] - center[1]) * scale_factor,
            ];
            shape.move_to(initial);
            shape.save_state();
            (initial, final_)
        })
        .collect();
    Anim::new(Box::new(SpiralIn {
        mob: shapes.clone(),
        originals,
        moves,
        shape_center: center,
        fade_in_fraction,
        rate: Rate::Named(Named::Smooth),
        remover: false,
        suspend: true,
    }))
}

/// Manim `ApplyWave(mob)`: a wave passes along the mobject from left to right and moves its
/// points in `direction` by up to `amplitude`; `wave_func` shapes it, `time_width` is its
/// width and `ripples` its number of ripples.
pub fn apply_wave(
    mob: &Mob,
    direction: P,
    amplitude: f64,
    wave_func: Rate,
    time_width: f64,
    ripples: f64,
) -> Anim {
    let x_min = mob.get_left()[0];
    let x_max = mob.get_right()[0];
    let n = direction.norm();
    let vect = if n == 0.0 {
        [0.0, 0.0]
    } else {
        [(amplitude * direction[0]) / n, (amplitude * direction[1]) / n]
    };
    Anim::new(Box::new(ApplyWave {
        mob: mob.clone(),
        x_min,
        x_max,
        vect,
        time_width,
        ripples,
        wave_func,
        rate: Rate::Named(Named::Smooth),
        lag_ratio: 0.0,
        remover: false,
        suspend: true,
        members: vec![],
    }))
}

struct ApplyWave {
    mob: Mob,
    x_min: f64,
    x_max: f64,
    vect: P,
    time_width: f64,
    ripples: f64,
    wave_func: Rate,
    rate: Rate,
    lag_ratio: f64,
    remover: bool,
    suspend: bool,
    members: Vec<(Mob, Vec<P>)>,
}

impl ApplyWave {
    fn wave_value(&self, t: f64) -> f64 {
        match &self.wave_func {
            Rate::Named(n) => n.at(t, None).unwrap_or(t),
            Rate::Custom(f) => f(t),
        }
    }

    fn wave(&self, time: f64) -> f64 {
        let mut t = 1.0 - time;
        if t >= 1.0 || t <= 0.0 {
            return 0.0;
        }
        let phases = self.ripples * 2.0;
        let mut phase = (t * phases).trunc();
        if phase == 0.0 {
            return self.wave_value(t * phases);
        }
        if phase == phases - 1.0 {
            t -= phase / phases;
            return (1.0 - self.wave_value(t * phases)) * (2.0 * (self.ripples % 2.0) - 1.0);
        }
        phase = ((phase - 1.0) / 2.0).trunc();
        t -= (2.0 * phase + 1.0) / phases;
        (1.0 - 2.0 * self.wave_value(t * self.ripples)) * (1.0 - 2.0 * (phase % 2.0))
    }

    fn map_point(&self, p: P, t: f64) -> P {
        let upper = 0.0 + (1.0 + self.time_width - 0.0) * t;
        let lower = upper - self.time_width;
        let across = (p[0] - self.x_min) / (self.x_max - self.x_min);
        let time = (across - lower) / (upper - lower);
        let nudge = self.wave(time);
        [p[0] + nudge * self.vect[0], p[1] + nudge * self.vect[1]]
    }
}

impl Animation for ApplyWave {
    fn begin(&mut self, stage: &mut Stage) {
        if self.suspend {
            self.mob.suspend_updating();
        }
        let start = self.mob.copy();
        self.members = self
            .mob
            .family_with_points()
            .into_iter()
            .zip(start.family_with_points())
            .map(|(m, s)| (m, s.points()))
            .collect();
        self.interpolate(0.0, stage);
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let count = self.members.len();
        for (i, (m, points)) in self.members.iter().enumerate() {
            let t = sub_alpha(alpha, i, count, self.lag_ratio, &|x| self.rate.at(x));
            let moved: Vec<P> = points.iter().map(|&p| self.map_point(p, t)).collect();
            let _ = m.set_points(&moved);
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
    fn formula(&self) -> bool {
        false
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
    fn set_remover(&mut self) {
        self.remover = true;
    }
    fn set_suspend_updating(&mut self, suspend: bool) {
        self.suspend = suspend;
    }
    fn default_run_time(&self) -> f64 {
        2.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::geometry::Vec2Ext;
    use crate::rate::linear;
    use crate::shapes::rectangle;

    fn play(mut a: Anim, stage: &mut Stage, frames: usize) {
        if let Some(m) = a.0.mobject()
            && !stage.contains(&m)
        {
            stage.add(&m);
        }
        a.0.begin(stage);
        for k in 0..frames {
            a.0.interpolate((k + 1) as f64 / frames as f64, stage);
        }
        a.0.finish(stage);
    }

    // Early in the growth the shaft is short: its stroke is thinner than its length, as
    // in Manim, not a full-width dot.
    #[test]
    fn grow_arrow_grows_the_stroke_width_with_the_length() {
        let mut stage = Stage::default();
        let a = crate::shapes::arrow([-3.0, 0.0], [3.0, 0.0], crate::shapes::ArrowOpts::default());
        let mut anim = grow_arrow(&a, None).rate(linear);
        stage.add(&a);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.005, &mut stage);
        let (length, width) = (a.start().sub(a.end()).norm(), a.stroke_width() * 0.01);
        assert!(width < length, "a stroke {width} wide on a shaft {length} long");
        assert!((a.stroke_width() - 0.03).abs() < 1e-9, "{}", a.stroke_width());
        anim.0.finish(&mut stage);
        assert_eq!(a.stroke_width(), 6.0);
    }

    #[test]
    fn transform_takes_target_geometry() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        let b = rectangle(2.0, 3.0).move_to([1.0, 1.0]);
        play(transform(&a, &b), &mut stage, 5);
        assert!((a.width() - 2.0).abs() < 1e-9 && (a.height() - 3.0).abs() < 1e-9);
        assert_eq!(a.get_center(), [1.0, 1.0]);
        assert_eq!(stage.mobjects(), [a]);
    }

    #[test]
    fn fade_out_removes_and_restores() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        stage.add(&a);
        play(fade_out(&a), &mut stage, 3);
        assert!(stage.mobjects().is_empty());
        assert_eq!(a.stroke_opacity(), 1.0);
    }

    #[test]
    fn transform_between_groups_of_different_sizes() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0)]);
        let b = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0).shift([2.0, 0.0])]);
        play(transform(&a, &b), &mut stage, 4);
        assert_eq!(a.children().len(), 2);
        assert!((a.width() - 3.0).abs() < 1e-9);
    }

    #[test]
    fn indicate_returns_to_start() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        play(indicate(&a, 1.2, crate::color::PURE_YELLOW), &mut stage, 6);
        assert!((a.width() - 1.0).abs() < 1e-6);
    }

    #[test]
    fn succession_adds_a_fade_in_at_its_turn() {
        let mut stage = Stage::default();
        let (a, b) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0).shift([2.0, 0.0]));
        let mut s = succession(vec![fade_in(&a), fade_in(&b)]);
        s.0.begin(&mut stage);
        s.0.interpolate(0.1, &mut stage);
        assert_eq!(stage.mobjects(), vec![a.clone()], "the second fade in has not begun");
        s.0.interpolate(0.6, &mut stage);
        assert_eq!(stage.mobjects(), [a.clone(), b.clone()]);
        assert!(b.style().stroke_opacity < 0.5, "it fades in from transparent");
        s.0.finish(&mut stage);
        assert_eq!(stage.mobjects(), [a, b]);
    }

    #[test]
    fn succession_begins_each_in_turn() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        stage.add(&a);
        // The second move starts where the first ended (its start is taken late).
        let first = transform(&a, &rectangle(1.0, 1.0).move_to([1.0, 0.0]));
        let second = transform(&a, &rectangle(1.0, 1.0).move_to([1.0, 1.0]));
        let mut s = succession(vec![first, second]);
        s.0.begin(&mut stage);
        s.0.interpolate(0.5, &mut stage);
        assert!(
            (a.get_center()[0] - 1.0).abs() < 1e-9 && a.get_center()[1].abs() < 1e-9,
            "{:?}",
            a.get_center()
        );
        s.0.interpolate(0.75, &mut stage);
        assert!(
            (a.get_center()[0] - 1.0).abs() < 1e-9 && a.get_center()[1] > 0.1,
            "{:?}",
            a.get_center()
        );
        s.0.finish(&mut stage);
        assert_eq!(a.get_center(), [1.0, 1.0]);
        let mut stage = Stage::default();
        let b = rectangle(1.0, 1.0);
        let c = rectangle(1.0, 1.0);
        play(succession(vec![create(&b), fade_out(&c)]), &mut stage, 6);
        assert_eq!(stage.mobjects(), [b]);
    }

    #[test]
    fn remover_transform_leaves_the_stage() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        let b = rectangle(1.0, 1.0).move_to([2.0, 0.0]);
        play(transform(&a, &b).remover(), &mut stage, 3);
        assert!(stage.mobjects().is_empty());
        assert_eq!(a.get_center(), [2.0, 0.0]);
    }

    #[test]
    fn path_arc_bends_the_motion() {
        let mut stage = Stage::default();
        let a = rectangle(1.0, 1.0);
        let b = rectangle(1.0, 1.0).move_to([2.0, 0.0]);
        let mut anim = transform(&a, &b).path_arc(std::f64::consts::PI).rate(linear);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.5, &mut stage);
        // Half a turn: the midpoint of the move is one radius off the straight line.
        assert!((a.get_center()[1].abs() - 1.0).abs() < 1e-6, "y {}", a.get_center()[1]);
        anim.0.finish(&mut stage);
        assert!((a.get_center()[0] - 2.0).abs() < 1e-9 && a.get_center()[1].abs() < 1e-9);
    }

    #[test]
    fn adding_a_member_splits_its_parent() {
        let mut stage = Stage::default();
        let (x, y) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0));
        let g = Mob::group([x.clone(), y.clone()]);
        stage.add(&g);
        stage.add(&x);
        assert_eq!(stage.mobjects(), [y, x]);
    }

    fn keys(k: &[&str]) -> Vec<String> {
        k.iter().map(|s| s.to_string()).collect()
    }

    /// Begins `a` and plays it to its end, without its finish.
    fn to_end(a: &mut Anim, stage: &mut Stage) {
        stage.add(&a.0.mobject().expect("an object"));
        a.0.begin(stage);
        a.0.interpolate(1.0, stage);
    }

    fn centre_of(m: &Mob, p: P) -> bool {
        let c = m.get_center();
        (c[0] - p[0]).abs() < 1e-9 && (c[1] - p[1]).abs() < 1e-9
    }

    // Manim's `FadeOut(fade_source, target_position=fade_target)`: the part with no match moves
    // to the centre of the target parts with no match while it fades. `FadeIn(fade_target_copy,
    // target_position=fade_target)` starts at the copy's own centre: those parts fade in where
    // they are.
    #[test]
    fn mismatches_fade_out_toward_the_other_mismatches() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0).move_to([2.0, 0.0])]);
        let b = Mob::group([rectangle(1.0, 1.0), rectangle(2.0, 1.0).move_to([5.0, 3.0])]);
        let mut anim = transform_matching(
            &a,
            &b,
            &keys(&["x", "y"]),
            &keys(&["x", "z"]),
            &[],
            Mismatches::Fade,
        )
        .unwrap();
        stage.add(&a);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.0, &mut stage);
        let z: Vec<Mob> = stage
            .mobjects()
            .iter()
            .flat_map(Mob::family_with_points)
            .filter(|m| (m.width() - 2.0).abs() < 1e-9)
            .collect();
        assert_eq!(z.len(), 1);
        assert!(centre_of(&z[0], [5.0, 3.0]) && z[0].stroke_opacity() < 1e-9);
        anim.0.interpolate(1.0, &mut stage);
        assert!(centre_of(&a.child(1), [5.0, 3.0]));
        assert!(a.child(1).stroke_opacity() < 1e-9);
        assert!(centre_of(&z[0], [5.0, 3.0]) && z[0].stroke_opacity() > 1.0 - 1e-9);
    }

    // With no target part without a match, Manim's `fade_target` is empty, and its centre is
    // the origin.
    #[test]
    fn mismatches_with_nothing_to_go_to_fade_out_toward_the_origin() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0).move_to([2.0, 1.0])]);
        let b = Mob::group([rectangle(1.0, 1.0).move_to([0.0, -2.0])]);
        let mut anim =
            transform_matching(&a, &b, &keys(&["x", "y"]), &keys(&["x"]), &[], Mismatches::Fade)
                .unwrap();
        to_end(&mut anim, &mut stage);
        assert!(centre_of(&a.child(1), [0.0, 0.0]));
        assert!(centre_of(&a.child(0), [0.0, -2.0]));
    }

    // Manim's `transform_mismatches`: the groups with no match morph, as one group, into the
    // target groups with no match; the two "y" parts both become the "z" part.
    #[test]
    fn transform_mismatches_morphs_the_key_groups() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0).move_to([-2.0, 0.0]), rectangle(1.0, 1.0)]);
        let b = Mob::group([rectangle(3.0, 1.0).move_to([4.0, 4.0])]);
        let mut anim = transform_matching(
            &a,
            &b,
            &keys(&["y", "y"]),
            &keys(&["z"]),
            &[],
            Mismatches::Transform,
        )
        .unwrap();
        to_end(&mut anim, &mut stage);
        for part in a.children() {
            assert!(centre_of(&part, [4.0, 4.0]) && (part.width() - 3.0).abs() < 1e-9);
        }
    }

    // Manim gives the empty side of its `Transform` points at the centre of an empty group, the
    // origin.
    #[test]
    fn transform_mismatches_with_one_side_goes_to_the_origin_or_comes_from_it() {
        let (one, two) = (
            || Mob::group([rectangle(1.0, 1.0)]),
            || Mob::group([rectangle(1.0, 1.0), rectangle(3.0, 1.0).move_to([4.0, 2.0])]),
        );
        let (x, xy) = (keys(&["x"]), keys(&["x", "y"]));
        let matched = |a: &Mob, b: &Mob, of_a: &[String], of_b: &[String], mismatches| {
            transform_matching(a, b, of_a, of_b, &[], mismatches)
        };
        let halfway = |a: &Mob, b: &Mob, of_a: &[String], of_b: &[String]| {
            let mut stage = Stage::default();
            let mut anim = matched(a, b, of_a, of_b, Mismatches::Transform).unwrap().rate(linear);
            stage.add(a);
            anim.0.begin(&mut stage);
            anim.0.interpolate(0.5, &mut stage);
            let drawn = stage.mobjects();
            let parts = drawn.iter().flat_map(Mob::family_with_points);
            let part = parts.filter(|m| centre_of(m, [2.0, 1.0])).map(|m| m.width());
            part.collect::<Vec<f64>>()
        };
        assert_eq!(halfway(&two(), &one(), &xy, &x), [1.5]);
        assert_eq!(halfway(&one(), &two(), &x, &xy), [1.5]);
        // Manim's `FadeTransformPieces` fails there.
        let problem = |a: &Mob, b: &Mob, of_a: &[String], of_b: &[String]| {
            matched(a, b, of_a, of_b, Mismatches::FadeTransform).err()
        };
        let needs = "fadeTransformMismatches needs parts with no match in the two objects";
        let first = format!("{needs}: the first one has some, and the second one has none");
        let second = format!("{needs}: the second one has some, and the first one has none");
        assert_eq!(problem(&two(), &one(), &xy, &x), Some(first));
        assert_eq!(problem(&one(), &two(), &x, &xy), Some(second));
        assert_eq!(problem(&one(), &one(), &x, &x), None);
    }

    // Manim's `transform_mismatches` adds no fade-in copy of the target parts with no match:
    // while the source parts morph, only they are drawn there, and the target comes at the end.
    #[test]
    fn transform_mismatches_draws_no_copy_of_the_target_parts() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0)]);
        let b = Mob::group([rectangle(3.0, 1.0).move_to([4.0, 4.0])]);
        let mut anim =
            transform_matching(&a, &b, &keys(&["y"]), &keys(&["z"]), &[], Mismatches::Transform)
                .unwrap()
                .rate(linear);
        stage.add(&a);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.0, &mut stage);
        let drawn: Vec<Mob> = stage.mobjects().iter().flat_map(Mob::family).collect();
        assert!(
            drawn.iter().all(|m| !centre_of(m, [4.0, 4.0])),
            "nothing is at the target part at the start"
        );
        anim.0.finish(&mut stage);
        assert_eq!(stage.mobjects(), std::slice::from_ref(&b));
    }

    // Manim's `fade_transform_mismatches`: the source parts with no match stretch onto the
    // target parts with no match while they fade out.
    #[test]
    fn fade_transform_mismatches_stretches_onto_the_other_mismatches() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0), rectangle(1.0, 1.0).move_to([2.0, 0.0])]);
        let b = Mob::group([rectangle(1.0, 1.0), rectangle(2.0, 2.0).move_to([5.0, 3.0])]);
        let mut anim = transform_matching(
            &a,
            &b,
            &keys(&["x", "y"]),
            &keys(&["x", "z"]),
            &[],
            Mismatches::FadeTransform,
        )
        .unwrap();
        to_end(&mut anim, &mut stage);
        let y = a.child(1);
        assert!(centre_of(&y, [5.0, 3.0]) && (y.width() - 2.0).abs() < 1e-9);
        assert!(y.stroke_opacity() < 1e-9);
    }

    // Manim's `FadeTransformPieces(fade_source, fade_target)`: each group with no match takes
    // the box of the group at its place on the other side, not a part of the box of all.
    #[test]
    fn fade_transform_mismatches_go_piece_by_piece() {
        let mut stage = Stage::default();
        let a = Mob::group([rectangle(1.0, 1.0).move_to([-2.0, 0.0]), rectangle(1.0, 1.0)]);
        let b = Mob::group([
            rectangle(3.0, 1.0).move_to([4.0, 4.0]),
            rectangle(1.0, 2.0).move_to([4.0, -4.0]),
        ]);
        let mut anim = transform_matching(
            &a,
            &b,
            &keys(&["p", "q"]),
            &keys(&["r", "s"]),
            &[],
            Mismatches::FadeTransform,
        )
        .unwrap();
        to_end(&mut anim, &mut stage);
        let (p, q) = (a.child(0), a.child(1));
        assert!(centre_of(&p, [4.0, 4.0]) && (p.width() - 3.0).abs() < 1e-9);
        assert!(centre_of(&q, [4.0, -4.0]) && (q.height() - 2.0).abs() < 1e-9);
        assert!(p.stroke_opacity() < 1e-9 && q.stroke_opacity() < 1e-9);
        // The target parts fade in as one copy, which the animation draws.
        let drawn: Vec<Mob> = stage.mobjects().iter().flat_map(Mob::family_with_points).collect();
        let at =
            |c: P| drawn.iter().filter(|m| centre_of(m, c) && m.stroke_opacity() > 0.5).count();
        assert_eq!((at([4.0, 4.0]), at([4.0, -4.0])), (1, 1));
    }
}

#[cfg(test)]
mod remove_tests {
    use super::*;
    use crate::shapes::rectangle;

    #[test]
    fn removing_an_object_keeps_a_member_that_is_on_the_stage_by_itself() {
        // #329: Manim's `Scene.remove` removes only the object, so `UntypeWithCursor` leaves
        // the cursor that the text holds and that the scene also holds.
        let mut stage = Stage::default();
        let (text, cursor) = (rectangle(1.0, 1.0), rectangle(0.05, 0.4));
        stage.add(&text);
        stage.add(&cursor);
        text.add(&cursor);
        stage.remove(&text);
        assert_eq!(stage.mobjects(), [cursor]);
    }

    #[test]
    fn removing_a_group_removes_its_members() {
        let mut stage = Stage::default();
        let (a, b, c) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0), rectangle(1.0, 1.0));
        stage.add(&a);
        stage.add(&b);
        stage.add(&c);
        stage.remove(&Mob::group([a, b]));
        assert_eq!(stage.mobjects(), [c]);
    }
}
