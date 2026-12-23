//! Manim CE's graphing mobjects that aula has: `NumberLine`; the points of a node
//! (`set_points`, `set_points_smoothly`, which `Axes.plot` uses). `Axes` is two number
//! lines (the TypeScript layer builds it).

use std::f64::consts::TAU;

use crate::ORIGIN;
use crate::color::Color;
use crate::geometry::{P, Vec2Ext};
use crate::mobject::{Mob, Style};
use crate::numbers::{Number, decimal_number};
use crate::path::{Path, Subpath};
use crate::shapes::line;

/// NumPy's `arange(start, stop, step)`: `start + i * step` while below `stop` (above it for a
/// negative step).
pub fn arange(start: f64, stop: f64, step: f64) -> Vec<f64> {
    let n = if step > 0.0 {
        ((stop - start) / step).ceil()
    } else if step < 0.0 {
        ((start - stop) / -step).ceil()
    } else {
        0.0
    };
    let n = if n.is_nan() { 0.0 } else { n.max(0.0) } as usize;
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
        let a = rectangle(2.0, 1.0).set_stroke(crate::color::PURE_YELLOW, 2.0, 0.5);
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
/// the tip, and [`Mob::end`] is the tip point. The line is a
/// [`Kind::Axis`](crate::mobject::Kind::Axis), not an arrow.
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

/// `count` points from `start` to `stop`, evenly spaced (Manim's `np.linspace`).
pub fn evenly_spaced(start: f64, stop: f64, count: f64) -> Vec<f64> {
    let denominator = (count - 1.0).max(1.0);
    let n = if count.is_finite() && count > 0.0 { count.trunc() as usize } else { 0 };
    (0..n).map(|i| start + ((stop - start) * i as f64) / denominator).collect()
}

/// JavaScript's `Math.round`: halves round towards positive infinity.
fn js_round(x: f64) -> f64 {
    (x + 0.5).floor()
}

/// The line through `start` and `end` up to `point`: the point of that line nearest to `point`
/// (Manim's projection in `CoordinateSystem.get_line_from_axis_to_point`).
pub fn axis_to_point(start: P, end: P, point: P) -> P {
    let v = end.sub(start);
    let t =
        ((point[0] - start[0]) * v[0] + (point[1] - start[1]) * v[1]) / (v[0] * v[0] + v[1] * v[1]);
    start.add(v.mul(t))
}

/// The value of a point on a number line (Manim `NumberLine.point_to_number`): the projection
/// of `point` on the line from `start` to `end`, mapped from `min..max`.
pub fn point_to_number(start: P, end: P, point: P, min: f64, max: f64) -> f64 {
    let v = end.sub(start);
    let d = point.sub(start);
    let proportion = (d[0] * v[0] + d[1] * v[1]) / (v[0] * v[0] + v[1] * v[1]);
    min + proportion * (max - min)
}

/// Why [`input_to_graph_point`] failed.
pub enum GraphPointError {
    /// A JavaScript callback threw or returned no number.
    Threw,
    /// `x` is not in the range of the graph.
    NotInRange(f64),
}

/// The point of `graph` at `x` (Manim `CoordinateSystem.input_to_graph_point`), by bisection of
/// the path's proportion: `x_at` gives the x coordinate (of the coordinates of the axes) at a
/// proportion, and `point_x` gives it at a point.
pub fn input_to_graph_point(
    graph: &Mob,
    x: f64,
    mut x_at: impl FnMut(f64) -> Option<f64>,
    mut point_x: impl FnMut(P) -> Option<f64>,
) -> Result<P, GraphPointError> {
    let mut x_at_fn = |a: f64| x_at(a).ok_or(GraphPointError::Threw);
    let x1 = x_at_fn(1.0)?;
    let x0 = x_at_fn(0.0)?;
    let increasing = x1 >= x0;
    let (mut lo, mut hi) = (0.0, 1.0);
    for _ in 0..60 {
        let mid = (lo + hi) / 2.0;
        if (x_at_fn(mid)? < x) == increasing {
            lo = mid;
        } else {
            hi = mid;
        }
    }
    let p = graph.point_from_proportion((lo + hi) / 2.0);
    let px = point_x(p).ok_or(GraphPointError::Threw)?;
    if (px - x).abs() > 1e-3 {
        return Err(GraphPointError::NotInRange(x));
    }
    Ok(p)
}

/// The grid of `implicit_curves`: its `side`, and its sample points in the order
/// `values[i * (side + 1) + j]` (column `i`, row `j`).
pub fn implicit_grid(
    min_depth: f64,
    max_quads: f64,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
) -> (usize, Vec<P>) {
    let depth = if min_depth.is_nan() { f64::NAN } else { min_depth.max(1.0) };
    let side = (2f64.powf(depth)).max(js_round(max_quads.sqrt()));
    let side = if side.is_finite() && side > 0.0 { side as usize } else { 0 };
    let n = side as f64;
    let mut points = Vec::with_capacity((side + 1) * (side + 1));
    for i in 0..=side {
        let x = x0 + ((x1 - x0) * i as f64) / n;
        for j in 0..=side {
            let y = y0 + ((y1 - y0) * j as f64) / n;
            points.push([x, y]);
        }
    }
    (side, points)
}

/// The antiderivative of `f` through `y_intercept` at 0 (Manim
/// `CoordinateSystem.plot_antiderivative_graph`), with the trapezoid rule on `samples` points.
/// `f` is the author's function; None when a callback failed.
pub fn antiderivative(
    x: f64,
    y_intercept: f64,
    samples: usize,
    mut f: impl FnMut(f64) -> Option<f64>,
) -> Option<f64> {
    let last = samples as f64 - 1.0;
    let mut sum = 0.0;
    for i in 1..samples {
        let a = x * (i as f64 - 1.0) / last;
        let b = x * i as f64 / last;
        let (fa, fb) = (f(a)?, f(b)?);
        sum += ((fa + fb) / 2.0) * (b - a);
    }
    Some(sum + y_intercept)
}

/// One rectangle of a Riemann sum: the two points of its base and the point of the graph.
pub struct RiemannRectangle {
    /// The left point of the base.
    pub left: P,
    /// The right point of the base.
    pub right: P,
    /// The point of the graph.
    pub graph: P,
    /// True when the rectangle is below the base: the colour is inverted.
    pub invert: bool,
}

/// How the base rectangle of a Riemann sum is sampled.
pub enum RiemannSampleType {
    /// At the left of each strip.
    Left,
    /// At the right of each strip.
    Right,
    /// At the middle of each strip.
    Center,
}

/// The sample positions of a Riemann sum: the left edge of each strip, the point sampled and
/// the right edge.
pub fn riemann_sample_positions(
    (start, stop): (f64, f64),
    dx: f64,
    sample: RiemannSampleType,
    width_scale_factor: f64,
) -> (Vec<f64>, Vec<f64>, Vec<f64>) {
    let xs = arange(start, stop, dx);
    let offset = match sample {
        RiemannSampleType::Left => 0.0,
        RiemannSampleType::Right => dx,
        RiemannSampleType::Center => dx / 2.0,
    };
    let samples: Vec<f64> = xs.iter().map(|&x| x + offset).collect();
    let rights: Vec<f64> = xs.iter().map(|&x| x + width_scale_factor * dx).collect();
    (xs, samples, rights)
}

/// Rounds a colour to its hex form, as the TypeScript engine calls do.
fn rounded_color(c: Color) -> Color {
    Color::parse(&c.to_hex()).unwrap_or(c)
}

/// Rectangles under a graph (Manim `CoordinateSystem.get_riemann_rectangles`), as a group.
pub fn riemann_rectangles(
    rects: &[RiemannRectangle],
    colors: &[Color],
    stroke_color: Color,
    stroke_width: f64,
    fill_opacity: f64,
    blend: bool,
) -> Result<Mob, String> {
    let gradient = crate::color::gradient(colors, rects.len())?;
    let mut out = Vec::with_capacity(rects.len());
    for (i, cell) in rects.iter().enumerate() {
        let xs = [cell.left[0], cell.right[0], cell.graph[0]];
        let ys = [cell.left[1], cell.right[1], cell.graph[1]];
        let left = xs.iter().copied().fold(f64::INFINITY, f64::min);
        let right = xs.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let bottom = ys.iter().copied().fold(f64::INFINITY, f64::min);
        let top = ys.iter().copied().fold(f64::NEG_INFINITY, f64::max);
        let width = (right - left).max(1e-9);
        let height = (top - bottom).max(1e-9);
        let rect = crate::shapes::rectangle(width, height)
            .move_to([(left + right) / 2.0, (bottom + top) / 2.0]);
        let base = gradient.get(i).copied().unwrap_or(crate::color::WHITE);
        let mut c = rounded_color(base);
        if cell.invert {
            c = rounded_color(Color { r: 1.0 - c.r, g: 1.0 - c.g, b: 1.0 - c.b });
        }
        let stroke = if blend { c } else { stroke_color };
        rect.set_fill(c, fill_opacity);
        rect.set_stroke_parts(Some(stroke), Some(stroke_width), None);
        out.push(rect);
    }
    Ok(Mob::group(out))
}

/// Colours the curves of `graph` by value (Manim's `colorscale` of `plot`): each curve becomes
/// a child in the colour of its sample, and the graph's own stroke is hidden. `colors` is the
/// palette, `pivots` the value of each colour (None: spread evenly over `axis_range`), and
/// `values` the value of each curve.
pub fn color_scale_graph(
    graph: &Mob,
    colors: &[Color],
    pivots: Option<&[f64]>,
    axis_range: (f64, f64),
    values: &[f64],
    fallback: f64,
) {
    let denominator = (colors.len() as f64 - 1.0).max(1.0);
    let default_pivots: Vec<f64> = (0..colors.len())
        .map(|i| axis_range.0 + ((axis_range.1 - axis_range.0) * i as f64) / denominator)
        .collect();
    let pivs: &[f64] = match pivots {
        Some(p) => p,
        None => &default_pivots,
    };
    let first = pivs.first().copied().unwrap_or(0.0);
    let color_at = |v: f64| -> Color {
        if v <= first {
            return rounded_color(colors.first().copied().unwrap_or(crate::color::WHITE));
        }
        match pivs.iter().position(|&p| p > v) {
            None => rounded_color(colors.last().copied().unwrap_or(crate::color::WHITE)),
            Some(i) => {
                let p0 = pivs.get(i.saturating_sub(1)).copied().unwrap_or(first);
                let p1 = pivs.get(i).copied().unwrap_or(first);
                let a = colors.get(i.saturating_sub(1)).copied().unwrap_or(crate::color::WHITE);
                let b = colors.get(i).copied().unwrap_or(crate::color::WHITE);
                rounded_color(a.lerp(b, ((v - p0) / (p1 - p0)).min(1.0)))
            }
        }
    };
    let points = graph.points();
    let width = graph.stroke_width();
    for (k, chunk) in points.chunks(4).enumerate() {
        if chunk.len() < 4 {
            break;
        }
        let value = values.get(k).copied().unwrap_or(fallback);
        let piece = crate::shapes::polyline(&[[0.0, 0.0], [0.0, 0.0]]);
        let _ = piece.set_points(chunk);
        piece.set_stroke_parts(Some(color_at(value)), Some(width), None);
        graph.add(&piece);
    }
    graph.set_stroke_parts(None, None, Some(0.0));
    for child in graph.children() {
        child.set_stroke_parts(None, None, Some(1.0));
    }
}

/// JavaScript's `Math.sign`.
fn js_sign(x: f64) -> f64 {
    if x.is_nan() {
        f64::NAN
    } else if x > 0.0 {
        1.0
    } else if x < 0.0 {
        -1.0
    } else {
        0.0
    }
}

/// The options of [`secant_slope_group`].
pub struct SecantSettings {
    /// The colour of the horizontal line.
    pub dx_line_color: Color,
    /// The colour of the vertical line.
    pub dy_line_color: Color,
    /// Draw the secant line.
    pub include_secant_line: bool,
    /// The colour of the secant line.
    pub secant_line_color: Color,
    /// The length of the secant line.
    pub secant_line_length: f64,
}

/// The lines and labels of a secant (Manim `CoordinateSystem.get_secant_slope_group`).
pub fn secant_slope_group(
    p1: P,
    p2: P,
    dx: f64,
    dx_label: Option<&Mob>,
    dy_label: Option<&Mob>,
    s: &SecantSettings,
) -> Mob {
    let corner = [p2[0], p1[1]];
    let dx_line = line(p1, corner).set_color(s.dx_line_color);
    let df_line = line(corner, p2).set_color(s.dy_line_color);
    let group = Mob::group([dx_line.clone(), df_line.clone()]);
    let labels: Vec<Mob> = [dx_label, dy_label].into_iter().flatten().cloned().collect();
    if !labels.is_empty() {
        let all = Mob::group(labels);
        let width = 0.8 * dx_line.width();
        if all.width() > width {
            all.scale_to_fit_width(width);
        }
        let height = 0.8 * df_line.height();
        if all.height() > height {
            all.scale_to_fit_height(height);
        }
    }
    let sign = js_sign(dx);
    if let Some(mob) = dx_label {
        let buff = mob.height() / 2.0;
        mob.next_to(&dx_line, [0.0, -sign], buff).set_color(s.dx_line_color);
        group.add(mob);
    }
    if let Some(mob) = dy_label {
        let buff = mob.height() / 2.0;
        mob.next_to(&df_line, [sign, 0.0], buff).set_color(s.dy_line_color);
        group.add(mob);
    }
    if s.include_secant_line {
        let secant = line(p1, p2).set_color(s.secant_line_color);
        let scalar = s.secant_line_length / p2.sub(p1).norm();
        group.add(&secant.scale(scalar));
    }
    group
}

/// The shifts of the lines of a plane parallel to an axis, and whether each is a bright line
/// (Manim `_get_lines_parallel_to_axis`). `unit` is one unit of the across axis.
pub fn parallel_line_shifts(
    (x_min, x_max): (f64, f64),
    freq: f64,
    ratio: f64,
    unit: P,
) -> Vec<(P, bool)> {
    let r = if ratio == 0.0 { 1.0 } else { ratio };
    let step = freq / r;
    let ranges = [
        vec![0.0],
        arange(step, (x_max - x_min).min(x_max), step),
        arange(-step, (x_min - x_max).max(x_min), -step),
    ];
    let mut out = Vec::new();
    for inputs in ranges {
        for (k, x) in inputs.into_iter().enumerate() {
            let bright = ((k + 1) as f64 % r) == 0.0;
            out.push((unit.mul(x), bright));
        }
    }
    out
}

/// The fraction nearest to `x` with a denominator up to `max` (Python's `limit_denominator`).
pub fn fraction(x: f64, max: u32) -> (f64, f64) {
    let mut best = (js_round(x), 1.0);
    for d in 1..=max {
        let d = d as f64;
        let n = js_round(x * d);
        if (n / d - x).abs() < (best.0 / best.1 - x).abs() - 1e-12 {
            best = (n, d);
        }
    }
    fn gcd(a: f64, b: f64) -> f64 {
        if b == 0.0 { a.abs() } else { gcd(b, a % b) }
    }
    let k = gcd(best.0, best.1);
    let k = if k == 0.0 || k.is_nan() { 1.0 } else { k };
    (best.0 / k, best.1 / k)
}

/// One azimuth label of a polar plane: its turn, its point on the circle and the scaled value
/// of its text.
pub struct PolarLabel {
    /// The turn (0 to 1).
    pub turn: f64,
    /// The point on the circle.
    pub point: P,
    /// The turn scaled for the text: degrees, gradians or plain turns.
    pub value: f64,
}

/// The positions and values of the azimuth labels of a polar plane.
pub fn polar_label_specs(
    a_values: Option<&[f64]>,
    azimuth_step: f64,
    clockwise: bool,
    azimuth_offset: f64,
    radius: f64,
    value_scale: f64,
) -> Vec<PolarLabel> {
    let turns = match a_values {
        Some(v) => v.to_vec(),
        None => arange(0.0, 1.0, 1.0 / azimuth_step),
    };
    let d = if clockwise { -1.0 } else { 1.0 };
    turns
        .into_iter()
        .map(|turn| {
            let angle = d * turn * TAU + azimuth_offset;
            PolarLabel {
                turn,
                point: [radius * angle.cos(), radius * angle.sin()],
                value: turn * value_scale,
            }
        })
        .collect()
}

/// The stroke options of a graph line: a line, a ray or a circle of a plane.
pub struct LineStyle {
    /// The stroke colour; None keeps the colour of the line.
    pub stroke_color: Option<Color>,
    /// The stroke width; None keeps the width of the line.
    pub stroke_width: Option<f64>,
    /// The stroke opacity; None keeps the opacity of the line.
    pub stroke_opacity: Option<f64>,
}

impl LineStyle {
    fn apply(&self, mob: &Mob) {
        mob.set_stroke_parts(self.stroke_color, self.stroke_width, self.stroke_opacity);
    }
}

/// The options of [`polar_plane`].
pub struct PolarPlaneSettings {
    /// The largest radius of the grid.
    pub radius_max: f64,
    /// The distance between circles.
    pub radius_step: f64,
    /// The number of rays in a turn.
    pub azimuth_step: f64,
    /// The angle of the first ray.
    pub azimuth_offset: f64,
    /// Zero draws every line; the ratio makes each `ratio`th line faded.
    pub faded_line_ratio: f64,
    /// Frame units for one unit of the axes.
    pub unit_size: f64,
    /// The end of the x axis, where the rays end.
    pub x_axis_end: P,
    /// The style of the bright lines (rays and circles).
    pub background_line_style: LineStyle,
    /// The style of the faded lines.
    pub faded_line_style: LineStyle,
}

/// The circles and rays of a polar plane (Manim `PolarPlane`): its group, whose children are
/// the faded lines, the background lines and the two axes.
pub fn polar_plane(x_axis: &Mob, y_axis: &Mob, s: &PolarPlaneSettings) -> Mob {
    let r = if s.faded_line_ratio == 0.0 { 1.0 } else { s.faded_line_ratio };
    let rstep = s.radius_step / r;
    let astep = TAU / s.azimuth_step / r;
    let mut bright_circles = Vec::new();
    let mut faded_circles = Vec::new();
    for (k, radius) in arange(0.0, s.radius_max + rstep, rstep).into_iter().enumerate() {
        let c = crate::shapes::circle((radius * s.unit_size).max(1e-6));
        if (k as f64 % r) == 0.0 {
            bright_circles.push(c);
        } else {
            faded_circles.push(c);
        }
    }
    let ray = line(ORIGIN, s.x_axis_end);
    let mut bright_rays = Vec::new();
    let mut faded_rays = Vec::new();
    for (k, a) in arange(0.0, TAU, astep).into_iter().enumerate() {
        let l = ray.copy().rotate_about(a + s.azimuth_offset, ORIGIN);
        if (k as f64 % r) == 0.0 {
            bright_rays.push(l);
        } else {
            faded_rays.push(l);
        }
    }
    let mut background_lines = bright_rays;
    background_lines.extend(bright_circles);
    let mut faded_lines = faded_rays;
    faded_lines.extend(faded_circles);
    let background = Mob::group(background_lines);
    let faded = Mob::group(faded_lines);
    s.background_line_style.apply(&background);
    s.faded_line_style.apply(&faded);
    Mob::group([faded, background, x_axis.clone(), y_axis.clone()])
}

/// The ranges and lengths of a bar chart (Manim `BarChart`).
pub struct BarChartLayout {
    /// The x range of the axes.
    pub x_range: [f64; 3],
    /// The y range of the axes.
    pub y_range: [f64; 3],
    /// The length of the x axis.
    pub x_length: f64,
    /// The length of the y axis.
    pub y_length: f64,
}

fn js_min(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a < b {
        a
    } else {
        b
    }
}

fn js_max(a: f64, b: f64) -> f64 {
    if a.is_nan() || b.is_nan() {
        f64::NAN
    } else if a > b {
        a
    } else {
        b
    }
}

/// The ranges and lengths of a bar chart from its values and options (Manim `BarChart`).
pub fn bar_chart_layout(
    values: &[f64],
    y_length: Option<f64>,
    y_range: Option<&[f64]>,
    x_length: Option<f64>,
) -> Result<BarChartLayout, String> {
    if values.is_empty() {
        return Err("values is empty".into());
    }
    let y_length = y_length.unwrap_or(crate::FRAME_HEIGHT - 4.0);
    let max = values.iter().copied().fold(f64::NEG_INFINITY, js_max);
    let step = js_round((max / y_length) * 100.0) / 100.0;
    let step = if step == 0.0 || step.is_nan() { 1.0 } else { step };
    let y_range = match y_range {
        None => [values.iter().copied().fold(0.0, js_min), js_max(0.0, max), step],
        Some(r) if r.len() == 2 => [r[0], r[1], step],
        Some(r) => [
            r.first().copied().unwrap_or(f64::NAN),
            r.get(1).copied().unwrap_or(f64::NAN),
            r.get(2).copied().unwrap_or(1.0),
        ],
    };
    let x_length = x_length.unwrap_or_else(|| (values.len() as f64).min(crate::FRAME_WIDTH - 2.0));
    Ok(BarChartLayout { x_range: [0.0, values.len() as f64, 1.0], y_range, x_length, y_length })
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
