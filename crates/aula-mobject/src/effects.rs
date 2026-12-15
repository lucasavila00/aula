//! Manim CE's drawing and emphasis animations that `anim` does not have: `Write`,
//! `DrawBorderThenFill`, `Circumscribe`, `Flash` and `Wiggle`. Like every animation
//! they only change the objects frame by frame; the scene recorder samples the result.

use std::f64::consts::{PI, TAU};

use crate::anim::{
    Anim, Animation, Stage, UpdateFromAlpha, create, fade_in, fade_out, succession, uncreate,
};
use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Mob, Style};
use crate::path::Path;
use crate::rate::{Named, Rate, there_and_back};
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

/// Manim `Wiggle(m)`: `mob` grows by 10 % and rocks six times by ±0.01 turns, then
/// settles back, in 2 seconds by default.
pub fn wiggle(mob: &Mob) -> Anim {
    let start = mob.copy();
    Anim::new(Box::new(UpdateFromAlpha {
        mob: mob.clone(),
        update: Box::new(move |m, t| {
            m.become_points_of(&start);
            let centre = start.get_center();
            let wiggle = there_and_back(t) * (6.0 * PI * t).sin();
            m.scale_about(1.0 + 0.1 * there_and_back(t), centre);
            m.rotate_about(0.01 * TAU * wiggle, centre);
        }),
        rate: Rate::Named(Named::Smooth),
        run_time: 2.0,
    }))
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
        assert_eq!(wiggle(&one).length(), 2.0);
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
    fn unwrite_erases_the_last_member_first_and_removes_the_object() {
        let (a, b) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0));
        let g = Mob::group([a.clone(), b.clone()]);
        let mut stage = Stage::default();
        stage.add(&g);
        let mut anim = unwrite(&g, true);
        anim.0.begin(&mut stage);
        // Lag 0.2: at 0.9, `b` is erased and `a` is still partly drawn.
        anim.0.interpolate(0.9, &mut stage);
        assert!(!a.points().is_empty() && b.points().is_empty());
        anim.0.finish(&mut stage);
        assert!(stage.mobjects().is_empty() && !a.points().is_empty() && !b.points().is_empty());
    }

    #[test]
    fn unwrite_without_reverse_leaves_the_object_with_no_points() {
        let (a, b) = (rectangle(1.0, 1.0), rectangle(1.0, 1.0));
        let g = Mob::group([a.clone(), b.clone()]);
        let mut stage = Stage::default();
        stage.add(&g);
        play(unwrite(&g, false), &mut stage, 8);
        assert_eq!(stage.mobjects(), std::slice::from_ref(&g));
        assert!(a.points().is_empty() && b.points().is_empty());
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
