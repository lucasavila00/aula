//! The light and the focus of the camera (`s.camera.light`, `s.camera.focus`): each changes the
//! picture outside a soft shape, its area. The light gives it the colour of the background, and the
//! focus blurs it.
//!
//! The two are the same thing for the stage. An effect has one leaf ([`Kind::CameraEffect`]) for each
//! area that is on: with a new area, the old leaf goes out while the new one comes in. A leaf draws
//! nothing itself: `aula-scene` records it as any shape, and the sampler gives it to the painters.
//! The numbers of a leaf are in its style, so the animations of a shape are those of an effect:
//!
//! | In the style | What it is |
//! | --- | --- |
//! | the opacity of the fill | how strong the effect is, 0 to 1 |
//! | the width of the stroke | the soft edge |
//!
//! The path of a leaf is that of its area, on each step ([`Stage::update`]): the author animates the
//! area, and no code animates the path of a leaf.

use crate::P;
use crate::anim::{Anim, Animation, RUN_TIME, Stage, animate, group};
use crate::mobject::{Kind, Mob, Style};
use crate::outline::chords;
use crate::outline::{following, united};
use crate::path::Path;
use crate::rate::{Named, Rate};

/// An effect of the camera.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum CameraEffect {
    /// The part outside the area goes toward the colour of the background.
    Light,
    /// The part outside the area is blurred.
    Focus,
}

impl CameraEffect {
    /// Each effect.
    const ALL: [CameraEffect; 2] = [CameraEffect::Light, CameraEffect::Focus];

    /// Its values at the start of a chapter. With this blur, the shapes of a picture can still be
    /// recognized, and small text is hard to read.
    fn start(self) -> Values {
        let strength = match self {
            CameraEffect::Light => 1.0,
            CameraEffect::Focus => 0.35,
        };
        Values { soft_edge: SOFT_EDGE, strength }
    }

    /// The curve of a change when the play has no `rateFunc`. A small blur already hides small details,
    /// so the focus has a curve that is less fast in the middle than `smooth`.
    fn default_rate(self) -> Named {
        match self {
            CameraEffect::Light => Named::Smooth,
            CameraEffect::Focus => Named::EaseInOutSine,
        }
    }
}

/// The width of the soft edge at the start of a chapter, in units.
const SOFT_EDGE: f64 = 0.17;
/// The distance from the parts to their outline in [`auto`], in units.
const BUFF: f64 = 0.1;
/// The run time of a change of the focus when none is set, in seconds: a faster blur draws the eye to
/// itself, and not to the sharp part.
const FOCUS_RUN_TIME: f64 = 1.5;
/// An effect that is weaker than this is off.
const OFF: f64 = 1e-6;

/// What a chapter changes of an effect: what it does not name stays.
#[derive(Clone, Debug, Default)]
pub struct Change {
    /// The new area.
    pub area: Option<Mob>,
    /// The width of the soft edge, in units.
    pub soft_edge: Option<f64>,
    /// How strong the effect is, 0 to 1 (`strength` of the light, `blur` of the focus).
    pub strength: Option<f64>,
}

/// The values of an effect for its next area.
#[derive(Clone, Copy, Debug)]
struct Values {
    soft_edge: f64,
    strength: f64,
}

impl Values {
    fn with(self, change: &Change) -> Values {
        Values {
            soft_edge: change.soft_edge.unwrap_or(self.soft_edge),
            strength: change.strength.unwrap_or(self.strength),
        }
    }

    /// Gives a leaf these values.
    fn give(self, leaf: &Mob) {
        let style = &mut leaf.node_mut().style;
        style.fill_opacity = self.strength;
        style.stroke_width = self.soft_edge / 0.01;
    }
}

/// An area that is on, and its leaf.
#[derive(Debug)]
struct Cast {
    leaf: Mob,
    area: Mob,
}

impl Cast {
    /// The path of the area now: that of its one shape, or all its shapes as one.
    fn follow(&self) {
        let shapes = self.area.family_with_points();
        let path = match &shapes[..] {
            [one] if one.node().path == self.leaf.node().path => return,
            [one] => one.node().path.clone(),
            _ => united(&self.area),
        };
        if self.leaf.node().path != path {
            self.leaf.node_mut().path = path;
        }
    }
}

/// One effect on the stage.
#[derive(Debug)]
struct State {
    values: Values,
    casts: Vec<Cast>,
}

impl State {
    /// True when at least half of the box from `low` to `high` is in an area of the effect, or the effect is off.
    fn has_half_of(&self, low: P, high: P) -> bool {
        let areas: Vec<Vec<P>> = self
            .casts
            .iter()
            .flat_map(|cast| cast.leaf.node().path.subpaths.iter().map(chords).collect::<Vec<_>>())
            .collect();
        let at = |k: usize, count: usize, axis: usize| {
            low[axis] + (high[axis] - low[axis]) * (k as f64 + 0.5) / count as f64
        };
        let (columns, rows) = (16, 4);
        let points =
            (0..columns * rows).map(|k| [at(k % columns, columns, 0), at(k / columns, rows, 1)]);
        let inside = points.filter(|&p| areas.iter().map(|area| turns(area, p)).sum::<i32>() != 0);
        self.casts.is_empty() || 2 * inside.count() >= columns * rows
    }
}

/// The effects of the camera on the stage ([`Stage::camera_effects`]).
#[derive(Debug)]
pub(crate) struct CameraEffects {
    light: State,
    focus: State,
    /// All the leaves, for the frame sink.
    leaves: Mob,
}

impl CameraEffects {
    fn new() -> CameraEffects {
        let state = |effect: CameraEffect| State { values: effect.start(), casts: vec![] };
        CameraEffects {
            light: state(CameraEffect::Light),
            focus: state(CameraEffect::Focus),
            leaves: Mob::group([]),
        }
    }

    fn state(&mut self, effect: CameraEffect) -> &mut State {
        match effect {
            CameraEffect::Light => &mut self.light,
            CameraEffect::Focus => &mut self.focus,
        }
    }

    fn casts(&self) -> impl Iterator<Item = &Cast> {
        self.light.casts.iter().chain(&self.focus.casts)
    }

    /// Adds the leaf of `area`, with `values` and no strength.
    fn cast(&mut self, effect: CameraEffect, area: &Mob, values: Values) -> Mob {
        let leaf = Mob::new(Kind::CameraEffect(effect), Path::default(), Style::default());
        Values { strength: 0.0, ..values }.give(&leaf);
        self.leaves.add(&leaf);
        let cast = Cast { leaf: leaf.clone(), area: area.clone() };
        cast.follow();
        self.state(effect).casts.push(cast);
        leaf
    }

    /// Removes the leaves of `effect` that are off.
    fn sweep(&mut self, effect: CameraEffect) {
        let leaves = self.leaves.clone();
        self.state(effect).casts.retain(|cast| {
            let on = cast.leaf.style().fill_opacity > OFF;
            if !on {
                leaves.remove(&cast.leaf);
            }
            on
        });
    }
}

impl Mob {
    /// The effect that the leaf is of ([`Kind::CameraEffect`]); none for a copy of it.
    pub fn camera_effect(&self) -> Option<CameraEffect> {
        match self.node().kind {
            Kind::CameraEffect(effect) => Some(effect),
            _ => None,
        }
    }
}

impl Stage {
    /// The leaves of the effects of the camera, as one group; none when the chapter has no effect. They
    /// are not in the list of the stage.
    pub fn camera_effects(&self) -> Option<&Mob> {
        self.effects.as_ref().map(|effects| &effects.leaves)
    }

    fn effects(&mut self) -> &mut CameraEffects {
        self.effects.get_or_insert_with(CameraEffects::new)
    }

    /// True while an effect has an area: also when it comes in or goes out.
    pub fn has_camera_effect(&self) -> bool {
        self.effects.iter().flat_map(CameraEffects::casts).next().is_some()
    }

    /// Changes `effect` now.
    pub fn set_camera_effect(&mut self, effect: CameraEffect, change: Change) {
        let mut change = ChangeEffect::new(effect, Goal::Values(change));
        change.begin(self);
        change.finish(self);
    }

    /// Ends the effects of the camera now: they are as at the start of the chapter.
    pub fn end_camera_effects(&mut self) {
        self.effects = None;
    }

    /// The animations that end the effects of the camera that are on.
    pub fn fade_camera_effects(&mut self) -> Vec<Anim> {
        let Some(effects) = &mut self.effects else { return vec![] };
        let mut on = CameraEffect::ALL.to_vec();
        on.retain(|effect| !effects.state(*effect).casts.is_empty());
        on.into_iter().map(restore).collect()
    }

    /// True when each effect of the camera that is on has at least half of the box from `low` to `high` in
    /// its area: the box is not dark and not blurred.
    pub fn is_lit(&self, low: P, high: P) -> bool {
        let mut effects = self.effects.iter().flat_map(|effects| [&effects.light, &effects.focus]);
        effects.all(|state| state.has_half_of(low, high))
    }

    /// True when `m` is an area of an effect that is on, or a member of one.
    pub(crate) fn is_area(&self, m: &Mob) -> bool {
        let mut casts = self.effects.iter().flat_map(CameraEffects::casts);
        casts.any(|cast| cast.area.family().contains(m))
    }

    /// True when an animation of `anims` changes an area of an effect that is on: its leaf then needs each
    /// step of the play.
    pub fn moves_an_area(&self, anims: &[Anim]) -> bool {
        let mut objects = anims.iter().flat_map(|a| a.0.objects()).flat_map(|m| m.family());
        self.effects.is_some() && objects.any(|m| self.is_area(&m))
    }

    /// The leaves whose area has one of `objects`, by their serial numbers.
    pub fn effects_of(&self, objects: &[usize]) -> Vec<usize> {
        let casts = self.effects.iter().flat_map(CameraEffects::casts);
        casts
            .filter(|cast| cast.area.family().iter().any(|m| objects.contains(&m.id())))
            .map(|cast| cast.leaf.id())
            .collect()
    }

    /// Runs the updaters of the areas that are not on the stage, and gives each leaf the path of its area.
    pub(crate) fn follow_areas(&self) {
        for cast in self.effects.iter().flat_map(CameraEffects::casts) {
            if !self.shows(&cast.area) {
                cast.area.update_of(true);
            }
            cast.follow();
        }
    }
}

/// How many times the closed line through `line` goes around `p`.
fn turns(line: &[P], p: P) -> i32 {
    let ends = line.iter().cycle().skip(1);
    line.iter()
        .zip(ends)
        .map(|(a, b)| {
            let (up, down) = (a[1] <= p[1] && b[1] > p[1], a[1] > p[1] && b[1] <= p[1]);
            let side = (b[0] - a[0]) * (p[1] - a[1]) - (p[0] - a[0]) * (b[1] - a[1]);
            i32::from(up && side > 0.0) - i32::from(down && side < 0.0)
        })
        .sum()
}

/// What an animation of an effect goes to.
enum Goal {
    Values(Change),
    /// The effect as at the start of the chapter: off.
    Start,
}

/// The animation of an effect.
struct ChangeEffect {
    effect: CameraEffect,
    goal: Goal,
    rate: Rate,
    /// The animations of the leaves, from `begin` on.
    leaves: Option<Anim>,
}

impl ChangeEffect {
    fn new(effect: CameraEffect, goal: Goal) -> ChangeEffect {
        ChangeEffect { effect, goal, rate: effect.default_rate().into(), leaves: None }
    }

    /// The values after the animation, from the values `before` it.
    fn values(&self, before: Values) -> Values {
        match &self.goal {
            Goal::Values(change) => before.with(change),
            Goal::Start => self.effect.start(),
        }
    }
}

impl Animation for ChangeEffect {
    fn begin(&mut self, stage: &mut Stage) {
        let area = match &self.goal {
            Goal::Values(change) => change.area.clone(),
            Goal::Start => None,
        };
        if let Some(area) = area.as_ref().filter(|area| !stage.shows(area)) {
            area.update_of(true);
        }
        let effects = stage.effects();
        let state = effects.state(self.effect);
        let values = self.values(state.values);
        let same = |cast: &Cast| area.as_ref().is_none_or(|area| cast.area == *area);
        let mut anims: Vec<Anim> = Vec::new();
        for cast in &state.casts {
            let goes = matches!(self.goal, Goal::Start) || !same(cast);
            anims.push(animate(&cast.leaf, |leaf| match goes {
                true => leaf.node_mut().style.fill_opacity = 0.0,
                false => values.give(leaf),
            }));
        }
        if let Some(area) = area.as_ref().filter(|_| !state.casts.iter().any(same)) {
            let leaf = effects.cast(self.effect, area, values);
            anims.push(animate(&leaf, |leaf| values.give(leaf)));
        }
        let mut leaves = group(anims.into_iter().map(|a| a.rate(self.rate.clone())).collect());
        leaves.0.begin(stage);
        self.leaves = Some(leaves);
    }

    fn interpolate(&mut self, alpha: f64, stage: &mut Stage) {
        if let Some(leaves) = &mut self.leaves {
            leaves.0.interpolate(alpha, stage);
        }
    }

    fn finish(&mut self, stage: &mut Stage) {
        if let Some(leaves) = &mut self.leaves {
            leaves.0.finish(stage);
        }
        let effects = stage.effects();
        effects.sweep(self.effect);
        // A rate that comes back (`there_and_back`) leaves the effect as it was.
        if self.rate.at(1.0) > 0.5 {
            let state = effects.state(self.effect);
            state.values = self.values(state.values);
        }
    }

    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn default_run_time(&self) -> f64 {
        match self.effect {
            CameraEffect::Light => RUN_TIME,
            CameraEffect::Focus => FOCUS_RUN_TIME,
        }
    }
    fn depth(&self) -> usize {
        // The group of the leaves, and their animations.
        3
    }
    fn formula(&self) -> bool {
        // The round of a loop has no camera.
        false
    }
    fn curve(&self) -> Option<Rate> {
        self.leaves.as_ref().and_then(|leaves| leaves.0.curve())
    }
    fn declared(&self) -> bool {
        self.leaves.as_ref().is_some_and(|leaves| leaves.0.declared())
    }
}

/// `change` of `effect`, as an animation (`s.camera.light.animate.set`).
pub fn change(effect: CameraEffect, change: Change) -> Anim {
    Anim::new(Box::new(ChangeEffect::new(effect, Goal::Values(change))))
}

/// The effect goes to the outline of `objects`, which follows them (`s.camera.autoLight`). None when
/// they have no size.
pub fn auto(effect: CameraEffect, objects: &[Mob]) -> Option<Anim> {
    let area = Some(following(objects, BUFF)?);
    Some(change(effect, Change { area, ..Change::default() }))
}

/// The effect goes off, and its values go back to those of the start of the chapter
/// (`m.Restore(s.camera.light)`).
pub fn restore(effect: CameraEffect) -> Anim {
    Anim::new(Box::new(ChangeEffect::new(effect, Goal::Start)))
}
