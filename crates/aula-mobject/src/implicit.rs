//! The curves where a function is 0 (Manim's `plot_implicit_curve`): marching squares on the
//! values of the function on a grid, then the segments joined into paths. The function is the
//! author's JavaScript: the caller samples it.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::geometry::{P, Vec2Ext};

/// The grid of Manim's `ImplicitFunction`: `side` cells on each side, its corner sample
/// points in the order of [`implicit_curves`] (`i * (side + 1) + j`), and the centre of
/// each cell in the order `i * side + j`.
pub struct ImplicitFunctionGrid {
    /// The number of cells on each side.
    pub side: usize,
    /// The sample points at the corners, column `i` then row `j`.
    pub corners: Vec<P>,
    /// The sample points at the cell centres, column `i` then row `j`.
    pub centers: Vec<P>,
}

/// The grid of Manim's `ImplicitFunction`: `max(2, min(2 ** min_depth,
/// floor(sqrt(max_quads))))` cells on each side, with its corner and centre sample points.
pub fn implicit_function_grid(
    min_depth: f64,
    max_quads: f64,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
) -> ImplicitFunctionGrid {
    let js_min = |a: f64, b: f64| {
        if a.is_nan() || b.is_nan() {
            f64::NAN
        } else if a < b {
            a
        } else {
            b
        }
    };
    let js_max = |a: f64, b: f64| {
        if a.is_nan() || b.is_nan() {
            f64::NAN
        } else if a > b {
            a
        } else {
            b
        }
    };
    let side = js_max(2.0, js_min(2f64.powf(min_depth), max_quads.sqrt().floor()));
    let side = if side.is_finite() && side > 0.0 { side as usize } else { 0 };
    let n = side as f64;
    let px = |i: f64| x0 + ((x1 - x0) * i) / n;
    let py = |j: f64| y0 + ((y1 - y0) * j) / n;
    let mut corners = Vec::with_capacity((side + 1) * (side + 1));
    for i in 0..=side {
        for j in 0..=side {
            corners.push([px(i as f64), py(j as f64)]);
        }
    }
    let mut centers = Vec::with_capacity(side * side);
    for i in 0..side {
        for j in 0..side {
            centers.push([px(i as f64 + 0.5), py(j as f64 + 0.5)]);
        }
    }
    ImplicitFunctionGrid { side, corners, centers }
}

/// The curves where a function is 0. `values[i * (side + 1) + j]` is its value at column `i`
/// and row `j` of a grid of `side` × `side` cells over `x` and `y`. Each curve is a list of
/// points. With `centers` (the function's value at the centre of each cell, `i * side + j`),
/// a positive corner is outside and the centres choose the pairs of a cell with four crossings
/// (Manim's `ImplicitFunction`); without them, a negative corner is outside
/// (`plot_implicit_curve`).
pub fn implicit_curves(
    values: &[f64],
    side: usize,
    x: (f64, f64),
    y: (f64, f64),
    centers: Option<&[f64]>,
) -> Result<Vec<Vec<P>>, String> {
    let k = side + 1;
    if side == 0 || values.len() != k * k {
        return Err(format!(
            "{} values for a grid of {side} cells on each side: give (side + 1)² values",
            values.len()
        ));
    }
    if let Some(centers) = centers
        && centers.len() != side * side
    {
        return Err(format!(
            "{} centre values for a grid of {side} cells on each side: give side² values",
            centers.len()
        ));
    }
    if let Some(centers) = centers {
        return Ok(implicit_function_curves(values, side, x, y, centers));
    }
    Ok(join(&segments(values, side, x, y)))
}

/// The segments where the function is 0 (marching squares).
fn segments(
    values: &[f64],
    side: usize,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
) -> Vec<[P; 2]> {
    let n = side as f64;
    let xs: Vec<f64> = (0..=side).map(|i| x0 + ((x1 - x0) * i as f64) / n).collect();
    let ys: Vec<f64> = (0..=side).map(|j| y0 + ((y1 - y0) * j as f64) / n).collect();
    let v = |i: usize, j: usize| values[i * (side + 1) + j];
    let mut out = vec![];
    for i in 0..side {
        for j in 0..side {
            let corners = [
                ([xs[i], ys[j]], v(i, j)),
                ([xs[i + 1], ys[j]], v(i + 1, j)),
                ([xs[i + 1], ys[j + 1]], v(i + 1, j + 1)),
                ([xs[i], ys[j + 1]], v(i, j + 1)),
            ];
            let mut hits: Vec<P> = vec![];
            for c in 0..4 {
                let (pa, va) = corners[c];
                let (pb, vb) = corners[(c + 1) % 4];
                if (va < 0.0) != (vb < 0.0) {
                    hits.push(pa.lerp(pb, va / (va - vb)));
                }
            }
            if hits.len() == 2 {
                out.push([hits[0], hits[1]]);
            }
            if hits.len() == 4 {
                out.push([hits[0], hits[1]]);
                out.push([hits[2], hits[3]]);
            }
        }
    }
    out
}

/// An edge of the grid of [`implicit_function_curves`]: the horizontal edge from `(i, j)` to
/// `(i + 1, j)` or the vertical one from `(i, j)` to `(i, j + 1)`.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Edge {
    Horizontal(usize, usize),
    Vertical(usize, usize),
}

/// The index of `edge` in the graph of [`implicit_function_curves`], making its key and its
/// list of neighbours on first use.
fn edge_index(
    edge: Edge,
    index: &mut HashMap<Edge, usize>,
    keys: &mut Vec<Edge>,
    links: &mut Vec<Vec<usize>>,
) -> usize {
    if let Some(&at) = index.get(&edge) {
        return at;
    }
    let at = keys.len();
    index.insert(edge, at);
    keys.push(edge);
    links.push(vec![]);
    at
}

/// The curves where a function is 0 for `ImplicitFunction`: a positive corner is outside and
/// the cell centres choose the pairs of a cell with four crossings. Its graph walk gives the
/// same curves and order as the TypeScript it replaced.
fn implicit_function_curves(
    values: &[f64],
    side: usize,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
    centers: &[f64],
) -> Vec<Vec<P>> {
    let n = side as f64;
    let px = |i: f64| x0 + ((x1 - x0) * i) / n;
    let py = |j: f64| y0 + ((y1 - y0) * j) / n;
    let k = side + 1;
    let v = |i: usize, j: usize| values[i * k + j];
    let mut index: HashMap<Edge, usize> = HashMap::new();
    let mut keys: Vec<Edge> = vec![];
    let mut links: Vec<Vec<usize>> = vec![];
    let mut link = |a: Edge, b: Edge| {
        let ia = edge_index(a, &mut index, &mut keys, &mut links);
        let ib = edge_index(b, &mut index, &mut keys, &mut links);
        links[ia].push(ib);
        links[ib].push(ia);
    };
    for i in 0..side {
        for j in 0..side {
            let s = [v(i, j) > 0.0, v(i + 1, j) > 0.0, v(i + 1, j + 1) > 0.0, v(i, j + 1) > 0.0];
            let edges = [
                Edge::Horizontal(i, j),
                Edge::Vertical(i + 1, j),
                Edge::Horizontal(i, j + 1),
                Edge::Vertical(i, j),
            ];
            let crossing: Vec<Edge> =
                (0..4).filter(|&c| s[c] != s[(c + 1) % 4]).map(|c| edges[c]).collect();
            if crossing.len() == 2 {
                link(crossing[0], crossing[1]);
            }
            if crossing.len() == 4 {
                let center = centers[i * side + j] > 0.0;
                if center == s[0] {
                    link(edges[0], edges[1]);
                    link(edges[2], edges[3]);
                } else {
                    link(edges[3], edges[0]);
                    link(edges[1], edges[2]);
                }
            }
        }
    }
    drop(link);
    let edge_point = |edge: Edge| -> P {
        let (a, b, xi, yi) = match edge {
            Edge::Horizontal(i, j) => (v(i, j), v(i + 1, j), i as f64, j as f64),
            Edge::Vertical(i, j) => (v(i, j), v(i, j + 1), i as f64, j as f64),
        };
        let t = if a == b { 0.5 } else { a / (a - b) };
        match edge {
            Edge::Horizontal(_, _) => [px(xi + t), py(yi)],
            Edge::Vertical(_, _) => [px(xi), py(yi + t)],
        }
    };
    let mut seen = vec![false; keys.len()];
    let mut lines: Vec<Vec<P>> = vec![];
    let tails: Vec<usize> = (0..keys.len()).filter(|&i| links[i].len() == 1).collect();
    let order = tails.into_iter().chain(0..keys.len());
    for start in order {
        if seen[start] {
            continue;
        }
        let mut chain = vec![start];
        seen[start] = true;
        let mut current = start;
        loop {
            let next = links[current].iter().copied().find(|&next| !seen[next]);
            let Some(next) = next else { break };
            seen[next] = true;
            chain.push(next);
            current = next;
        }
        let last = chain[chain.len() - 1];
        let closed = chain.len() > 2 && links[last].contains(&start);
        let mut pts: Vec<P> = chain.into_iter().map(|edge| edge_point(keys[edge])).collect();
        if closed {
            let first = pts[0];
            pts.push(first);
        }
        lines.push(pts);
    }
    lines
}

/// A key of a point, for joining segments: its coordinates to 9 decimals.
fn key(p: P) -> String {
    // `+ 0.0` makes -0 a 0.
    format!("{:.9},{:.9}", p[0] + 0.0, p[1] + 0.0)
}

/// The control points of the curves of `implicit_curves`, four for each cubic: smooth curves
/// through the anchors when `smooth`, else straight segments through them (Manim
/// `ImplicitFunction`).
pub fn implicit_function_points(paths: &[Vec<P>], smooth: bool) -> Vec<P> {
    let mut out = vec![];
    for path in paths {
        if !smooth {
            for i in 0..path.len().saturating_sub(1) {
                let (a, b) = (path[i], path[i + 1]);
                out.extend([
                    a,
                    crate::geometry::lerp_point(a, b, 1.0 / 3.0),
                    crate::geometry::lerp_point(a, b, 2.0 / 3.0),
                    b,
                ]);
            }
            continue;
        }
        if path.len() < 2 {
            continue;
        }
        let (h1, h2) = crate::graphing::smooth_handles(path);
        for i in 0..path.len() - 1 {
            out.extend([path[i], h1[i], h2[i], path[i + 1]]);
        }
    }
    out
}

/// Joins segments that share ends into paths.
fn join(segments: &[[P; 2]]) -> Vec<Vec<P>> {
    let mut ends: HashMap<String, Vec<usize>> = HashMap::new();
    for (i, seg) in segments.iter().enumerate() {
        for p in seg {
            ends.entry(key(*p)).or_default().push(i);
        }
    }
    let mut used = HashSet::new();
    let mut paths = vec![];
    for (i, seg) in segments.iter().enumerate() {
        if !used.insert(i) {
            continue;
        }
        let mut path: VecDeque<P> = VecDeque::from([seg[0], seg[1]]);
        for forward in [true, false] {
            loop {
                let end = if forward { path.back() } else { path.front() };
                let Some(&end) = end else { break };
                let end_key = key(end);
                let next = ends.get(&end_key).and_then(|ks| ks.iter().find(|k| !used.contains(*k)));
                let Some(&next) = next else { break };
                used.insert(next);
                let [a, b] = segments[next];
                let other = if key(a) == end_key { b } else { a };
                if forward {
                    path.push_back(other);
                } else {
                    path.push_front(other);
                }
            }
        }
        paths.push(path.into_iter().collect());
    }
    paths
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn an_ellipse_is_one_closed_curve() {
        let side = 32;
        let at = |a: f64, b: f64, i: usize| a + ((b - a) * i as f64) / side as f64;
        let values: Vec<f64> = (0..=side)
            .flat_map(|i| {
                (0..=side).map(move |j| {
                    let (x, y) = (at(-3.0, 3.0, i), at(-2.0, 2.0, j));
                    x * x / 4.0 + y * y - 1.1
                })
            })
            .collect();
        let curves = implicit_curves(&values, side, (-3.0, 3.0), (-2.0, 2.0), None).unwrap();
        assert_eq!(curves.len(), 1);
        let c = &curves[0];
        assert_eq!(key(c[0]), key(c[c.len() - 1]));
        // The points of the TypeScript marching squares that this replaces.
        assert_eq!(
            c[..3],
            [
                [-2.0625, -0.18072916666666689],
                [-2.0818840579710147, -0.125],
                [-2.096376811594203, 0.0]
            ]
        );
    }

    #[test]
    fn the_grid_must_match_the_values() {
        assert!(implicit_curves(&[1.0; 8], 2, (0.0, 1.0), (0.0, 1.0), None).is_err());
    }
}
