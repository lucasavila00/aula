//! The boolean operations of Manim CE 0.22.1 (`Union`, `Intersection`, `Difference`,
//! `Exclusion`), with Manim's points in Manim's order.
//!
//! Manim gives each shape to skia-pathops 0.9.2 and reads the result back:
//!
//! 1. `_convert_vmobject_to_skia_path`: each subpath is a `moveTo`, one `cubicTo` for each
//!    curve, and a `close` when its ends are equal. Skia keeps the points as `f32`.
//! 2. Skia's `Op` (or `Simplify` for `Union`): [`valo_pathops`], a line-for-line port of Skia.
//! 3. skia-pathops' `winding_from_even_odd`: the contours sorted by area, the largest first,
//!    and turned so that the outer ones go counter-clockwise.
//! 4. skia-pathops' `restore_starting_points`: a contour that passes through the start of an
//!    input contour starts there.
//! 5. `_convert_skia_path_to_vmobject`: `moveTo` starts a subpath, `lineTo` is a straight
//!    cubic, and `close` is a straight cubic back to the start, of length zero when the
//!    contour already ends there.

use valo_pathops::{SkPath, SkPathBuilder, SkPathFillType, SkPathOp, SkPathVerb, SkPoint};

use crate::geometry::P;

/// One of Manim's boolean operations.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum BoolOp {
    /// `Union`: Skia's `Simplify` of all the shapes drawn together.
    Union,
    /// `Intersection`: `Op` intersect, from the first shape on.
    Intersection,
    /// `Difference`: the first shape without the second.
    Difference,
    /// `Exclusion`: `Op` xor.
    Exclusion,
}

/// A path as skia-pathops sees it: Skia's verbs and points.
#[derive(Clone, Debug, Default)]
struct Raw {
    verbs: Vec<SkPathVerb>,
    pts: Vec<SkPoint>,
    fill: SkPathFillType,
}

fn pts_in_verb(v: SkPathVerb) -> usize {
    match v {
        SkPathVerb::Move | SkPathVerb::Line => 1,
        SkPathVerb::Quad | SkPathVerb::Conic => 2,
        SkPathVerb::Cubic => 3,
        _ => 0,
    }
}

impl Raw {
    fn from_path(p: &SkPath) -> Raw {
        Raw { verbs: p.verbs().to_vec(), pts: p.points().to_vec(), fill: p.fill_type() }
    }
    fn is_empty(&self) -> bool {
        self.verbs.is_empty()
    }
    fn last_move(&self) -> Option<SkPoint> {
        let mut at = 0;
        let mut last = None;
        for &v in &self.verbs {
            if v == SkPathVerb::Move {
                last = self.pts.get(at).copied();
            }
            at += pts_in_verb(v);
        }
        last
    }
    // SkPathBuilder's rules: a move replaces a move just before it; a curve after a close
    // starts at the last move.
    fn ensure_move(&mut self) {
        match self.verbs.last() {
            None => self.move_to(SkPoint::new(0.0, 0.0)),
            Some(SkPathVerb::Close) => {
                let p = self.last_move().unwrap_or(SkPoint::new(0.0, 0.0));
                self.move_to(p);
            }
            _ => {}
        }
    }
    fn move_to(&mut self, p: SkPoint) {
        if self.verbs.last() == Some(&SkPathVerb::Move) {
            if let Some(last) = self.pts.last_mut() {
                *last = p;
            }
        } else {
            self.verbs.push(SkPathVerb::Move);
            self.pts.push(p);
        }
    }
    fn line_to(&mut self, p: SkPoint) {
        self.ensure_move();
        self.verbs.push(SkPathVerb::Line);
        self.pts.push(p);
    }
    fn quad_to(&mut self, a: SkPoint, b: SkPoint) {
        self.ensure_move();
        self.verbs.push(SkPathVerb::Quad);
        self.pts.extend([a, b]);
    }
    fn cubic_to(&mut self, a: SkPoint, b: SkPoint, c: SkPoint) {
        self.ensure_move();
        self.verbs.push(SkPathVerb::Cubic);
        self.pts.extend([a, b, c]);
    }
    fn close(&mut self) {
        if let Some(&last) = self.verbs.last()
            && last != SkPathVerb::Close
        {
            self.ensure_move();
            self.verbs.push(SkPathVerb::Close);
        }
    }
    fn add(&mut self, other: &Raw) {
        self.verbs.extend_from_slice(&other.verbs);
        self.pts.extend_from_slice(&other.pts);
    }
    fn to_path(&self) -> SkPath {
        let mut b = SkPathBuilder::with_fill_type(self.fill);
        let mut at = 0;
        for &v in &self.verbs {
            let p = &self.pts[at..at + pts_in_verb(v)];
            match v {
                SkPathVerb::Move => {
                    b.move_to(p[0]);
                }
                SkPathVerb::Line => {
                    b.line_to(p[0]);
                }
                SkPathVerb::Quad => {
                    b.quad_to(p[0], p[1]);
                }
                SkPathVerb::Cubic => {
                    b.cubic_to(p[0], p[1], p[2]);
                }
                SkPathVerb::Close => {
                    b.close();
                }
                _ => {}
            }
            at += pts_in_verb(v);
        }
        b.detach()
    }
    /// skia-pathops' `Path.contours`: one path for each contour.
    fn contours(&self) -> Vec<Raw> {
        let mut out = Vec::new();
        let mut temp = Raw { fill: self.fill, ..Raw::default() };
        let mut at = 0;
        for &v in &self.verbs {
            let p = &self.pts[at..at + pts_in_verb(v)];
            match v {
                SkPathVerb::Move => {
                    if !temp.is_empty() {
                        out.push(std::mem::replace(
                            &mut temp,
                            Raw { fill: self.fill, ..Raw::default() },
                        ));
                    }
                    temp.move_to(p[0]);
                }
                SkPathVerb::Line => temp.line_to(p[0]),
                SkPathVerb::Quad => temp.quad_to(p[0], p[1]),
                SkPathVerb::Cubic => temp.cubic_to(p[0], p[1], p[2]),
                SkPathVerb::Close => {
                    temp.close();
                    out.push(std::mem::replace(
                        &mut temp,
                        Raw { fill: self.fill, ..Raw::default() },
                    ));
                }
                _ => {}
            }
            at += pts_in_verb(v);
        }
        if !temp.is_empty() {
            out.push(temp);
        }
        out
    }
    /// skia-pathops' `firstPoints`: the point of each move.
    fn first_points(&self) -> Vec<SkPoint> {
        let mut out = Vec::new();
        let mut at = 0;
        for &v in &self.verbs {
            if v == SkPathVerb::Move {
                out.push(self.pts[at]);
            }
            at += pts_in_verb(v);
        }
        out
    }
}

/// skia-pathops' `reverse_contour`.
fn reverse_contour(path: &mut Raw) {
    let Some(&last_pt) = path.pts.last() else { return };
    let mut temp = Raw { fill: path.fill, ..Raw::default() };
    temp.move_to(last_pt);
    let mut vi = path.verbs.len() - 1;
    let mut pi = path.pts.len() - 1;
    let mut closed = false;
    while vi > 0 {
        let v = path.verbs[vi];
        vi -= 1;
        pi -= pts_in_verb(v);
        let p = &path.pts;
        match v {
            SkPathVerb::Move => break,
            SkPathVerb::Line => temp.line_to(p[pi]),
            SkPathVerb::Quad => temp.quad_to(p[pi + 1], p[pi]),
            SkPathVerb::Cubic => temp.cubic_to(p[pi + 2], p[pi + 1], p[pi]),
            SkPathVerb::Close => closed = true,
            _ => {}
        }
    }
    if closed {
        temp.close();
    }
    *path = temp;
}

/// skia-pathops' `get_path_area` (from fontTools' AreaPen): positive counter-clockwise.
fn path_area(path: &Raw) -> f64 {
    let mut value = 0.0f64;
    let zero = SkPoint::new(0.0, 0.0);
    let (mut p0, mut start) = (zero, zero);
    let mut need_close = false;
    let mut at = 0;
    let f = |p: SkPoint| (p.x as f64, p.y as f64);
    for &v in &path.verbs {
        let p = &path.pts[at..at + pts_in_verb(v)];
        match v {
            SkPathVerb::Move => {
                if need_close {
                    let ((x0, y0), (x1, y1)) = (f(p0), f(start));
                    value -= (x1 - x0) * (y1 + y0) * 0.5;
                }
                p0 = p[0];
                start = p[0];
                need_close = true;
            }
            SkPathVerb::Line => {
                let ((x0, y0), (x1, y1)) = (f(p0), f(p[0]));
                value -= (x1 - x0) * (y1 + y0) * 0.5;
                p0 = p[0];
            }
            SkPathVerb::Quad => {
                let (x0, y0) = f(p0);
                let (x1, y1) = (p[0].x as f64 - x0, p[0].y as f64 - y0);
                let (x2, y2) = (p[1].x as f64 - x0, p[1].y as f64 - y0);
                value -= (x2 * y1 - x1 * y2) / 3.0;
                value -= (p[1].x as f64 - x0) * (p[1].y as f64 + y0) * 0.5;
                p0 = p[1];
            }
            SkPathVerb::Cubic => {
                let (x0, y0) = f(p0);
                let (x1, y1) = (p[0].x as f64 - x0, p[0].y as f64 - y0);
                let (x2, y2) = (p[1].x as f64 - x0, p[1].y as f64 - y0);
                let (x3, y3) = (p[2].x as f64 - x0, p[2].y as f64 - y0);
                value -= (x1 * (-y2 - y3) + x2 * (y1 - 2.0 * y3) + x3 * (y1 + 2.0 * y2)) * 0.15;
                value -= (p[2].x as f64 - x0) * (p[2].y as f64 + y0) * 0.5;
                p0 = p[2];
            }
            SkPathVerb::Close => {
                let ((x0, y0), (x1, y1)) = (f(p0), f(start));
                value -= (x1 - x0) * (y1 + y0) * 0.5;
                p0 = zero;
                start = zero;
                need_close = false;
            }
            _ => {}
        }
        at += pts_in_verb(v);
    }
    if need_close {
        let ((x0, y0), (x1, y1)) = (f(p0), f(start));
        value -= (x1 - x0) * (y1 + y0) * 0.5;
    }
    value
}

/// The curves of a path as Skia's `SkPath::Iter(path, forceClose = true)` gives them: each
/// contour ends with a line back to its start.
fn closed_curves(path: &Raw) -> Vec<Vec<SkPoint>> {
    let mut out = Vec::new();
    let (mut start, mut last) = (SkPoint::new(0.0, 0.0), SkPoint::new(0.0, 0.0));
    let mut open = false;
    let mut at = 0;
    let close = |out: &mut Vec<Vec<SkPoint>>, last: SkPoint, start: SkPoint| {
        if last != start {
            out.push(vec![last, start]);
        }
    };
    for &v in &path.verbs {
        let p = &path.pts[at..at + pts_in_verb(v)];
        match v {
            SkPathVerb::Move => {
                if open {
                    close(&mut out, last, start);
                }
                start = p[0];
                last = p[0];
                open = true;
            }
            SkPathVerb::Close => {
                if open {
                    close(&mut out, last, start);
                }
                last = start;
                open = false;
            }
            _ => {
                let mut c = vec![last];
                c.extend_from_slice(p);
                last = p[p.len() - 1];
                out.push(c);
            }
        }
        at += pts_in_verb(v);
    }
    if open {
        close(&mut out, last, start);
    }
    out
}

/// Skia's `checkOnCurve`.
fn check_on_curve(x: f32, y: f32, start: SkPoint, end: SkPoint) -> bool {
    if start.y == end.y {
        let between = (start.x - x) * (end.x - x) <= 0.0;
        between && x != end.x
    } else {
        x == start.x && y == start.y
    }
}

/// Skia's `winding_line`.
fn winding_line(p: &[SkPoint], x: f32, y: f32, on_curve: &mut i32) -> i32 {
    let (x0, mut y0, x1, mut y1) = (p[0].x, p[0].y, p[1].x, p[1].y);
    let dy = y1 - y0;
    let mut dir = 1;
    if y0 > y1 {
        std::mem::swap(&mut y0, &mut y1);
        dir = -1;
    }
    if y < y0 || y > y1 {
        return 0;
    }
    if check_on_curve(x, y, p[0], p[1]) {
        *on_curve += 1;
        return 0;
    }
    if y == y1 {
        return 0;
    }
    let cross = (x1 - x0) * (y - p[0].y) - dy * (x - x0);
    if cross == 0.0 {
        if x != x1 || y != p[1].y {
            *on_curve += 1;
        }
        dir = 0;
    } else if (if cross > 0.0 { 1 } else { -1 }) == dir {
        dir = 0;
    }
    dir
}

fn eval(c: &[f64], t: f64) -> f64 {
    let n = c.len() - 1;
    let mut v = c.to_vec();
    for k in (1..=n).rev() {
        for i in 0..k {
            v[i] = v[i] + (v[i + 1] - v[i]) * t;
        }
    }
    v[0]
}

/// Skia's winding of a quad or cubic: split where `y` turns, then `winding_mono_*` on each
/// part, with the crossing found by bisection.
fn winding_curve(p: &[SkPoint], x: f32, y: f32, on_curve: &mut i32) -> i32 {
    let xs: Vec<f64> = p.iter().map(|q| q.x as f64).collect();
    let ys: Vec<f64> = p.iter().map(|q| q.y as f64).collect();
    // Where dy/dt = 0.
    let d: Vec<f64> = ys.windows(2).map(|w| w[1] - w[0]).collect();
    let mut ts = vec![0.0];
    if d.len() == 2 {
        let den = d[0] - d[1];
        if den != 0.0 {
            let t = d[0] / den;
            if t > 0.0 && t < 1.0 {
                ts.push(t);
            }
        }
    } else {
        let (a, b, c) = (d[0] - 2.0 * d[1] + d[2], 2.0 * (d[1] - d[0]), d[0]);
        let mut roots = Vec::new();
        if a.abs() < 1e-12 {
            if b != 0.0 {
                roots.push(-c / b);
            }
        } else {
            let disc = b * b - 4.0 * a * c;
            if disc >= 0.0 {
                let s = disc.sqrt();
                roots.push((-b - s) / (2.0 * a));
                roots.push((-b + s) / (2.0 * a));
            }
        }
        roots.retain(|t| *t > 0.0 && *t < 1.0);
        roots.sort_by(f64::total_cmp);
        ts.extend(roots);
    }
    ts.push(1.0);
    let mut w = 0;
    for k in 0..ts.len() - 1 {
        let (t0, t1) = (ts[k], ts[k + 1]);
        let start = SkPoint::new(eval(&xs, t0) as f32, eval(&ys, t0) as f32);
        let end = SkPoint::new(eval(&xs, t1) as f32, eval(&ys, t1) as f32);
        let (start, end) = (
            if k == 0 { p[0] } else { start },
            if k + 2 == ts.len() { p[p.len() - 1] } else { end },
        );
        let (mut y0, mut y3) = (start.y, end.y);
        let mut dir = 1;
        if y0 > y3 {
            std::mem::swap(&mut y0, &mut y3);
            dir = -1;
        }
        if y < y0 || y > y3 {
            continue;
        }
        if check_on_curve(x, y, start, end) {
            *on_curve += 1;
            continue;
        }
        if y == y3 {
            continue;
        }
        let rising = eval(&ys, t1) > eval(&ys, t0);
        let (mut lo, mut hi) = (t0, t1);
        for _ in 0..60 {
            let mid = (lo + hi) / 2.0;
            if (eval(&ys, mid) < y as f64) == rising {
                lo = mid;
            } else {
                hi = mid;
            }
        }
        let xt = eval(&xs, (lo + hi) / 2.0) as f32;
        if (xt - x).abs() <= 1.0 / 4096.0 && (x != end.x || y != end.y) {
            *on_curve += 1;
            continue;
        }
        if xt < x {
            w += dir;
        }
    }
    w
}

/// Skia's `SkPath::contains` for a path filled even-odd (the contours of an `Op` result).
fn contains(path: &Raw, x: f32, y: f32) -> bool {
    if path.is_empty() {
        return false;
    }
    let (l, t, r, b) = bounds(&path.pts);
    if !(x >= l && x <= r && y >= t && y <= b) {
        return false;
    }
    let mut w = 0;
    let mut on_curve = 0;
    for c in closed_curves(path) {
        w += if c.len() == 2 {
            winding_line(&c, x, y, &mut on_curve)
        } else {
            winding_curve(&c, x, y, &mut on_curve)
        };
    }
    let even_odd = matches!(path.fill, SkPathFillType::EvenOdd | SkPathFillType::InverseEvenOdd);
    if even_odd {
        w &= 1;
    }
    if w != 0 {
        return true;
    }
    if on_curve <= 1 {
        return on_curve != 0;
    }
    (on_curve & 1) != 0 || !even_odd
}

fn bounds(pts: &[SkPoint]) -> (f32, f32, f32, f32) {
    let mut b = (f32::INFINITY, f32::INFINITY, f32::NEG_INFINITY, f32::NEG_INFINITY);
    for p in pts {
        b = (b.0.min(p.x), b.1.min(p.y), b.2.max(p.x), b.3.max(p.y));
    }
    b
}

/// `computeTightBounds`: the bounds of the curves, not of their control points.
fn tight_bounds(path: &Raw) -> (f32, f32, f32, f32) {
    let mut pts = Vec::new();
    let mut at = 0;
    let mut last = SkPoint::new(0.0, 0.0);
    for &v in &path.verbs {
        let p = &path.pts[at..at + pts_in_verb(v)];
        match v {
            SkPathVerb::Move | SkPathVerb::Line => pts.push(p[0]),
            SkPathVerb::Quad | SkPathVerb::Cubic => {
                let mut c = vec![last];
                c.extend_from_slice(p);
                pts.push(p[p.len() - 1]);
                for k in 0..2 {
                    let v: Vec<f64> =
                        c.iter().map(|q| if k == 0 { q.x as f64 } else { q.y as f64 }).collect();
                    let d: Vec<f64> = v.windows(2).map(|w| w[1] - w[0]).collect();
                    let mut roots = Vec::new();
                    if d.len() == 2 {
                        if d[0] != d[1] {
                            roots.push(d[0] / (d[0] - d[1]));
                        }
                    } else {
                        let (a, b, cc) = (d[0] - 2.0 * d[1] + d[2], 2.0 * (d[1] - d[0]), d[0]);
                        if a.abs() < 1e-12 {
                            if b != 0.0 {
                                roots.push(-cc / b);
                            }
                        } else {
                            let disc = b * b - 4.0 * a * cc;
                            if disc >= 0.0 {
                                roots.push((-b - disc.sqrt()) / (2.0 * a));
                                roots.push((-b + disc.sqrt()) / (2.0 * a));
                            }
                        }
                    }
                    for t in roots.into_iter().filter(|t| *t > 0.0 && *t < 1.0) {
                        let xs: Vec<f64> = c.iter().map(|q| q.x as f64).collect();
                        let ys: Vec<f64> = c.iter().map(|q| q.y as f64).collect();
                        pts.push(SkPoint::new(eval(&xs, t) as f32, eval(&ys, t) as f32));
                    }
                }
            }
            _ => {}
        }
        if let Some(&q) = p.last() {
            last = q;
        }
        at += pts_in_verb(v);
    }
    bounds(&pts)
}

/// skia-pathops' `path_is_inside`: every on-curve point of `other` is in `this`.
fn path_is_inside(this: &Raw, other: &Raw) -> bool {
    let (r1, r2) = (tight_bounds(this), tight_bounds(other));
    let (l, t) = (r1.0.max(r2.0), r1.1.max(r2.1));
    let (r, b) = (r1.2.min(r2.2), r1.3.min(r2.3));
    if !(l < r && t < b) {
        return false;
    }
    let mut at = 0;
    for &v in &other.verbs {
        let n = pts_in_verb(v);
        if n > 0 {
            let p = other.pts[at + n - 1];
            if !contains(this, p.x, p.y) {
                return false;
            }
        }
        at += n;
    }
    true
}

/// skia-pathops' `winding_from_even_odd(path, clockwise=False)`.
fn winding_from_even_odd(path: &Raw) -> Raw {
    let mut contours: Vec<(f64, Raw)> =
        path.contours().into_iter().map(|c| (-path_area(&c).abs(), c)).collect();
    // Python's sorted() of the area groups: stable, the largest area first.
    contours.sort_by(|a, b| a.0.total_cmp(&b.0));
    let n = contours.len();
    let mut nested = vec![0usize; n];
    for i in 0..n {
        for j in i + 1..n {
            if path_is_inside(&contours[i].1, &contours[j].1) {
                nested[j] += 1;
            }
        }
    }
    let mut out = Raw { fill: SkPathFillType::Winding, ..Raw::default() };
    for (i, (_, mut c)) in contours.into_iter().enumerate() {
        let is_clockwise = path_area(&c) < 0.0;
        let is_even = nested[i] & 1 == 0;
        if true ^ is_clockwise ^ is_even {
            reverse_contour(&mut c);
        }
        out.add(&c);
    }
    out
}

/// skia-pathops' `collinear`, in `f32` as its C code is.
fn collinear(p1: SkPoint, p2: SkPoint, p3: SkPoint) -> bool {
    let area = p1.x * (p2.y - p3.y) + p2.x * (p3.y - p1.y) + p3.x * (p1.y - p2.y);
    (area as f64).abs() <= 2.0 * (1.0 / 4096.0)
}

/// skia-pathops' `points_almost_equal`: Skia cannot normalize their difference.
fn almost_equal(a: SkPoint, b: SkPoint) -> bool {
    let (dx, dy) = (a.x - b.x, a.y - b.y);
    !(dx.is_finite() && dy.is_finite() && (dx != 0.0 || dy != 0.0))
}

/// skia-pathops' `set_contour_start_point`.
fn set_contour_start_point(path: &mut Raw, x: f32, y: f32) -> bool {
    let verbs = path.verbs.clone();
    let pts = path.pts.clone();
    let (vc, pc) = (verbs.len(), pts.len());
    let closed = verbs.iter().skip(1).any(|v| *v == SkPathVerb::Close);
    let mut found = None;
    let mut seen = 0;
    for (i, &v) in verbs.iter().enumerate() {
        let n = pts_in_verb(v);
        if n == 0 {
            continue;
        }
        let j = seen + n - 1;
        if pts[j].x == x && pts[j].y == y {
            found = Some((j, i));
            break;
        }
        seen += n;
    }
    let Some((pt_index, verb_index)) = found else { return false };
    if pt_index == 0 || (!closed && pt_index != pc - 1) {
        return false;
    }
    if !closed && pt_index == pc - 1 {
        reverse_contour(path);
        return true;
    }
    let mut temp = Raw { fill: path.fill, ..Raw::default() };
    let first_verb = verbs[verb_index];
    let mut vi = (verb_index + 1) % vc;
    let first_pt = pts[pt_index];
    let mut pi = (pt_index + 1) % pc;
    temp.move_to(first_pt);
    let mut last = first_pt;
    for _ in 1..vc {
        let v = verbs[vi];
        let n = pts_in_verb(v);
        match v {
            SkPathVerb::Move => {
                if almost_equal(last, pts[pi])
                    || (verbs[(vi + 1) % vc] == SkPathVerb::Line
                        && collinear(last, pts[pi], pts[(pi + 1) % pc]))
                {
                } else {
                    temp.line_to(pts[pi]);
                    last = pts[pi];
                }
            }
            SkPathVerb::Line => {
                if verbs[(vi + 1) % vc] == SkPathVerb::Close
                    && almost_equal(pts[pi], pts[(pi + 1) % pc])
                {
                } else {
                    temp.line_to(pts[pi]);
                    last = pts[pi];
                }
            }
            SkPathVerb::Quad => {
                temp.quad_to(pts[pi], pts[pi + 1]);
                last = pts[pi + 1];
            }
            SkPathVerb::Cubic => {
                temp.cubic_to(pts[pi], pts[pi + 1], pts[pi + 2]);
                last = pts[pi + 2];
            }
            _ => {}
        }
        vi = (vi + 1) % vc;
        pi = (pi + n) % pc;
    }
    match first_verb {
        SkPathVerb::Quad => temp.quad_to(pts[pi], pts[pi + 1]),
        SkPathVerb::Cubic => temp.cubic_to(pts[pi], pts[pi + 1], pts[pi + 2]),
        _ => {}
    }
    temp.close();
    *path = temp;
    true
}

/// skia-pathops' `restore_starting_points`.
fn restore_starting_points(path: &Raw, mut points: Vec<SkPoint>) -> Raw {
    let mut contours = path.contours();
    for c in &mut contours {
        if let Some(j) = points.iter().position(|p| set_contour_start_point(c, p.x, p.y)) {
            points.remove(j);
        }
    }
    let mut out = Raw { fill: path.fill, ..Raw::default() };
    for c in &contours {
        out.add(c);
    }
    out
}

/// Manim's `consider_points_equals_2d`.
fn manim_equal(p0: P, p1: P) -> bool {
    let (rtol, atol) = (1.0e-5, 1.0e-8);
    let close =
        |a: f64, b: f64| a == b || ((a - b).abs() <= atol + rtol * b.abs() && (a - b).is_finite());
    close(p0[0], p1[0]) && close(p0[1], p1[1])
}

fn sk(p: P) -> SkPoint {
    SkPoint::new(p[0] as f32, p[1] as f32)
}

/// Manim's `_convert_vmobject_to_skia_path` (Cairo): `points` are 4 for each cubic.
fn skia_path(shapes: &[Vec<P>]) -> Raw {
    let mut path = Raw::default();
    for points in shapes {
        if points.is_empty() {
            continue;
        }
        if !points.iter().all(|p| p[0].is_finite() && p[1].is_finite()) {
            path.move_to(SkPoint::new(0.0, 0.0));
            continue;
        }
        // gen_subpaths_from_points_2d: split where a curve does not start at the last end.
        let mut starts = vec![0];
        let mut n = 4;
        while n < points.len() {
            if !manim_equal(points[n - 1], points[n]) {
                starts.push(n);
            }
            n += 4;
        }
        starts.push(points.len());
        for w in starts.windows(2) {
            let sub = &points[w[0]..w[1]];
            path.move_to(sk(sub[0]));
            for c in sub.as_chunks::<4>().0 {
                path.cubic_to(sk(c[1]), sk(c[2]), sk(c[3]));
            }
            if manim_equal(sub[0], sub[sub.len() - 1]) {
                path.close();
            }
        }
    }
    path
}

fn sk_op(a: &Raw, b: &Raw, op: SkPathOp) -> Option<Raw> {
    let firsts: Vec<SkPoint> = a.first_points().into_iter().chain(b.first_points()).collect();
    let result = valo_pathops::op(&a.to_path(), &b.to_path(), op).ok()?;
    Some(restore_starting_points(&winding_from_even_odd(&Raw::from_path(&result)), firsts))
}

/// Manim's `_convert_skia_path_to_vmobject`: the points, 4 for each cubic.
fn manim_points(path: &Raw) -> Vec<P> {
    let mut out: Vec<P> = Vec::new();
    let mut start: P = [0.0, 0.0];
    let f = |p: SkPoint| [p.x as f64, p.y as f64];
    let line_to = |out: &mut Vec<P>, to: P| {
        let from = out[out.len() - 1];
        let lerp = |t: f64| [(1.0 - t) * from[0] + t * to[0], (1.0 - t) * from[1] + t * to[1]];
        add_cubic(out, lerp(1.0 / 3.0), lerp(2.0 / 3.0), lerp(1.0));
    };
    let mut at = 0;
    for &v in &path.verbs {
        let p = &path.pts[at..at + pts_in_verb(v)];
        match v {
            SkPathVerb::Move => {
                start = f(p[0]);
                // start_new_path: an unfinished curve is padded with its last start anchor.
                let rest = out.len() % 4;
                if rest != 0 {
                    let anchor = out[out.len() - rest];
                    out.extend(std::iter::repeat_n(anchor, 4 - rest));
                }
                out.push(start);
            }
            SkPathVerb::Line => line_to(&mut out, f(p[0])),
            SkPathVerb::Quad => {
                let (last, h, a) = (out[out.len() - 1], f(p[0]), f(p[1]));
                add_cubic(
                    &mut out,
                    [
                        2.0 / 3.0 * h[0] + 1.0 / 3.0 * last[0],
                        2.0 / 3.0 * h[1] + 1.0 / 3.0 * last[1],
                    ],
                    [2.0 / 3.0 * h[0] + 1.0 / 3.0 * a[0], 2.0 / 3.0 * h[1] + 1.0 / 3.0 * a[1]],
                    a,
                );
            }
            SkPathVerb::Cubic => add_cubic(&mut out, f(p[0]), f(p[1]), f(p[2])),
            SkPathVerb::Close => line_to(&mut out, start),
            _ => {}
        }
        at += pts_in_verb(v);
    }
    out
}

/// Manim's `add_cubic_bezier_curve_to`.
fn add_cubic(out: &mut Vec<P>, h1: P, h2: P, a: P) {
    if out.len() % 4 != 1 {
        let last = out[out.len() - 1];
        out.push(last);
    }
    out.extend([h1, h2, a]);
}

/// The points of Manim's boolean operation on `shapes`: one list of points (4 for each
/// cubic) for each member of each shape. `None` where skia-pathops raises `PathOpsError`.
pub fn boolean(op: BoolOp, shapes: &[Vec<Vec<P>>]) -> Option<Vec<P>> {
    let paths: Vec<Raw> = shapes.iter().map(|s| skia_path(s)).collect();
    let result = match op {
        BoolOp::Union => {
            let mut all = Raw::default();
            for p in &paths {
                all.add(p);
            }
            let firsts = all.first_points();
            let simple = valo_pathops::simplify(&all.to_path()).ok()?;
            restore_starting_points(&winding_from_even_odd(&Raw::from_path(&simple)), firsts)
        }
        BoolOp::Intersection => {
            let mut acc = sk_op(paths.first()?, paths.get(1)?, SkPathOp::Intersect)?;
            for p in &paths[2..] {
                acc = sk_op(&acc, p, SkPathOp::Intersect)?;
            }
            acc
        }
        BoolOp::Difference => sk_op(paths.first()?, paths.get(1)?, SkPathOp::Difference)?,
        BoolOp::Exclusion => sk_op(paths.first()?, paths.get(1)?, SkPathOp::Xor)?,
    };
    Some(manim_points(&result))
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Manim's `Square(side_length=2).shift([dx, 0, 0])`: 4 straight cubics from UR.
    fn square(dx: f64) -> Vec<Vec<P>> {
        let c = [[1.0 + dx, 1.0], [-1.0 + dx, 1.0], [-1.0 + dx, -1.0], [1.0 + dx, -1.0]];
        let mut out = Vec::new();
        for i in 0..4 {
            let (a, b) = (c[i], c[(i + 1) % 4]);
            let lerp = |t: f64| [(1.0 - t) * a[0] + t * b[0], (1.0 - t) * a[1] + t * b[1]];
            out.extend([a, lerp(1.0 / 3.0), lerp(2.0 / 3.0), b]);
        }
        vec![out]
    }

    /// The start and end anchor of each cubic, to 1e-6.
    fn anchors(points: &[P]) -> Vec<(f64, f64, f64, f64)> {
        let r = |v: f64| (v * 1e6).round() / 1e6;
        points.chunks(4).map(|c| (r(c[0][0]), r(c[0][1]), r(c[3][0]), r(c[3][1]))).collect()
    }

    #[test]
    fn difference_and_exclusion_have_manims_points() {
        // Manim CE 0.22.1 (skia-pathops 0.9.2): Difference(sq(-0.3), sq(0.3)) and
        // Exclusion(sq(-0.3), sq(0.3)), from the parity workflow. Skia keeps f32 points.
        let x = |v: f32| v as f64;
        let (a, b) = (x(0.7), x(1.3));
        let diff = boolean(BoolOp::Difference, &[square(-0.3), square(0.3)]).unwrap();
        assert_eq!(diff.len(), 20);
        assert_eq!(
            anchors(&diff),
            anchors(&[
                [-a, -1.0],
                [-a, -1.0],
                [-a, -1.0],
                [-a, 1.0],
                [-a, 1.0],
                [-a, 1.0],
                [-a, 1.0],
                [-b, 1.0],
                [-b, 1.0],
                [-b, 1.0],
                [-b, 1.0],
                [-b, -1.0],
                [-b, -1.0],
                [-b, -1.0],
                [-b, -1.0],
                [-a, -1.0],
                [-a, -1.0],
                [-a, -1.0],
                [-a, -1.0],
                [-a, -1.0],
            ])
        );
        // Manim: [-0.699999988079071, -0.3333333333333334].
        assert_eq!(diff[1], [x(-0.7), -0.3333333333333334]);
        let xor = boolean(BoolOp::Exclusion, &[square(-0.3), square(0.3)]).unwrap();
        assert_eq!(xor.len(), 36);
        let corners: Vec<P> = vec![
            [b, 1.0],
            [a, 1.0],
            [a, -1.0],
            [b, -1.0],
            [b, 1.0],
            [-b, 1.0],
            [-b, -1.0],
            [-a, -1.0],
            [-a, 1.0],
            [-b, 1.0],
            [-b, 1.0],
        ];
        let got: Vec<P> = xor.chunks(4).map(|c| c[0]).chain([xor[35]]).collect();
        assert_eq!(got.len(), 10);
        for (g, w) in got.iter().zip(corners.iter().take(4).chain(corners.iter().skip(5))) {
            assert!((g[0] - w[0]).abs() < 1e-6 && (g[1] - w[1]).abs() < 1e-6, "{got:?}");
        }
    }

    #[test]
    fn union_and_intersection_start_at_an_input_start() {
        // Manim: Union starts at (1.3, 1), the start of the second square; Intersection at
        // (0.7, 1), the start of the first. Both are 4 cubics.
        let union = boolean(BoolOp::Union, &[square(-0.3), square(0.3)]).unwrap();
        let inter = boolean(BoolOp::Intersection, &[square(-0.3), square(0.3)]).unwrap();
        assert_eq!((union.len(), inter.len()), (16, 16));
        assert_eq!(union[0], [1.3f32 as f64, 1.0]);
        assert_eq!(inter[0], [0.7f32 as f64, 1.0]);
    }
}
