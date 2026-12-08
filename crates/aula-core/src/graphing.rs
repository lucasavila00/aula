//! Manim CE's graphing mobjects that aula has: `NumberLine`; the points of a node
//! (`set_points`, `set_points_smoothly`, which `Axes.plot` uses). `Axes` is two number
//! lines (the TypeScript layer builds it).

use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Kind, Mob, Style};
use crate::numbers::{Number, decimal_number};
use crate::path::{Path, Subpath};
use crate::shapes::line;

/// NumPy's `arange(start, stop, step)`: `start + i * step` while below `stop`.
pub fn arange(start: f64, stop: f64, step: f64) -> Vec<f64> {
    if step <= 0.0 || stop <= start {
        return vec![];
    }
    let n = ((stop - start) / step).ceil() as usize;
    (0..n).map(|i| start + i as f64 * step).collect()
}

/// True when the last point is the first point, within Manim's tolerance for a closed
/// list of anchors (`is_closed`).
fn anchors_closed(a: &[P]) -> bool {
    match (a.first(), a.last()) {
        (Some(start), Some(end)) => {
            (0..2).all(|i| (end[i] - start[i]).abs() <= 1e-8 + 1e-5 * start[i].abs())
        }
        _ => false,
    }
}

/// The smooth handles of a closed cubic spline through `a` (Manim
/// `get_smooth_closed_cubic_bezier_handle_points`). `n` is `a.len() - 1`.
fn smooth_closed_handles(a: &[P], n: usize) -> (Vec<P>, Vec<P>) {
    let mut cp = vec![1.0 / 3.0; n.saturating_sub(1)];
    let mut up = vec![1.0 / 3.0; n.saturating_sub(1)];
    for i in 1..n - 1 {
        cp[i] = 1.0 / (4.0 - cp[i - 1]);
        up[i] = -cp[i] * up[i - 1];
    }
    let cp_last = 1.0 / (3.0 - cp[n - 2]);
    let up_last = cp_last * (1.0 - up[n - 2]);
    let mut q = vec![0.0; n];
    q[n - 1] = up_last;
    for i in (0..n - 1).rev() {
        q[i] = up[i] - cp[i] * q[i + 1];
    }
    let aux: Vec<P> = (0..n).map(|i| a[i].mul(4.0).add(a[i + 1].mul(2.0))).collect();
    let mut dp = vec![[0.0, 0.0]; n];
    dp[0] = aux[0].mul(1.0 / 3.0);
    for i in 1..n - 1 {
        dp[i] = aux[i].sub(dp[i - 1]).mul(cp[i]);
    }
    dp[n - 1] = aux[n - 1].sub(dp[n - 2]).mul(cp_last);
    let mut y = dp.clone();
    for i in (0..n - 1).rev() {
        y[i] = dp[i].sub(y[i + 1].mul(cp[i]));
    }
    let k = 1.0 / (1.0 + q[0] + q[n - 1]);
    let ends = y[0].add(y[n - 1]);
    let h1: Vec<P> = y.iter().enumerate().map(|(i, yi)| yi.sub(ends.mul(k * q[i]))).collect();
    let h2: Vec<P> = (0..n)
        .map(|i| {
            let next = if i + 1 == n { 0 } else { i + 1 };
            a[i + 1].mul(2.0).sub(h1[next])
        })
        .collect();
    (h1, h2)
}

/// The smooth handles of an open cubic spline through `a` (Manim
/// `get_smooth_open_cubic_bezier_handle_points`). `n` is `a.len() - 1`.
fn smooth_open_handles(a: &[P], n: usize) -> (Vec<P>, Vec<P>) {
    let mut cp = vec![0.5; n - 1];
    for i in 1..n - 1 {
        cp[i] = 1.0 / (4.0 - cp[i - 1]);
    }
    let mut dp = vec![[0.0, 0.0]; n];
    dp[0] = a[0].mul(0.5).add(a[1]);
    for i in 1..n - 1 {
        let aux = a[i].mul(4.0).add(a[i + 1].mul(2.0));
        dp[i] = aux.sub(dp[i - 1]).mul(cp[i]);
    }
    dp[n - 1] =
        a[n - 1].mul(8.0).add(a[n]).sub(dp[n - 2].mul(2.0)).mul(1.0 / (7.0 - 2.0 * cp[n - 2]));
    let mut h1 = dp.clone();
    for i in (0..n - 1).rev() {
        h1[i] = dp[i].sub(h1[i + 1].mul(cp[i]));
    }
    let h2: Vec<P> = (0..n)
        .map(|i| {
            if i < n - 1 { a[i + 1].mul(2.0).sub(h1[i + 1]) } else { a[n].add(h1[n - 1]).mul(0.5) }
        })
        .collect();
    (h1, h2)
}

/// The handles of a smooth cubic spline through `anchors`: `[first, second]`, one of each
/// for each curve (Manim `get_smooth_cubic_bezier_handle_points`). A closed list of anchors
/// gives a closed spline.
pub fn smooth_handles(anchors: &[P]) -> (Vec<P>, Vec<P>) {
    let n = anchors.len().saturating_sub(1);
    match (anchors.first(), n) {
        (None, _) | (_, 0) => (vec![], vec![]),
        (Some(&first), 1) => {
            let b = anchors.get(1).copied().unwrap_or(first);
            (vec![first.lerp(b, 1.0 / 3.0)], vec![first.lerp(b, 2.0 / 3.0)])
        }
        (_, _) if anchors_closed(anchors) => smooth_closed_handles(anchors, n),
        (_, _) => smooth_open_handles(anchors, n),
    }
}

/// The subpath through `points` with smooth handles (Manim `set_points_smoothly`: the
/// handles of a cubic spline, open or closed).
pub(crate) fn smooth_subpath(points: &[P]) -> Subpath {
    let a = points;
    let n = a.len().saturating_sub(1);
    let closed = anchors_closed(a);
    let curves: Vec<[P; 3]> = match n {
        0 => vec![],
        _ => {
            let (h1, h2) = smooth_handles(a);
            (0..n).map(|i| [h1[i], h2[i], a[i + 1]]).collect()
        }
    };
    let start = a.first().copied().unwrap_or_default();
    Subpath { start, curves, closed }
}

impl Mob {
    /// Manim `set_points_smoothly(points)`: the node's own path becomes a smooth curve
    /// through `points`; the style stays.
    pub fn set_points_smoothly(&self, points: &[P]) -> Mob {
        self.node_mut().path =
            if points.is_empty() { Path::default() } else { Path::single(smooth_subpath(points)) };
        self.clone()
    }

    /// Manim's `points`: the node's own curves as `[a0, h0, h1, a1]`, one after another. A
    /// closed subpath without curves (from [`Mob::set_points`] of one point) is that point.
    pub fn points(&self) -> Vec<P> {
        let n = self.node();
        n.path
            .subpaths
            .iter()
            .flat_map(|s| {
                if s.curves.is_empty() && s.closed {
                    vec![s.start]
                } else {
                    s.tuples().flatten().collect()
                }
            })
            .collect()
    }

    /// Manim `set_points(points)`: the node's own path from control points, four for each
    /// curve (`[a0, h0, h1, a1]`). A curve that does not start where the last one ended
    /// starts a new subpath; a subpath that ends at its start is closed. The style stays.
    /// One point is a path of that point and no curves (Manim's `VectorizedPoint`). None
    /// when the count is not 1 or a multiple of 4.
    pub fn set_points(&self, points: &[P]) -> Option<Mob> {
        if let [p] = points {
            self.node_mut().path =
                Path::single(Subpath { start: *p, curves: vec![], closed: true });
            return Some(self.clone());
        }
        if !points.len().is_multiple_of(4) {
            return None;
        }
        let mut subpaths: Vec<Subpath> = Vec::new();
        for c in points.chunks(4) {
            match subpaths.last_mut() {
                Some(s) if s.end().sub(c[0]).norm() < 1e-6 => s.curves.push([c[1], c[2], c[3]]),
                _ => subpaths.push(Subpath {
                    start: c[0],
                    curves: vec![[c[1], c[2], c[3]]],
                    closed: false,
                }),
            }
        }
        for s in &mut subpaths {
            s.closed = s.end().sub(s.start).norm() < 1e-6;
        }
        self.node_mut().path = Path { subpaths };
        Some(self.clone())
    }
}

#[cfg(test)]
mod points_tests {
    use crate::shapes::rectangle;

    #[test]
    fn points_round_trip_and_keep_the_style() {
        let a = rectangle(2.0, 1.0).set_stroke(crate::color::YELLOW, 2.0, 0.5);
        let b = crate::shapes::line([0.0, 0.0], [1.0, 1.0]);
        b.set_points(&a.points()).unwrap();
        assert!(b.is_closed() && (b.width() - 2.0).abs() < 1e-9);
        assert_eq!(b.stroke_width(), 4.0);
        assert_eq!(b.set_points(&[[1.0, 2.0]]).unwrap().points(), vec![[1.0, 2.0]]);
        assert!(b.set_points(&[[0.0, 0.0], [1.0, 1.0]]).is_none());
    }
}

/// The options of [`number_line`] (Manim `NumberLine`'s keyword arguments).
#[derive(Clone, Debug)]
pub struct NumberLineOpts {
    /// `[min, max, step]`.
    pub x_range: [f64; 3],
    /// The length of the line; None: `unit_size` per unit.
    pub length: Option<f64>,
    /// Frame units per unit, without `length`.
    pub unit_size: f64,
    /// Draw the ticks.
    pub include_ticks: bool,
    /// Half the height of a tick.
    pub tick_size: f64,
    /// The numbers with longer ticks.
    pub numbers_with_elongated_ticks: Vec<f64>,
    /// How much longer.
    pub longer_tick_multiple: f64,
    /// No tick at 0.
    pub exclude_origin_tick: bool,
    /// The angle of the line.
    pub rotation: f64,
    /// The stroke width of the line and the ticks.
    pub stroke_width: f64,
    /// The colour of the line, ticks and tip.
    pub color: Color,
    /// A tip at the end.
    pub include_tip: bool,
    /// The width of the tip.
    pub tip_width: f64,
    /// The length of the tip.
    pub tip_height: f64,
    /// Numbers at the ticks.
    pub include_numbers: bool,
    /// The size of the numbers.
    pub font_size: f64,
    /// The face of the numbers: the body role unless it names another family or role.
    pub number_face: crate::text::FaceStyle,
    /// Where the numbers are, from the line.
    pub label_direction: P,
    /// The gap between the line and a number.
    pub line_to_number_buff: f64,
    /// Digits after the decimal point of the numbers.
    pub num_decimal_places: usize,
    /// No number at these values.
    pub numbers_to_exclude: Vec<f64>,
    /// Numbers at these values, not at the ticks.
    pub numbers_to_include: Option<Vec<f64>>,
}

/// Manim `NumberLine.get_tick_range`.
pub fn tick_range(o: &NumberLineOpts) -> Vec<f64> {
    let [x_min, mut x_max, step] = o.x_range;
    if !o.include_tip {
        x_max += 1e-6;
    }
    if (x_min < x_max && x_max < 0.0) || (x_max > x_min && x_min > 0.0) {
        return arange(x_min, x_max, step);
    }
    let start = if o.exclude_origin_tick { step } else { 0.0 };
    let mut all: Vec<f64> =
        arange(start, x_min.abs() + 1e-6, step).into_iter().map(|x| -x).collect();
    all.extend(arange(start, x_max, step));
    all.sort_by(f64::total_cmp);
    all.dedup();
    all
}

/// The point of `x` on a line from `start` to `end` for the range `[min, max]`.
fn n2p(start: P, end: P, min: f64, max: f64, x: f64) -> P {
    start.add(end.sub(start).mul((x - min) / (max - min)))
}

/// Manim `NumberLine(x_range, ...)`: the line (its own path, from `min` to `max`), and its
/// children: with `include_tip`, the tip at the end, then the ticks (a group) and the numbers
/// (a group, empty without numbers). As in Manim's `add_tip`, the line stops at the base of
/// the tip, and [`Mob::end`] is the tip point. The line is a [`Kind::Axis`], not an arrow.
pub fn number_line(o: &NumberLineOpts) -> Result<Mob, crate::text::FontError> {
    let [min, max, _] = o.x_range;
    let style =
        Style { stroke: o.color, fill: o.color, stroke_width: o.stroke_width, ..Style::default() };
    let nl = line([min, 0.0], [max, 0.0]).named("NumberLine");
    nl.node_mut().style = style;
    match o.length {
        Some(length) if max > min => nl.scale(length / (max - min)),
        _ => nl.scale(o.unit_size),
    };
    nl.move_to([0.0, 0.0]);
    let (start, end) = (nl.start(), nl.end());
    if o.include_tip && nl.add_tip(o.tip_height, o.tip_width, false) {
        nl.child(0).set_stroke_parts(Some(o.color), Some(o.stroke_width), None);
        nl.node_mut().kind = Kind::Axis;
    }
    let ticks = Mob::group([]);
    if o.include_ticks {
        for x in tick_range(o) {
            let long = o.numbers_with_elongated_ticks.iter().any(|e| (x - e).abs() < 1e-8);
            let size = if long { o.tick_size * o.longer_tick_multiple } else { o.tick_size };
            let tick = line([0.0, -size], [0.0, size]).move_to(n2p(start, end, min, max, x));
            tick.node_mut().style = style;
            ticks.add(&tick);
        }
    }
    nl.add(&ticks);
    let numbers = Mob::group([]);
    nl.add(&numbers);
    let centre = nl.get_center();
    nl.rotate_about(o.rotation, centre);
    if o.include_numbers || o.numbers_to_include.is_some() {
        let (start, end) = (nl.start(), nl.end());
        let xs = o.numbers_to_include.clone().unwrap_or_else(|| tick_range(o));
        for x in xs {
            if o.numbers_to_exclude.contains(&x) {
                continue;
            }
            let number = Number {
                value: x,
                num_decimal_places: o.num_decimal_places,
                include_sign: false,
                group_with_commas: true,
                unit: None,
                edge_to_fix: [-1.0, 0.0],
            };
            let label = decimal_number(number, o.font_size, o.color, &o.number_face)?;
            label.next_to_point(
                n2p(start, end, min, max, x),
                o.label_direction,
                o.line_to_number_buff,
            );
            if x < 0.0 && o.label_direction[0] == 0.0 {
                let minus = label.children().first().map_or(0.0, Mob::width);
                label.shift([-minus / 2.0, 0.0]);
            }
            numbers.add(&label);
        }
    }
    Ok(nl)
}

#[cfg(test)]
pub(crate) mod tests {
    use super::*;
    use crate::color::WHITE;

    pub(crate) fn opts() -> NumberLineOpts {
        NumberLineOpts {
            x_range: [-7.0, 7.0, 1.0],
            length: None,
            unit_size: 1.0,
            include_ticks: true,
            tick_size: 0.1,
            numbers_with_elongated_ticks: vec![],
            longer_tick_multiple: 2.0,
            exclude_origin_tick: false,
            rotation: 0.0,
            stroke_width: 2.0,
            color: WHITE,
            include_tip: false,
            tip_width: 0.35,
            tip_height: 0.35,
            include_numbers: false,
            font_size: 36.0,
            number_face: Default::default(),
            label_direction: [0.0, -1.0],
            line_to_number_buff: 0.25,
            num_decimal_places: 0,
            numbers_to_exclude: vec![],
            numbers_to_include: None,
        }
    }

    #[test]
    fn ticks_as_manim() {
        let o = opts();
        assert_eq!(tick_range(&o).len(), 15);
        let o = NumberLineOpts { x_range: [2.0, 5.0, 1.0], ..opts() };
        assert_eq!(tick_range(&o), vec![2.0, 3.0, 4.0, 5.0]);
        let o = NumberLineOpts { exclude_origin_tick: true, include_tip: true, ..opts() };
        assert!(!tick_range(&o).contains(&0.0) && !tick_range(&o).contains(&7.0));
    }

    #[test]
    fn length_and_numbers() {
        let o = NumberLineOpts {
            x_range: [0.0, 10.0, 2.0],
            length: Some(5.0),
            include_numbers: true,
            ..opts()
        };
        let nl = number_line(&o).expect("the house font");
        assert!((nl.start()[0] + 2.5).abs() < 1e-9 && (nl.end()[0] - 2.5).abs() < 1e-9);
        assert_eq!(nl.child(0).children().len(), 6);
        assert_eq!(nl.child(1).children().len(), 6);
        assert!(nl.child(1).child(0).top() < 0.0);
    }

    #[test]
    fn the_line_stops_at_the_base_of_the_tip() {
        // aula#285: the x axis of Manim CE's `Axes(x_range=[-2, 2, 1])`.
        let o = NumberLineOpts {
            x_range: [-2.0, 2.0, 1.0],
            length: Some(12.0),
            exclude_origin_tick: true,
            include_tip: true,
            ..opts()
        };
        let nl = number_line(&o).expect("the house font");
        let close = |a: P, b: P| (a[0] - b[0]).abs() < 1e-9 && (a[1] - b[1]).abs() < 1e-9;
        let points = nl.points();
        assert_eq!(points.len(), 4);
        assert!(close(points[0], [-6.0, 0.0]) && close(points[3], [5.65, 0.0]));
        assert!(close(nl.end(), [6.0, 0.0]));
        let family = nl.family();
        assert_eq!(family.len(), 7);
        let tip = &family[1];
        assert_eq!(tip.class_name(), "ArrowTriangleFilledTip");
        assert_eq!(tip.stroke_width(), 2.0);
        assert!((tip.left() - 5.65).abs() < 1e-9 && (tip.right() - 6.0).abs() < 1e-9);
        assert!((tip.top() - 0.175).abs() < 1e-9 && (tip.bottom() + 0.175).abs() < 1e-9);
        let ticks: Vec<P> = nl.child(1).children().iter().map(Mob::get_center).collect();
        assert_eq!(ticks.len(), 3);
        assert!(ticks.iter().zip([-6.0, -3.0, 3.0]).all(|(t, x)| close(*t, [x, 0.0])));
    }

    #[test]
    fn smooth_curve_passes_through_the_points() {
        let pts: Vec<P> = (0..5).map(|i| [i as f64, (i as f64).powi(2)]).collect();
        let c = line([0.0, 0.0], [1.0, 0.0]).set_points_smoothly(&pts);
        let tuples = c.bezier_tuples();
        assert_eq!(tuples.len(), 4);
        for (i, t) in tuples.iter().enumerate() {
            assert_eq!(t[3], pts[i + 1]);
        }
    }

    #[test]
    fn closed_smooth_curve_keeps_the_loop() {
        let pts: Vec<P> = vec![[0.0, 0.0], [1.0, 1.0], [2.0, 0.0], [0.0, 0.0]];
        let c = line([0.0, 0.0], [1.0, 0.0]).set_points_smoothly(&pts);
        let tuples = c.bezier_tuples();
        assert_eq!(tuples.len(), 3);
        assert!(c.is_closed());
        assert_eq!(tuples[0][0], pts[0]);
        assert_eq!(tuples[2][3], pts[0]);
        let (h1, h2) = smooth_handles(&pts);
        assert_eq!(h1.len(), 3);
        assert_eq!(h2.len(), 3);
        // Closed handles differ from the open rule on the same first three points.
        let open = smooth_handles(&pts[..3]);
        assert_ne!(h1[0], open.0[0]);
    }
}
