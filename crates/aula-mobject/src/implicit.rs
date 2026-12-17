//! The curves where a function is 0 (Manim's `plot_implicit_curve`): marching squares on the
//! values of the function on a grid, then the segments joined into paths. The function is the
//! author's JavaScript: the caller samples it.

use std::collections::{HashMap, HashSet, VecDeque};

use crate::geometry::{P, Vec2Ext};

/// The curves where a function is 0. `values[i * (side + 1) + j]` is its value at column `i`
/// and row `j` of a grid of `side` × `side` cells over `x` and `y`. Each curve is a list of
/// points.
pub fn implicit_curves(
    values: &[f64],
    side: usize,
    x: (f64, f64),
    y: (f64, f64),
) -> Result<Vec<Vec<P>>, String> {
    let k = side + 1;
    if side == 0 || values.len() != k * k {
        return Err(format!(
            "{} values for a grid of {side} cells on each side: give (side + 1)² values",
            values.len()
        ));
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

/// A key of a point, for joining segments: its coordinates to 9 decimals.
fn key(p: P) -> String {
    // `+ 0.0` makes -0 a 0.
    format!("{:.9},{:.9}", p[0] + 0.0, p[1] + 0.0)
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
        let curves = implicit_curves(&values, side, (-3.0, 3.0), (-2.0, 2.0)).unwrap();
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
        assert!(implicit_curves(&[1.0; 8], 2, (0.0, 1.0), (0.0, 1.0)).is_err());
    }
}
