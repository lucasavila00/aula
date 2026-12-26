//! The round of a loop (`m.Loop`, [`aula_mobject::looping`]).
//!
//! [`looped`] plays the animation one time on a stage of its own and records it, as a play of a
//! chapter does. The recording gives the layers of the round. In them, a time is a part of the
//! round (0 to 1) and not an output frame. The objects of the author then get their content back.
//!
//! When the loop comes onto the screen, the recording of the chapter copies the round
//! ([`Recording::start_round`]): the clocks of its animations get the clock of the loop as their
//! parent. A round has no observed looks: a segment that is not a formula is an error.

use std::collections::HashSet;

use aula_mobject::anim::{Anim, Stage};
use aula_mobject::limits::Breach;
use aula_mobject::looping::{LoopBody, Saved, loop_of, no_formula, take_breach};
use aula_mobject::{Mob, P};

use crate::record::{ClockParent, Recording, Run, SceneClock, file_of};
use crate::scene::{
    Content, Kind, Layer, Outlines, Picture, Placed, RATE_LOOP, RATE_TABLE, Segment,
};

/// The fewest steps of the recording of a round.
const STEPS: usize = 64;

/// The recorded round of a loop.
struct Round {
    /// The layers, from bottom to top. The parent of a layer in an inner loop is a place in this
    /// list.
    layers: Vec<Layer>,
    pictures: Vec<Picture>,
    outlines: Outlines,
    clocks: Vec<SceneClock>,
    rates: Vec<Vec<f32>>,
}

/// The loop that plays `anim` again and again, from the part `start_at` of its first round
/// (Manim's `cycle_animation`). The objects of `anim` stay as they are.
pub fn looped(mut anim: Anim, start_at: f64) -> Result<Mob, Breach> {
    if !anim.0.formula() {
        return Err(no_formula());
    }
    let run_time = anim.length();
    let steps = ((run_time * aula_stage::chapter::FPS).ceil() as usize).max(STEPS);
    let saved = Saved::of(&anim.0.objects());
    let (mut recording, objects, bounds) = play(&mut anim, steps);
    saved.put_back();
    take_breach()?;
    if let Some(breach) = recording.breach.take() {
        return Err(breach);
    }
    let round = round(recording, steps)?;
    Ok(loop_of(LoopBody { bounds, objects, run_time, start_at, round: Box::new(round) }))
}

/// Plays `anim` in `steps` steps: its recording, copies of its objects at the start, and the box
/// around all that it shows.
fn play(anim: &mut Anim, steps: usize) -> (Recording, Vec<Mob>, Option<(P, P)>) {
    let mut stage = Stage::default();
    let mut recording = Recording::new(true);
    stage.outbox.record(true);
    if let Some(m) = anim.0.mobject() {
        stage.add(&m);
    }
    let root = stage.outbox.root(steps);
    stage.outbox.run_on(root);
    anim.0.begin(&mut stage);
    stage.outbox.run_on(None);
    let mut bounds = None;
    let mut objects = Vec::new();
    let none = HashSet::new();
    for step in 0..=steps {
        anim.0.interpolate(step as f64 / steps as f64, &mut stage);
        let (clocks, segments) = stage.outbox.take();
        recording.declare(clocks, segments);
        for m in stage.mobjects() {
            bounds = union(bounds, m.bounds());
        }
        // Recorded frame `k` shows the progress `(k + 1) / steps`, as in a play.
        match step.checked_sub(1) {
            Some(frame) => recording.record(stage.mobjects(), Some(frame), &none),
            None => objects = stage.mobjects().iter().map(Mob::copy).collect(),
        }
    }
    recording.played();
    (recording, objects, bounds)
}

/// The box around two boxes.
fn union(a: Option<(P, P)>, b: Option<(P, P)>) -> Option<(P, P)> {
    let (Some((lo, hi)), Some((low, high))) = (a, b) else { return a.or(b) };
    Some(([lo[0].min(low[0]), lo[1].min(low[1])], [hi[0].max(high[0]), hi[1].max(high[1])]))
}

/// The round of a recording of `steps` frames.
fn round(recording: Recording, steps: usize) -> Result<Round, Breach> {
    let (layers, pictures, outlines) = recording.layers();
    let outlines = outlines.into_owned();
    let mut layers: Vec<Layer> = layers.into_iter().map(|(l, ..)| l.into_owned()).collect();
    let raw = |l: &Layer| l.content.segments().iter().any(|s| matches!(s.kind, Kind::Raw(_)));
    if layers.is_empty() || layers.iter().any(raw) {
        return Err(no_formula());
    }
    for layer in layers.iter_mut().filter(|l| l.parent.is_none()) {
        in_parts(layer, steps as f64);
    }
    let Recording { clocks, tables: rates, .. } = recording;
    Ok(Round { layers, pictures, outlines, clocks, rates })
}

/// Makes the times of `layer` parts of a round of `steps` frames. The layer shows for the whole
/// round: where it does not draw, it has a segment with no paint.
fn in_parts(layer: &mut Layer, steps: f64) {
    let hidden = Kind::Hold { outline: Placed { outline: 0, at: [0.0; 2] }, paint: [0.0; 9] };
    let (start, stop) = (f64::from(layer.start) / steps, f64::from(layer.stop) / steps);
    let segments = layer.content.segments_mut();
    // Output frame `k` is the progress `(k + 1) / steps`.
    segments.iter_mut().for_each(|s| s.from = (s.from + 1.0) / steps);
    segments.retain(|s| s.from < stop);
    if start > 0.0 {
        segments[0].from = start;
        segments.insert(0, Segment { from: f64::NEG_INFINITY, kind: hidden.clone() });
    }
    if stop < 1.0 {
        segments.push(Segment { from: stop, kind: hidden });
    }
}

impl Recording {
    /// The loop of `body` comes onto the stage at recorded frame `first`: its clock, and the
    /// layers of its round in the numbers of this recording.
    pub(crate) fn start_round(&mut self, body: &LoopBody, first: usize) -> Run {
        let round = body.round.downcast_ref::<Round>().expect("`looped` made the round");
        let before = self.outlines.bytes();
        let clock = self.clocks.len() as u32;
        self.clocks.push(SceneClock {
            parent: ClockParent::Loop { first, seconds: body.run_time, start_at: body.start_at },
            a: 1.0,
            b: 0.0,
            rate: RATE_LOOP,
        });
        let tables: Vec<u32> = round.rates.iter().map(|table| self.table_id(table)).collect();
        let rate = |id: u32| match id & RATE_TABLE {
            0 => id,
            _ => tables[(id & !RATE_TABLE) as usize],
        };
        self.clocks.extend(round.clocks.iter().map(|c| SceneClock {
            parent: match c.parent {
                ClockParent::Clock(parent) => ClockParent::Clock(clock + 1 + parent),
                ClockParent::Root { .. } => ClockParent::Clock(clock),
                ClockParent::Loop { seconds, start_at, .. } => {
                    ClockParent::Loop { first, seconds, start_at }
                }
            },
            rate: rate(c.rate),
            ..*c
        }));
        let outlines: Vec<u32> = (0..round.outlines.len() as u32)
            .map(|id| self.outlines.intern(round.outlines.words_of(id).0))
            .collect();
        let pictures: Vec<u32> =
            round.pictures.iter().map(|p| file_of(&mut self.files, &p.file)).collect();
        let layers = round.layers.iter().cloned().map(|mut layer| {
            match &mut layer.content {
                Content::Shape(_) => {}
                Content::Picture(p) => p.picture = pictures[p.picture as usize],
                Content::Loop(l) => l.clock += clock + 1,
            }
            for segment in layer.content.segments_mut() {
                renumber(&mut segment.kind, &outlines, clock + 1, &rate);
            }
            layer
        });
        let layers = layers.collect();
        self.bytes += self.outlines.bytes().saturating_sub(before);
        Run { clock, layers }
    }
}

/// Gives `kind` the numbers of the recording of a chapter: outline `k` is `outlines[k]`, clock
/// `k` is `clocks + k`, and `rate` gives the number of a rate.
fn renumber(kind: &mut Kind, outlines: &[u32], clocks: u32, rate: &impl Fn(u32) -> u32) {
    let of = |outline: &mut u32| *outline = outlines[*outline as usize];
    let timing = match kind {
        Kind::Hold { outline, .. } => {
            of(&mut outline.outline);
            return;
        }
        Kind::Transform { outline, timing, .. } => {
            of(outline);
            timing
        }
        Kind::Morph { ends, timing, .. } => {
            ends.iter_mut().for_each(|p| of(&mut p.outline));
            timing
        }
        Kind::Partial { outline, timing, .. } | Kind::BorderFill { outline, timing, .. } => {
            of(&mut outline.outline);
            timing
        }
        Kind::Along { outline, route, timing, .. } => {
            of(&mut outline.outline);
            of(&mut route.outline);
            timing
        }
        Kind::Raw(_) => unreachable!("a round has no observed looks"),
    };
    timing.clock += clocks;
    timing.rate = rate(timing.rate);
}
