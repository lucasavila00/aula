//! Manim CE's drawing and emphasis animations that `anim` does not have: `Write`,
//! `DrawBorderThenFill`, `Circumscribe`, `Flash` and `Wiggle`. Like every animation
//! they only change the objects frame by frame; the scene recorder samples the result.

use std::f64::consts::TAU;

use crate::anim::{Anim, Animation, Stage, create, fade_in, fade_out, succession, uncreate};
use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Mob, Style};
use crate::path::Path;
use crate::rate::{Named, Rate, ease_in_out_cubic, smooth};
use crate::shapes::{circle, line, surrounding_rectangle};

fn sub_alpha(
    alpha: f64,
    index: usize,
    count: usize,
    lag_ratio: f64,
    rate: &dyn Fn(f64) -> f64,
) -> f64 {
    let full = (count.saturating_sub(1)) as f64 * lag_ratio + 1.0;
    rate((alpha * full - index as f64 * lag_ratio).clamp(0.0, 1.0))
}

/// Manim `DrawBorderThenFill` and `Write`: each member's outline is drawn in its colour
/// during the first half, then its fill fades in and the outline settles to its own
/// style.
pub(crate) struct BorderThenFill {
    mob: Mob,
    /// Each member, its path and style, and its token when the animation declared it (or 0).
    members: Vec<(Mob, Path, Style, u32)>,
    rate: Rate,
    lag_ratio: f64,
    stroke_width: f64,
    /// Manim's `stroke_width` when it was given: the width of every outline.
    outline_width: Option<f64>,
    /// Manim's `stroke_color`: the colour of every outline.
    stroke_color: Option<Color>,
    /// Removes the object at the end (Manim `remover=True`).
    remover: bool,
    /// The run time when none is set.
    run_time: f64,
    /// Manim `Unwrite`: the rate function runs backwards.
    erase: bool,
    /// The members go last to first (Manim `reverse=True`).
    reverse: bool,
    declared: bool,
}

impl BorderThenFill {
    /// The style of the border of a member whose own style is `style`: its stroke (or its fill
    /// colour when it has no stroke), opaque, with no fill.
    fn border(&self, style: &Style) -> Style {
        let width = self.outline_width.unwrap_or(if style.stroke_width > 0.0 {
            style.stroke_width
        } else {
            self.stroke_width
        });
        let colour = self.stroke_color.unwrap_or(
            if style.stroke_width > 0.0 && style.stroke_opacity > 0.0 {
                style.stroke
            } else {
                style.fill
            },
        );
        Style {
            stroke: colour,
            stroke_width: width,
            stroke_opacity: 1.0,
            fill_opacity: 0.0,
            ..*style
        }
    }
}

impl Animation for BorderThenFill {
    fn begin(&mut self, stage: &mut Stage) {
        if !self.erase {
            stage.add(&self.mob);
        }
        let mut members = self.mob.family_with_points();
        if self.reverse {
            members.reverse();
        }
        let count = members.len();
        let clock = stage.outbox.clock;
        self.declared = clock.is_some();
        self.members = members
            .into_iter()
            .enumerate()
            .map(|(i, m)| {
                let (path, style) = {
                    let n = m.node();
                    (n.path.clone(), n.style)
                };
                let token = match clock {
                    Some(clock) if crate::declare::drawable(&m, &path) => {
                        let kind = crate::declare::Kind::BorderFill {
                            path: path.clone(),
                            border: self.border(&style),
                            fill: style,
                        };
                        let (a, b) = crate::anim::lag(i, count, self.lag_ratio);
                        // Unwrite runs the rate backwards: `rate(1 − clamp(a × clock − b))`.
                        let lag = if self.erase { (-a, -1.0 - b) } else { (a, b) };
                        stage.outbox.segment(&m, (clock, lag.0, lag.1), &self.rate, kind)
                    }
                    _ => {
                        self.declared = false;
                        0
                    }
                };
                (m, path, style, token)
            })
            .collect();
        self.interpolate(0.0, stage);
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let count = self.members.len();
        let rate = &|t| self.rate.at(t);
        let backwards = |x: f64| rate(1.0 - x);
        let rate: &dyn Fn(f64) -> f64 = if self.erase { &backwards } else { rate };
        for (i, (m, path, style, token)) in self.members.iter().enumerate() {
            let t = sub_alpha(alpha, i, count, self.lag_ratio, rate);
            let border = self.border(style);
            {
                let mut n = m.node_mut();
                if t < 0.5 {
                    n.path = path.partial(0.0, 2.0 * t);
                    n.style = border;
                } else {
                    n.path = path.clone();
                    n.style = border.lerp(style, 2.0 * t - 1.0);
                }
            }
            if *token != 0 {
                m.own(*token);
            }
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        if self.remover {
            stage.remove(&self.mob);
        } else if self.erase {
            // Manim `Unwrite(reverse=False)`: the object stays, with no points.
            self.interpolate(1.0, stage);
            return;
        }
        for (m, path, style, _) in &self.members {
            let mut n = m.node_mut();
            n.path = path.clone();
            n.style = *style;
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn introduces(&self) -> bool {
        !self.erase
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
    fn default_run_time(&self) -> f64 {
        self.run_time
    }
    fn declared(&self) -> bool {
        self.declared
    }
}

/// Manim `DrawBorderThenFill(m)`: adds `mob`, draws its outlines, then fills them, in 2
/// seconds by default. `stroke_width` is the width of every outline, 2 by default as in
/// Manim; `stroke_color`, when given, is the colour of every outline.
pub fn draw_border_then_fill(
    mob: &Mob,
    stroke_width: Option<f64>,
    stroke_color: Option<Color>,
) -> Anim {
    Anim::new(Box::new(BorderThenFill {
        mob: mob.clone(),
        members: vec![],
        rate: Rate::Named(Named::DoubleSmooth),
        lag_ratio: 0.0,
        stroke_width: 2.0,
        outline_width: Some(stroke_width.unwrap_or(2.0)),
        stroke_color,
        remover: false,
        run_time: 2.0,
        erase: false,
        reverse: false,
        declared: false,
    }))
}

/// Manim `Write(m)`: text (or any object) drawn glyph by glyph, outline then fill, with
/// Manim's lag `min(4 / max(1, members), 0.2)`, linear rate, and a run time of 1 second, or 2
/// seconds from 15 members. With `reverse` (Manim `Write(m, reverse=True)`) the last member
/// goes first and the object is removed at the end.
pub fn write(mob: &Mob, reverse: bool) -> Anim {
    let mut w = writing(mob, false, reverse);
    w.remover = reverse;
    Anim::new(Box::new(w))
}

/// Manim `Unwrite(m, reverse)`: [`write()`] backwards (the rate function runs from 1 to 0).
/// With `reverse` the last member is erased first and `mob` is removed at the end; without it,
/// `mob` stays on the stage with no points, as in Manim.
pub fn unwrite(mob: &Mob, reverse: bool) -> Anim {
    let mut w = writing(mob, true, reverse);
    w.remover = reverse;
    Anim::new(Box::new(w))
}

fn writing(mob: &Mob, erase: bool, reverse: bool) -> BorderThenFill {
    let count = mob.family_with_points().len();
    BorderThenFill {
        mob: mob.clone(),
        members: vec![],
        rate: Rate::Named(Named::Linear),
        lag_ratio: (4.0 / (count as f64).max(1.0)).min(0.2),
        stroke_width: 1.0,
        outline_width: None,
        stroke_color: None,
        remover: false,
        run_time: if count < 15 { 1.0 } else { 2.0 },
        erase,
        reverse,
        declared: false,
    }
}

/// The shape of [`circumscribe`] (Manim's `shape` argument).
#[derive(Clone, Copy, Debug, PartialEq)]
pub enum Frame {
    /// A `SurroundingRectangle`.
    Rectangle,
    /// A circle through the corners of the bounding box, `buff` outside.
    Circle,
}

/// The options of [`circumscribe`], Manim's arguments of `Circumscribe`.
#[derive(Clone, Copy, Debug)]
pub struct CircumscribeOpts {
    /// The shape around the object.
    pub shape: Frame,
    /// Fade the shape in (else it is drawn).
    pub fade_in: bool,
    /// Fade the shape out (else it is undrawn).
    pub fade_out: bool,
    /// The length of the passing flash, as a fraction of the shape (with no fades).
    pub time_width: f64,
    /// The gap between the object and the shape.
    pub buff: f64,
    /// The colour of the shape.
    pub color: Color,
    /// The stroke width of the shape.
    pub stroke_width: f64,
}

/// Manim `Circumscribe(m, shape, fade_in, fade_out, time_width, buff, color,
/// stroke_width)`: a temporary line around `mob`. With no fades, a flash of `time_width`
/// passes around the shape. With fades, the shape fades in or is drawn in the first half,
/// and fades out or is undrawn in the second half.
pub fn circumscribe(mob: &Mob, o: CircumscribeOpts) -> Anim {
    let frame = match o.shape {
        Frame::Rectangle => surrounding_rectangle(mob, o.color, o.buff),
        Frame::Circle => {
            let radius = mob.width().hypot(mob.height()) / 2.0 + o.buff;
            circle(radius).move_to(mob.get_center())
        }
    }
    .set_color(o.color)
    .set_stroke(o.color, o.stroke_width, 1.0)
    .named("Circumscribe");
    let half = |a: Anim| a.with_run_time(0.5);
    match (o.fade_in, o.fade_out) {
        (true, true) => succession(vec![half(fade_in(&frame)), half(fade_out(&frame))]),
        (true, false) => {
            let reversed = frame.node().path.reversed();
            frame.node_mut().path = reversed;
            succession(vec![half(fade_in(&frame)), half(uncreate(&frame))])
        }
        (false, true) => succession(vec![half(create(&frame)), half(fade_out(&frame))]),
        (false, false) => Anim::new(Box::new(PassingFlash {
            group: frame,
            members: vec![],
            time_width: o.time_width,
            rate: Rate::Named(Named::Smooth),
            declared: false,
        })),
    }
}

/// Manim `ShowPassingFlash` on `Flash`'s lines: a window of each line travels outward.
pub(crate) struct PassingFlash {
    group: Mob,
    /// Each member, its path, and its token when the animation declared it (or 0).
    members: Vec<(Mob, Path, u32)>,
    time_width: f64,
    rate: Rate,
    declared: bool,
}

impl Animation for PassingFlash {
    fn begin(&mut self, stage: &mut Stage) {
        stage.add(&self.group);
        let clock = stage.outbox.clock;
        self.declared = clock.is_some();
        let window = crate::declare::Window::Flash(self.time_width);
        self.members = self
            .group
            .family_with_points()
            .into_iter()
            .map(|m| {
                let path = m.node().path.clone();
                let token = match clock {
                    Some(clock) if crate::declare::drawable(&m, &path) => {
                        let kind = crate::declare::Kind::Partial {
                            path: path.clone(),
                            style: m.style(),
                            window,
                        };
                        stage.outbox.segment(&m, (clock, 1.0, 0.0), &self.rate, kind)
                    }
                    _ => {
                        self.declared = false;
                        0
                    }
                };
                (m, path, token)
            })
            .collect();
        self.interpolate(0.0, stage);
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let (lower, upper) = crate::declare::Window::Flash(self.time_width).at(self.rate.at(alpha));
        for (m, path, token) in &self.members {
            m.node_mut().path = path.partial(lower, upper);
            if *token != 0 {
                m.own(*token);
            }
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        stage.remove(&self.group);
        for (m, path, _) in &self.members {
            m.node_mut().path = path.clone();
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.group.clone())
    }
    fn introduces(&self) -> bool {
        true
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn declared(&self) -> bool {
        self.declared
    }
}

/// Manim `Flash(point, line_length, num_lines, flash_radius, line_stroke_width, color,
/// time_width)`: `num_lines` lines around `point`, each from `flash_radius` to
/// `flash_radius + line_length`, with a flash of `time_width` passing outward along each.
pub fn flash(
    point: P,
    line_length: f64,
    num_lines: usize,
    flash_radius: f64,
    line_stroke_width: f64,
    color: Color,
    time_width: f64,
) -> Anim {
    let lines = (0..num_lines).map(|i| {
        let angle = TAU * i as f64 / num_lines as f64;
        let d = [angle.cos(), angle.sin()];
        line(point.add(d.mul(flash_radius)), point.add(d.mul(flash_radius + line_length)))
            .set_color(color)
            .set_stroke(color, line_stroke_width, 1.0)
    });
    let group = Mob::group(lines).named("Flash");
    Anim::new(Box::new(PassingFlash {
        group,
        members: vec![],
        time_width,
        rate: Rate::Named(Named::Smooth),
        declared: false,
    }))
}

/// The `min` of two numbers as JavaScript's `Math.min` gives it.
fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else {
        b
    }
}

/// The direction in which `ManimBanner.expand` slides the shapes.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum ExpandDirection {
    /// The shapes slide to the left.
    Left,
    /// The shapes slide to the right.
    Right,
    /// The shapes slide apart to both sides.
    Center,
}

/// Moves `first` to the start of the children of `parent`, keeping the order of the others
/// (Manim `add_to_back` in `ManimBanner`).
fn to_back(parent: &Mob, first: &Mob) {
    let rest: Vec<Mob> = parent.children().into_iter().filter(|s| s != first).collect();
    for c in parent.children() {
        parent.remove(&c);
    }
    parent.add(first);
    for c in rest {
        parent.add(&c);
    }
}

struct ExpandState {
    banner: Mob,
    anim: Mob,
    shapes: Mob,
    square: Mob,
    clone: Mob,
    left: Vec<Mob>,
    saved_left: f64,
    offset: f64,
    overshoot: f64,
    direction: ExpandDirection,
}

impl ExpandState {
    fn shift(&self, vector: P) {
        self.shapes.restore();
        let now = self.left.iter().map(|m| m.get_left()[0]).fold(f64::INFINITY, f64::min);
        let dx = self.saved_left - now;
        for m in &self.left {
            m.shift([dx, 0.0]);
        }
        match self.direction {
            ExpandDirection::Right => {
                self.shapes.shift(vector);
            }
            ExpandDirection::Center => {
                self.shapes.shift(vector.mul(0.5));
                for m in &self.left {
                    m.shift(vector.mul(-0.5));
                }
            }
            ExpandDirection::Left => {
                for m in &self.left {
                    m.shift(vector.mul(-1.0));
                }
            }
        }
    }

    fn slide(&self, alpha: f64) {
        self.shift([alpha * (self.offset + self.overshoot), 0.0]);
        for l in self.anim.children() {
            if self.square.get_center()[0] > l.get_center()[0] {
                l.set_opacity(1.0);
            }
        }
        if alpha == 1.0 {
            if !self.banner.children().contains(&self.anim) {
                self.banner.add(&self.anim);
            }
            to_back(&self.banner, &self.anim);
            self.shapes.save_state();
        }
    }

    fn back(&self, alpha: f64) {
        if alpha == 0.0 {
            self.clone.set_opacity(1.0);
            let target = self.anim.children().last().cloned().unwrap_or_else(|| self.anim.clone());
            self.clone.move_to_mob(&target);
            self.anim.set_opacity(1.0);
        }
        self.shift([-(alpha * self.overshoot), 0.0]);
        if alpha == 1.0 {
            self.banner.remove(&self.clone);
            to_back(&self.banner, &self.shapes);
        }
    }
}

struct BannerExpand {
    state: ExpandState,
    slide_run: f64,
    back_run: f64,
    rate: Rate,
    slide_finished: bool,
    back_begun: bool,
}

impl BannerExpand {
    fn begin_back(&mut self) {
        if !self.slide_finished {
            self.state.slide(ease_in_out_cubic(1.0));
            self.slide_finished = true;
        }
        if !self.back_begun {
            self.state.back(smooth(0.0));
            self.back_begun = true;
        }
    }
}

impl Animation for BannerExpand {
    fn begin(&mut self, stage: &mut Stage) {
        if !stage.contains(&self.state.banner) {
            stage.add(&self.state.banner);
        }
        self.state.slide(ease_in_out_cubic(0.0));
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        let total = self.slide_run + self.back_run;
        let time = self.rate.at(alpha) * total;
        if time < self.slide_run {
            let p = ((time - 0.0) / self.slide_run).clamp(0.0, 1.0);
            self.state.slide(ease_in_out_cubic(p));
        } else {
            self.begin_back();
            let p = if self.back_run > 0.0 {
                ((time - self.slide_run) / self.back_run).clamp(0.0, 1.0)
            } else if time >= self.slide_run {
                1.0
            } else {
                0.0
            };
            self.state.back(smooth(p));
        }
    }
    fn finish(&mut self, _stage: &mut Stage) {
        self.begin_back();
        self.state.back(smooth(1.0));
    }
    fn mobject(&self) -> Option<Mob> {
        None
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
    fn default_run_time(&self) -> f64 {
        self.slide_run + self.back_run
    }
}

/// Manim `ManimBanner.expand`: the shapes slide away and uncover the letters `anim`, then the
/// clone returns and the shapes are drawn again. `run_time` is split into the slide (two
/// thirds) and the return (one third).
pub fn banner_expand(
    banner: &Mob,
    m: &Mob,
    anim: &Mob,
    shapes: &Mob,
    square: &Mob,
    scale_factor: f64,
    run_time: f64,
    direction: ExpandDirection,
) -> Anim {
    let offset = 6.25 * scale_factor;
    let overshoot = scale_factor * 0.8;
    anim.next_to(m, [1.0, 0.0], 0.06);
    anim.align_to(m, [0.0, -1.0]);
    anim.set_opacity(0.0);
    shapes.save_state();
    let clone = anim.children().last().cloned().unwrap_or_else(|| anim.clone()).copy();
    banner.add(&clone);
    clone.move_to_mob(shapes);
    let saved_left = m.get_left()[0];
    let left = vec![m.clone(), anim.clone(), clone.clone()];
    let state = ExpandState {
        banner: banner.clone(),
        anim: anim.clone(),
        shapes: shapes.clone(),
        square: square.clone(),
        clone,
        left,
        saved_left,
        offset,
        overshoot,
        direction,
    };
    let slide_run = (run_time * 2.0) / 3.0;
    let back_run = run_time / 3.0;
    Anim::new(Box::new(BannerExpand {
        state,
        slide_run,
        back_run,
        rate: Rate::Named(Named::Linear),
        slide_finished: false,
        back_begun: false,
    }))
}

/// Manim's `SpiralIn` of the banner: each submobject of `shapes` flies in from 8 times its
/// distance to the centre, and fades in during the first 0.3 of the time.
struct BannerSpiralIn {
    shapes: Mob,
    originals: Vec<Mob>,
    starts: Vec<P>,
    finals: Vec<P>,
    center: P,
    rate: Rate,
    remover: bool,
    suspend: bool,
    run_time: f64,
}

impl BannerSpiralIn {
    fn apply(&self, alpha: f64) {
        for (i, shape) in self.shapes.children().iter().enumerate() {
            let Some(original) = self.originals.get(i) else { continue };
            let start = self.starts.get(i).copied().unwrap_or([0.0, 0.0]);
            let final_ = self.finals.get(i).copied().unwrap_or([0.0, 0.0]);
            shape.become_copy_of(original);
            shape.move_to(start);
            shape.shift([(final_[0] - start[0]) * alpha, (final_[1] - start[1]) * alpha]);
            shape.rotate_about(TAU * alpha, self.center);
            let center = shape.get_center();
            shape.rotate_about(-TAU * alpha, center);
            let fill = original.fill_opacity();
            let stroke = original.stroke_opacity();
            shape.set_fill_opacity(js_min(fill, (alpha * fill) / 0.3));
            shape.set_stroke_opacity(js_min(stroke, (alpha * stroke) / 0.3));
        }
    }
}

impl Animation for BannerSpiralIn {
    fn begin(&mut self, _stage: &mut Stage) {
        if self.suspend {
            self.shapes.suspend_updating();
        }
        self.apply(self.rate.at(0.0));
    }
    fn interpolate(&mut self, alpha: f64, _stage: &mut Stage) {
        self.apply(self.rate.at(alpha));
    }
    fn finish(&mut self, stage: &mut Stage) {
        self.apply(self.rate.at(1.0));
        if self.suspend {
            self.shapes.resume_updating();
        }
        if self.remover {
            stage.remove(&self.shapes);
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.shapes.clone())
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
    fn default_run_time(&self) -> f64 {
        self.run_time
    }
}

/// The `SpiralIn` of the banner's shapes: the applier and the run time of `banner.create`.
pub fn banner_spiral_in(shapes: &Mob, run_time: f64) -> Anim {
    let center = shapes.get_center();
    let children = shapes.children();
    let originals: Vec<Mob> = children.iter().map(Mob::copy).collect();
    let finals: Vec<P> = children.iter().map(Mob::get_center).collect();
    let starts: Vec<P> = finals.iter().map(|&f| f.add(f.sub(center).mul(8.0))).collect();
    Anim::new(Box::new(BannerSpiralIn {
        shapes: shapes.clone(),
        originals,
        starts,
        finals,
        center,
        rate: Rate::Named(Named::Smooth),
        remover: false,
        suspend: false,
        run_time,
    }))
}

/// The shape of one outline copy of `AnimatedBoundary` at its `total_time`: its two point
/// members take the part from `a` to `b` of the same member of `vmobject`.
fn full_family_become_partial(mob1: &Mob, mob2: &Mob, a: f64, b: f64) {
    let f1 = mob1.family().into_iter().filter(|m| m.has_points());
    let f2: Vec<Mob> = mob2.family().into_iter().filter(|m| m.has_points()).collect();
    for (m, other) in f1.zip(f2) {
        let points = other.points();
        if let Some(part) = crate::anim::become_partial_points(&points, a, b) {
            let _ = m.set_points(&part);
        }
    }
}

/// The phase of one step of `AnimatedBoundary` at `total_time` and `cycle_rate`: its time
/// remainder within one second.
pub fn animated_boundary_alpha(total_time: f64, cycle_rate: f64) -> f64 {
    (total_time * cycle_rate) % 1.0
}

/// One step of the outline copies of `AnimatedBoundary`: with `back_and_forth`, the two
/// copies of `vmobject` draw and fade in `colors`, `max_stroke_width` wide; `draw` and `fade`
/// are the rate functions at the time of this step. Gives the new total time.
pub fn animated_boundary_update(
    total_time: f64,
    cycle_rate: f64,
    dt: f64,
    back_and_forth: bool,
    colors: &[Color],
    max_stroke_width: f64,
    draw: f64,
    fade: f64,
    growing: &Mob,
    fading: &Mob,
    vmobject: &Mob,
) -> f64 {
    let time = total_time * cycle_rate;
    let n = colors.len();
    if n == 0 {
        return total_time + dt;
    }
    let index = (((time % n as f64).floor()) as isize).rem_euclid(n as isize) as usize;
    let bounds =
        if back_and_forth && (time.floor() % 2.0) == 1.0 { (1.0 - draw, 1.0) } else { (0.0, draw) };
    full_family_become_partial(growing, vmobject, bounds.0, bounds.1);
    growing.set_stroke_parts(Some(colors[index]), Some(max_stroke_width), None);
    if time >= 1.0 {
        full_family_become_partial(fading, vmobject, 0.0, 1.0);
        let previous = if index == 0 { n - 1 } else { index - 1 };
        fading.set_stroke_parts(
            Some(colors[previous]),
            Some((1.0 - fade) * max_stroke_width),
            None,
        );
    }
    total_time + dt
}

/// The next points and time of a `TracedPath`: a cubic from the last point to `p`, and with
/// `dissipating_time` the time after `dt`, dropping the oldest curve after that time.
pub fn traced_path_update(
    points: &[P],
    p: P,
    dissipating_time: Option<f64>,
    time: Option<f64>,
    dt: f64,
) -> (Vec<P>, Option<f64>) {
    let last = points.last().copied().unwrap_or(p);
    let mix = |a: f64, b: f64, t: f64| a + (b - a) * t;
    let curve = [
        last,
        [mix(last[0], p[0], 1.0 / 3.0), mix(last[1], p[1], 1.0 / 3.0)],
        [mix(last[0], p[0], 2.0 / 3.0), mix(last[1], p[1], 2.0 / 3.0)],
        p,
    ];
    let mut next = points.to_vec();
    next.extend(curve);
    let mut next_time = time;
    if let (Some(dissipating), Some(t)) = (dissipating_time, time) {
        let t = t + dt;
        next_time = Some(t);
        if t - 1.0 > dissipating {
            next = next.into_iter().skip(4).collect();
        }
    }
    (next, next_time)
}

/// The centres of the point squares of `points` (16 points for each square, four curves each).
pub fn square_centres(points: &[P]) -> Vec<P> {
    let mut out = Vec::with_capacity(points.len() / 16);
    for i in (0..points.len() / 16).map(|k| k * 16) {
        let a = points.get(i).copied().unwrap_or([0.0, 0.0]);
        let c = points.get(i + 8).copied().unwrap_or([0.0, 0.0]);
        out.push([(a[0] + c[0]) / 2.0, (a[1] + c[1]) / 2.0]);
    }
    out
}

/// NumPy's `arange(start, stop, step)`: `start + i * step` for `ceil((stop - start) / step)`
/// values when that is positive.
pub fn arange(start: f64, stop: f64, step: f64) -> Vec<f64> {
    let n = ((stop - start) / step).ceil();
    let n = if n.is_finite() { n.max(0.0) as usize } else { 0 };
    (0..n).map(|i| start + i as f64 * step).collect()
}

/// The points of `PointCloudDot`: rings `epsilon` apart up to `radius`, with `floor(2π (r +
/// epsilon) / epsilon)` points on each ring.
pub fn point_cloud_dot_points(epsilon: f64, radius: f64) -> Vec<P> {
    let mut out = Vec::new();
    for r in arange(epsilon, radius, epsilon) {
        let n = (TAU * (r + epsilon) / epsilon).floor();
        let n = if n.is_finite() { n.max(0.0) as usize } else { 0 };
        for k in 0..n {
            let theta = if n == 1 { 0.0 } else { TAU * k as f64 / (n - 1) as f64 };
            out.push([r * theta.cos(), r * theta.sin()]);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::color::YELLOW;
    use crate::shapes::rectangle;

    fn play(mut a: Anim, stage: &mut Stage, frames: usize) {
        a.0.begin(stage);
        for k in 0..frames {
            a.0.interpolate((k + 1) as f64 / frames as f64, stage);
        }
        a.0.finish(stage);
    }

    #[test]
    fn write_takes_manims_lag_and_run_time() {
        let one = rectangle(1.0, 1.0);
        assert_eq!(write(&one, false).length(), 1.0);
        let many = Mob::group((0..15).map(|_| rectangle(1.0, 1.0)));
        assert_eq!(write(&many, false).length(), 2.0);
        assert_eq!(draw_border_then_fill(&one, None, None).length(), 2.0);
    }

    #[test]
    fn flash_lines_start_at_the_radius() {
        let mut stage = Stage::default();
        let mut a = flash([1.0, 0.0], 0.2, 4, 0.1, 3.0, YELLOW, 1.0);
        a.0.begin(&mut stage);
        let lines = stage.mobjects()[0].children();
        assert_eq!(lines.len(), 4);
        a.0.interpolate(1.0, &mut stage);
        a.0.finish(&mut stage);
        let first = &lines[0];
        assert!((first.start()[0] - 1.1).abs() < 1e-9 && (first.end()[0] - 1.3).abs() < 1e-9);
        assert_eq!(first.stroke_width(), 3.0);
        assert!(stage.mobjects().is_empty());
    }

    #[test]
    fn draw_border_then_fill_draws_outlines_two_wide() {
        let r = rectangle(1.0, 1.0);
        r.node_mut().style.stroke_width = 8.0;
        let mut stage = Stage::default();
        let mut anim = draw_border_then_fill(&r, None, None);
        anim.0.begin(&mut stage);
        anim.0.interpolate(0.25, &mut stage);
        assert_eq!(r.stroke_width(), 2.0);
        anim.0.finish(&mut stage);
        assert_eq!(r.stroke_width(), 8.0);
    }

    #[test]
    fn circumscribe_leaves_nothing_on_the_stage() {
        let r = rectangle(2.0, 1.0);
        for (fade_in, fade_out) in [(false, false), (true, false), (false, true), (true, true)] {
            for shape in [Frame::Rectangle, Frame::Circle] {
                let mut stage = Stage::default();
                stage.add(&r);
                let o = CircumscribeOpts {
                    shape,
                    fade_in,
                    fade_out,
                    time_width: 0.3,
                    buff: 0.1,
                    color: YELLOW,
                    stroke_width: 4.0,
                };
                let a = circumscribe(&r, o);
                assert_eq!(a.length(), 1.0);
                play(a, &mut stage, 8);
                assert_eq!(stage.mobjects(), std::slice::from_ref(&r));
            }
        }
    }

    #[test]
    fn circle_frame_passes_buff_outside_the_corners() {
        let r = rectangle(3.0, 4.0);
        let mut stage = Stage::default();
        let o = CircumscribeOpts {
            shape: Frame::Circle,
            fade_in: false,
            fade_out: false,
            time_width: 0.3,
            buff: 0.5,
            color: YELLOW,
            stroke_width: 4.0,
        };
        let mut a = circumscribe(&r, o);
        a.0.begin(&mut stage);
        a.0.finish(&mut stage);
        let frame = a.0.mobject().unwrap();
        assert!((frame.width() - 6.0).abs() < 1e-6, "{}", frame.width());
    }
}
