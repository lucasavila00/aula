//! The curves where a function is 0 (Manim's `ImplicitFunction`). A coarse grid finds the curves.
//! Marching squares then follows each curve on a fine grid, so it calls the function only near the
//! curves, and two branches that cross meet in one very small cell. The function is the author's
//! JavaScript.

use std::collections::{BTreeMap, HashMap, HashSet};

use crate::geometry::{P, Vec2Ext};
use crate::limits::Count;

/// A place in half cells of the fine grid: a corner has two even numbers, the middle of an edge
/// has one odd number, and the centre of a cell has two.
type Place = [usize; 2];

/// The half cells of the fine grid along a side of a coarse cell: a power of 2.
const COARSE: usize = 32;

/// How far a point can be from a curve that leaves it out, in half cells of the fine grid.
const TOLERANCE: f64 = 0.25;

/// The smallest cosine of a turn that is a part of a smooth curve: a larger turn is a corner.
const SMOOTH_TURN: f64 = 0.85;

/// The two corners at the ends of `edge`.
fn ends([x, y]: Place) -> [Place; 2] {
    if x % 2 == 1 { [[x - 1, y], [x + 1, y]] } else { [[x, y - 1], [x, y + 1]] }
}

/// True when the function is 0 between two places with the values `a` and `b`. A place with no value has
/// no side.
fn crosses(a: Option<f64>, b: Option<f64>) -> bool {
    let (Some(a), Some(b)) = (a, b) else { return false };
    (a > 0.0 && b <= 0.0) || (b > 0.0 && a <= 0.0)
}

/// The curves in `x` and `y` where `f` is 0, each a list of points. The coarse grid has
/// `2 ** min_depth` cells on each side, and at most `max_quads` cells.
pub fn implicit_curves(
    min_depth: f64,
    max_quads: Count,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
    mut f: impl FnMut(P) -> Option<f64>,
) -> Vec<Vec<P>> {
    let side = 2f64.powf(min_depth).min((max_quads.get() as f64).sqrt()).max(2.0) as usize;
    let last = side * COARSE;
    let point = |[x, y]: P| [x0 + (x1 - x0) * x / last as f64, y0 + (y1 - y0) * y / last as f64];
    let mut known: HashMap<Place, Option<f64>> = HashMap::new();
    let mut value =
        |place: Place| *known.entry(place).or_insert_with(|| f(point(place.map(|k| k as f64))));

    // One fine cell on each curve that crosses an edge of the coarse grid.
    let mut cells: Vec<Place> = vec![];
    for (i, j) in (0..=side).flat_map(|i| (0..=side).map(move |j| (i, j))) {
        let from = [i * COARSE, j * COARSE];
        for to in [[from[0] + COARSE, from[1]], [from[0], from[1] + COARSE]] {
            if to.iter().any(|&k| k > last) || !crosses(value(from), value(to)) {
                continue;
            }
            let (mut a, mut b) = (from, to);
            let middle = |a: Place, b: Place| [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
            while a[0].abs_diff(b[0]) + a[1].abs_diff(b[1]) > 2 {
                let m = middle(a, b);
                if crosses(value(a), value(m)) { b = m } else { a = m }
            }
            // The cell after the edge, or before it on the last line of the grid.
            cells.push(middle(a, b).map(|k| (k | 1).min(last - 1)));
        }
    }

    // The edges that each curve crosses, and the next edges on the curve.
    let mut links: BTreeMap<Place, Vec<Place>> = BTreeMap::new();
    let mut seen: HashSet<Place> = HashSet::new();
    while let Some([x, y]) = cells.pop() {
        if !seen.insert([x, y]) {
            continue;
        }
        let edges = [[x, y - 1], [x + 1, y], [x, y + 1], [x - 1, y]];
        let crossed: Vec<Place> = edges
            .into_iter()
            .filter(|&edge| {
                let [a, b] = ends(edge);
                crosses(value(a), value(b))
            })
            .collect();
        let pairs = match crossed[..] {
            [a, b] => vec![(a, b)],
            // The centre is on the side of the corners that it joins.
            [a, b, c, d] if (value([x, y]) > Some(0.0)) == (value([x - 1, y - 1]) > Some(0.0)) => {
                vec![(a, b), (c, d)]
            }
            [a, b, c, d] => vec![(d, a), (b, c)],
            _ => vec![],
        };
        for (a, b) in pairs {
            links.entry(a).or_default().push(b);
            links.entry(b).or_default().push(a);
        }
        let inside = crossed.iter().filter(|edge| edge.iter().all(|&k| k > 0 && k < last));
        cells.extend(inside.map(|edge| [2 * edge[0] - x, 2 * edge[1] - y]));
    }

    let mut zero = |edge: Place| -> P {
        let [a, b] = ends(edge);
        // The difference of two large values can be infinite: the middle of the edge is then the place.
        let share = value(a).zip(value(b)).map(|(va, vb)| va / (va - vb));
        let share = share.filter(|share| share.is_finite()).unwrap_or(0.5);
        a.map(|k| k as f64).lerp(b.map(|k| k as f64), share)
    };
    seen.clear();
    let mut curves = vec![];
    let tails = links.iter().filter(|(_, next)| next.len() == 1).map(|(&edge, _)| edge);
    for start in tails.chain(links.keys().copied()) {
        if !seen.insert(start) {
            continue;
        }
        let mut chain = vec![start];
        let mut current = start;
        while let Some(&next) = links[&current].iter().find(|&&edge| !seen.contains(&edge)) {
            seen.insert(next);
            chain.push(next);
            current = next;
        }
        if chain.len() > 2 && links[&current].contains(&start) {
            chain.push(start);
        }
        let points: Vec<P> = chain.into_iter().map(&mut zero).collect();
        let mut curve = vec![points[0]];
        simplify(&points, &mut curve);
        curves.push(curve.into_iter().map(point).collect());
    }
    curves
}

/// Adds the points of `points` after the first one to `out`, without those that are near the line
/// between the points that stay (Ramer-Douglas-Peucker).
fn simplify(points: &[P], out: &mut Vec<P>) {
    let (first, last) = (points[0], points[points.len() - 1]);
    let line = last.sub(first);
    let length = dot(line, line);
    let mut far = (TOLERANCE, 0);
    for (i, &p) in points.iter().enumerate() {
        let from = p.sub(first);
        let share = if length == 0.0 { 0.0 } else { (dot(from, line) / length).clamp(0.0, 1.0) };
        let distance = from.sub(line.mul(share)).norm();
        if distance > far.0 {
            far = (distance, i);
        }
    }
    if far.1 == 0 {
        return out.push(last);
    }
    simplify(&points[..=far.1], out);
    simplify(&points[far.1..], out);
}

fn dot(a: P, b: P) -> f64 {
    a[0] * b[0] + a[1] * b[1]
}

/// The way from the point `at` of `curve` to its handles, or None at an end and at a corner.
fn tangent(curve: &[P], at: usize) -> Option<P> {
    let last = curve.len() - 1;
    let (before, after) = match at {
        _ if at > 0 && at < last => (curve[at - 1], curve[at + 1]),
        _ if curve[0] == curve[last] => (curve[last - 1], curve[1]),
        _ => return None,
    };
    let (a, b) = (curve[at].sub(before), after.sub(curve[at]));
    let (la, lb) = (a.norm(), b.norm());
    if dot(a, b) <= SMOOTH_TURN * la * lb {
        return None;
    }
    // The shorter side has more weight, and it sets the length: a long straight part stays straight.
    let way = a.mul(lb / la).add(b.mul(la / lb));
    Some(way.mul(la.min(lb) / 3.0 / way.norm()))
}

/// The control points of `curves`, four for each cubic: smooth through the points when `smooth`,
/// with a corner where a curve turns much, else straight.
pub fn implicit_function_points(curves: &[Vec<P>], smooth: bool) -> Vec<P> {
    let mut out = vec![];
    for curve in curves {
        for (i, pair) in curve.windows(2).enumerate() {
            let (a, b) = (pair[0], pair[1]);
            let third = b.sub(a).mul(1.0 / 3.0);
            let way = |at| if smooth { tangent(curve, at) } else { None }.unwrap_or(third);
            out.extend([a, a.add(way(i)), b.sub(way(i + 1)), b]);
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    fn curves(mut f: impl FnMut(P) -> f64) -> Vec<Vec<P>> {
        implicit_curves(5.0, Count::fixed::<1500>(), (-3.0, 3.0), (-2.0, 2.0), |p| {
            Some(f(p)).filter(|v| v.is_finite())
        })
    }

    #[test]
    fn an_ellipse_is_one_closed_curve() {
        let ellipse = |[x, y]: P| x * x / 4.0 + y * y - 1.1;
        let found = curves(ellipse);
        assert_eq!(found.len(), 1);
        let curve = &found[0];
        assert_eq!(curve[0], curve[curve.len() - 1]);
        assert!(curve.iter().all(|&p| ellipse(p).abs() < 1e-3), "{curve:?}");
    }

    #[test]
    fn two_lines_that_cross_are_straight_up_to_the_crossing() {
        let found = curves(|[x, y]| (x - 0.313) * (y - 0.171));
        assert_eq!(found.len(), 2);
        for [x, y] in found.concat() {
            assert!((x - 0.313).abs().min((y - 0.171).abs()) < 0.01, "{x} {y}");
        }
        let points: usize = found.iter().map(Vec::len).sum();
        assert!(points < 12, "{found:?}");
    }

    #[test]
    fn a_curve_ends_where_the_function_is_not_a_number() {
        let found = curves(|[x, y]| y - x.sqrt());
        assert_eq!(found.len(), 1);
        assert!(found[0].iter().all(|&[x, y]| (y - x.sqrt()).abs() < 0.01), "{found:?}");
    }
}
