//! The curves where a function is 0 (Manim's `ImplicitFunction`): marching squares on the
//! values of the function on a grid, with the crossings joined into paths. The function is the
//! author's JavaScript: the caller samples it.

use std::collections::HashMap;

use crate::geometry::P;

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
    let side = 2f64.powf(min_depth).min(max_quads.sqrt()).max(2.0) as usize;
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

/// An edge of the grid of [`implicit_curves`]: the horizontal edge from `(i, j)` to
/// `(i + 1, j)` or the vertical one from `(i, j)` to `(i, j + 1)`.
#[derive(Clone, Copy, PartialEq, Eq, Hash)]
enum Edge {
    Horizontal(usize, usize),
    Vertical(usize, usize),
}

/// The index of `edge` in the graph of [`implicit_curves`], making its key and its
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

/// The curves where a function is 0, each a list of points. `values[i * (side + 1) + j]` is its
/// value at column `i` and row `j` of a grid of `side` × `side` cells over `x` and `y`, and
/// `centers[i * side + j]` its value at the centre of each cell. A positive corner is outside,
/// and the centres choose the pairs of a cell with four crossings.
pub fn implicit_curves(
    values: &[f64],
    side: usize,
    (x0, x1): (f64, f64),
    (y0, y1): (f64, f64),
    centers: &[f64],
) -> Result<Vec<Vec<P>>, String> {
    let k = side + 1;
    if side == 0 || values.len() != k * k {
        return Err(format!(
            "{} values for a grid of {side} cells on each side: give (side + 1)² values",
            values.len()
        ));
    }
    if centers.len() != side * side {
        return Err(format!(
            "{} centre values for a grid of {side} cells on each side: give side² values",
            centers.len()
        ));
    }
    let n = side as f64;
    let px = |i: f64| x0 + ((x1 - x0) * i) / n;
    let py = |j: f64| y0 + ((y1 - y0) * j) / n;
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
    Ok(lines)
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
        let curves =
            implicit_curves(&values, side, (-3.0, 3.0), (-2.0, 2.0), &[1.0; 32 * 32]).unwrap();
        assert_eq!(curves.len(), 1);
        let c = &curves[0];
        assert_eq!(c[0], c[c.len() - 1]);
        assert!(c.iter().all(|[x, y]| (x * x / 4.0 + y * y - 1.1).abs() < 0.01), "{c:?}");
    }

    #[test]
    fn the_grid_must_match_the_values() {
        assert!(implicit_curves(&[1.0; 8], 2, (0.0, 1.0), (0.0, 1.0), &[1.0; 4]).is_err());
    }
}
