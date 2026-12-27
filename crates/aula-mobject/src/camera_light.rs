//! The light of the camera (`s.camera.light`): the picture outside a soft shape, its area, goes toward
//! the colour of the background.
//!
//! The light has one leaf ([`Kind::CameraLight`]) for each area that is on: with a new area, the old
//! leaf goes out while the new one comes in. A leaf draws nothing itself: `aula-scene` records it as
//! any shape, and the sampler gives it to the painters. The numbers of a leaf are in its style, so the
//! animations of a shape are those of the light:
//!
//! | In the style | What it is |
//! | --- | --- |
//! | the opacity of the fill | how strong the light is, 0 to 1 |
//! | the width of the stroke | the soft edge |
//!
//! The path of a leaf is that of its area, on each step ([`Stage::update`]): the author animates the
//! area, and no code animates the path of a leaf.

use crate::P;
use crate::anim::{Anim, Animation, Stage, animate, group};
use crate::mobject::{Kind, Mob, Style};
use crate::outline::chords;
use crate::outline::{following, united};
use crate::path::Path;
use crate::rate::{Named, Rate};

/// The width of the soft edge at the start of a chapter, in units.
const SOFT_EDGE: f64 = 0.17;
/// The distance from the parts to their outline in [`auto`], in units.
const BUFF: f64 = 0.1;
/// A light that is weaker than this is off.
const OFF: f64 = 1e-6;

/// What a chapter changes of the light: what it does not name stays.
#[derive(Clone, Debug, Default)]
pub struct Change {
    /// The new area.
    pub area: Option<Mob>,
    /// The width of the soft edge, in units.
    pub soft_edge: Option<f64>,
    /// How strong the light is, 0 to 1.
    pub strength: Option<f64>,
}

/// The values of the light for its next area.
#[derive(Clone, Copy, Debug)]
struct Values {
    soft_edge: f64,
    strength: f64,
}

/// At the start of a chapter.
const START: Values = Values { soft_edge: SOFT_EDGE, strength: 1.0 };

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

/// The light of the camera on the stage ([`Stage::camera_light`]).
#[derive(Debug)]
pub struct CameraLight {
    values: Values,
    casts: Vec<Cast>,
    /// All the leaves, for the frame sink.
    leaves: Mob,
}

impl CameraLight {
    fn new() -> CameraLight {
        CameraLight { values: START, casts: vec![], leaves: Mob::group([]) }
    }

    /// Adds the leaf of `area`, with `values` and no strength.
    fn cast(&mut self, area: &Mob, values: Values) -> Mob {
        let leaf = Mob::new(Kind::CameraLight, Path::default(), Style::default());
        Values { strength: 0.0, ..values }.give(&leaf);
        self.leaves.add(&leaf);
        let cast = Cast { leaf: leaf.clone(), area: area.clone() };
        cast.follow();
        self.casts.push(cast);
        leaf
    }

    /// Removes the leaves that are off.
    fn sweep(&mut self) {
        self.casts.retain(|cast| {
            let on = cast.leaf.style().fill_opacity > OFF;
            if !on {
                self.leaves.remove(&cast.leaf);
            }
            on
        });
    }
}

impl Mob {
    /// True for a leaf of the light of the camera; false for a copy of it.
    pub fn is_camera_light(&self) -> bool {
        matches!(self.node().kind, Kind::CameraLight)
    }
}

impl Stage {
    /// The leaves of the light of the camera, as one group; none when the chapter has no light. They are not
    /// in the list of the stage.
    pub fn camera_light(&self) -> Option<&Mob> {
        self.light.as_ref().map(|light| &light.leaves)
    }

    fn light(&mut self) -> &mut CameraLight {
        self.light.get_or_insert_with(CameraLight::new)
    }

    /// The areas that are on.
    fn casts(&self) -> impl Iterator<Item = &Cast> {
        self.light.iter().flat_map(|light| &light.casts)
    }

    /// True while the light has an area: also when it comes in or goes out.
    pub fn has_light(&self) -> bool {
        self.casts().next().is_some()
    }

    /// Changes the light now.
    pub fn set_camera_light(&mut self, change: Change) {
        let mut change = ChangeLight::new(Goal::Values(change));
        change.begin(self);
        change.finish(self);
    }

    /// Ends the light of the camera now: it is as at the start of the chapter.
    pub fn end_camera_light(&mut self) {
        self.light = None;
    }

    /// The animation that ends the light of the camera, when it is on.
    pub fn fade_camera_light(&self) -> Option<Anim> {
        self.casts().next().map(|_| restore())
    }

    /// True when at least half of the box from `low` to `high` is in an area of the light, or the light is off.
    pub fn is_lit(&self, low: P, high: P) -> bool {
        let areas: Vec<Vec<P>> = self
            .casts()
            .flat_map(|cast| cast.leaf.node().path.subpaths.iter().map(chords).collect::<Vec<_>>())
            .collect();
        let at = |k: usize, count: usize, axis: usize| {
            low[axis] + (high[axis] - low[axis]) * (k as f64 + 0.5) / count as f64
        };
        let (columns, rows) = (16, 4);
        let points =
            (0..columns * rows).map(|k| [at(k % columns, columns, 0), at(k / columns, rows, 1)]);
        let lit = points.filter(|&p| areas.iter().map(|area| turns(area, p)).sum::<i32>() != 0);
        self.casts().next().is_none() || 2 * lit.count() >= columns * rows
    }

    /// True when `m` is an area of the light that is on, or a member of one.
    pub(crate) fn is_area(&self, m: &Mob) -> bool {
        self.casts().any(|cast| cast.area.family().contains(m))
    }

    /// True when an animation of `anims` changes an area of the light that is on: its leaf then needs each
    /// step of the play.
    pub fn moves_an_area(&self, anims: &[Anim]) -> bool {
        let mut objects = anims.iter().flat_map(|a| a.0.objects()).flat_map(|m| m.family());
        self.light.is_some() && objects.any(|m| self.is_area(&m))
    }

    /// The leaves whose area has one of `objects`, by their serial numbers.
    pub fn light_of(&self, objects: &[usize]) -> Vec<usize> {
        self.casts()
            .filter(|cast| cast.area.family().iter().any(|m| objects.contains(&m.id())))
            .map(|cast| cast.leaf.id())
            .collect()
    }

    /// Runs the updaters of the areas that are not on the stage, and gives each leaf the path of its area.
    pub(crate) fn follow_areas(&self) {
        for cast in self.casts() {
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

/// What an animation of the light goes to.
enum Goal {
    Values(Change),
    /// The light as at the start of the chapter: off.
    Start,
}

/// The animation of the light.
struct ChangeLight {
    goal: Goal,
    rate: Rate,
    /// The animations of the leaves, from `begin` on.
    leaves: Option<Anim>,
}

impl ChangeLight {
    fn new(goal: Goal) -> ChangeLight {
        ChangeLight { goal, rate: Rate::Named(Named::Smooth), leaves: None }
    }

    /// The values after the animation, from the values `before` it.
    fn values(&self, before: Values) -> Values {
        match &self.goal {
            Goal::Values(change) => before.with(change),
            Goal::Start => START,
        }
    }
}

impl Animation for ChangeLight {
    fn begin(&mut self, stage: &mut Stage) {
        let area = match &self.goal {
            Goal::Values(change) => change.area.clone(),
            Goal::Start => None,
        };
        if let Some(area) = area.as_ref().filter(|area| !stage.shows(area)) {
            area.update_of(true);
        }
        let light = stage.light();
        let values = self.values(light.values);
        let same = |cast: &Cast| area.as_ref().is_none_or(|area| cast.area == *area);
        let mut anims: Vec<Anim> = Vec::new();
        for cast in &light.casts {
            let goes = matches!(self.goal, Goal::Start) || !same(cast);
            anims.push(animate(&cast.leaf, |leaf| match goes {
                true => leaf.node_mut().style.fill_opacity = 0.0,
                false => values.give(leaf),
            }));
        }
        if let Some(area) = area.as_ref().filter(|_| !light.casts.iter().any(same)) {
            let leaf = light.cast(area, values);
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
        let light = stage.light();
        light.sweep();
        // A rate that comes back (`there_and_back`) leaves the light as it was.
        if self.rate.at(1.0) > 0.5 {
            light.values = self.values(light.values);
        }
    }

    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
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

/// `change` as an animation (`s.camera.light.animate.set`).
pub fn change(change: Change) -> Anim {
    Anim::new(Box::new(ChangeLight::new(Goal::Values(change))))
}

/// The light goes to the outline of `objects`, which follows them (`s.camera.autoLight`). None when
/// they have no size.
pub fn auto(objects: &[Mob]) -> Option<Anim> {
    let area = Some(following(objects, BUFF)?);
    Some(change(Change { area, ..Change::default() }))
}

/// The light goes off, and its values go back to those of the start of the chapter
/// (`m.Restore(s.camera.light)`).
pub fn restore() -> Anim {
    Anim::new(Box::new(ChangeLight::new(Goal::Start)))
}
