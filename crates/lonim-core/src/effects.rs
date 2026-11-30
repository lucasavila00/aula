//! Manim CE's drawing and emphasis animations that `anim` does not have: `Write`,
//! `DrawBorderThenFill`, `Circumscribe`, `Flash` and `Wiggle`. Like every animation
//! they only change the objects frame by frame; the Lottie builder samples the result.

use std::f64::consts::{PI, TAU};

use crate::anim::{Anim, Animation, Stage, succession, uncreate};
use crate::color::{Color, YELLOW};
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Mob, Style};
use crate::path::Path;
use crate::rate::{Rate, double_smooth, linear, smooth, there_and_back};
use crate::shapes::{line, rectangle};

fn sub_alpha(alpha: f64, index: usize, count: usize, lag_ratio: f64, rate: Rate) -> f64 {
    let full = (count.saturating_sub(1)) as f64 * lag_ratio + 1.0;
    rate((alpha * full - index as f64 * lag_ratio).clamp(0.0, 1.0))
}

/// Manim `DrawBorderThenFill` and `Write`: each member's outline is drawn in its colour
/// during the first half, then its fill fades in and the outline settles to its own
/// style.
pub struct BorderThenFill {
    mob: Mob,
    members: Vec<(Mob, Path, Style)>,
    rate: Rate,
    lag_ratio: f64,
    stroke_width: f64,
}

impl Animation for BorderThenFill {
    fn begin(&mut self, stage: &mut Stage) {
        stage.add(&self.mob);
        self.members = self
            .mob
            .family_with_points()
            .into_iter()
            .map(|m| {
                let (p, s) = {
                    let n = m.node();
                    (n.path.clone(), n.style)
                };
                (m, p, s)
            })
            .collect();
        self.interpolate(0.0);
    }
    fn interpolate(&mut self, alpha: f64) {
        let count = self.members.len();
        for (i, (m, path, style)) in self.members.iter().enumerate() {
            let t = sub_alpha(alpha, i, count, self.lag_ratio, self.rate);
            let border =
                if style.stroke_width > 0.0 { style.stroke_width } else { self.stroke_width };
            let outline = if style.stroke_width > 0.0 && style.stroke_opacity > 0.0 {
                style.stroke
            } else {
                style.fill
            };
            let mut n = m.node_mut();
            if t < 0.5 {
                n.path = path.partial(0.0, 2.0 * t);
                n.style = Style {
                    stroke: outline,
                    stroke_width: border,
                    stroke_opacity: 1.0,
                    fill_opacity: 0.0,
                    ..*style
                };
            } else {
                let k = 2.0 * t - 1.0;
                n.path = path.clone();
                let drawn = Style {
                    stroke: outline,
                    stroke_width: border,
                    stroke_opacity: 1.0,
                    fill_opacity: 0.0,
                    ..*style
                };
                n.style = drawn.lerp(style, k);
            }
        }
    }
    fn finish(&mut self, _stage: &mut Stage) {
        for (m, path, style) in &self.members {
            let mut n = m.node_mut();
            n.path = path.clone();
            n.style = *style;
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.mob.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, lag_ratio: f64) {
        self.lag_ratio = lag_ratio;
    }
}

/// Manim `DrawBorderThenFill(m)`: adds `mob`, draws its outlines, then fills them.
pub fn draw_border_then_fill(mob: &Mob) -> Anim {
    Anim(Box::new(BorderThenFill {
        mob: mob.clone(),
        members: vec![],
        rate: double_smooth,
        lag_ratio: 0.0,
        stroke_width: 2.0,
    }))
}

/// Manim `Write(m)`: text (or any object) drawn glyph by glyph, outline then fill, with
/// Manim's lag `min(4 / (members + 1), 0.2)` and linear rate.
pub fn write(mob: &Mob) -> Anim {
    let count = mob.family_with_points().len() as f64;
    Anim(Box::new(BorderThenFill {
        mob: mob.clone(),
        members: vec![],
        rate: linear,
        lag_ratio: (4.0 / (count + 1.0)).min(0.2),
        stroke_width: 1.0,
    }))
}

/// Manim `Circumscribe(m)`: a yellow rectangle `buff` 0.1 around `mob` is drawn, then
/// undrawn.
pub fn circumscribe(mob: &Mob) -> Anim {
    circumscribe_with(mob, YELLOW, 0.1)
}

/// [`circumscribe`] with a colour and gap.
pub fn circumscribe_with(mob: &Mob, color: Color, buff: f64) -> Anim {
    let frame = rectangle(mob.width() + 2.0 * buff, mob.height() + 2.0 * buff)
        .move_to_mob(mob)
        .set_stroke(color, 4.0, 1.0)
        .named("Circumscribe");
    succession(vec![crate::anim::create(&frame), uncreate(&frame)])
}

/// Manim `ShowPassingFlash` on `Flash`'s lines: a window of each line travels outward.
pub struct PassingFlash {
    group: Mob,
    members: Vec<(Mob, Path)>,
    time_width: f64,
    rate: Rate,
}

impl Animation for PassingFlash {
    fn begin(&mut self, stage: &mut Stage) {
        stage.add(&self.group);
        self.members = self
            .group
            .family_with_points()
            .into_iter()
            .map(|m| {
                let p = m.node().path.clone();
                (m, p)
            })
            .collect();
        self.interpolate(0.0);
    }
    fn interpolate(&mut self, alpha: f64) {
        let t = (self.rate)(alpha);
        let upper = t * (1.0 + self.time_width);
        let lower = upper - self.time_width;
        for (m, path) in &self.members {
            m.node_mut().path = path.partial(lower.clamp(0.0, 1.0), upper.clamp(0.0, 1.0));
        }
    }
    fn finish(&mut self, stage: &mut Stage) {
        stage.remove(&self.group);
        for (m, path) in &self.members {
            m.node_mut().path = path.clone();
        }
    }
    fn mobject(&self) -> Option<Mob> {
        Some(self.group.clone())
    }
    fn set_rate(&mut self, rate: Rate) {
        self.rate = rate;
    }
    fn set_lag_ratio(&mut self, _lag_ratio: f64) {}
}

/// Manim `Flash(point)`: twelve short yellow lines burst out from `point` and vanish.
pub fn flash(point: P) -> Anim {
    flash_with(point, YELLOW, 12, 0.3, 0.2)
}

/// [`flash`] with Manim's `color`, `num_lines`, `flash_radius` and `line_length`.
pub fn flash_with(point: P, color: Color, num_lines: usize, radius: f64, length: f64) -> Anim {
    let lines = (0..num_lines).map(|i| {
        let angle = TAU * i as f64 / num_lines as f64;
        let d = [angle.cos(), angle.sin()];
        line(point.add(d.mul(radius - length)), point.add(d.mul(radius)))
            .set_stroke(color, 3.0, 1.0)
    });
    let group = Mob::group(lines).named("Flash");
    Anim(Box::new(PassingFlash { group, members: vec![], time_width: 1.0, rate: smooth }))
}

/// Manim `Wiggle(m)`: `mob` grows by 10 % and rocks six times by ±0.01 turns, then
/// settles back.
pub fn wiggle(mob: &Mob) -> Anim {
    let start = mob.copy();
    crate::anim::update_from_alpha(mob, move |m, t| {
        m.become_points_of(&start);
        let centre = start.get_center();
        let wiggle = there_and_back(t) * (6.0 * PI * t).sin();
        m.scale_about(1.0 + 0.1 * there_and_back(t), centre);
        m.rotate_about(0.01 * TAU * wiggle, centre);
    })
    .rate(linear)
}
