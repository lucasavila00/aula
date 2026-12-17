//! The layouts of Manim's `Graph`: the layouts of networkx that Manim names, computed here (no
//! networkx). `spring` and `kamada_kawai` start from a circle and `random` from a fixed seed,
//! so each layout is the same on every run.

use std::collections::HashMap;
use std::f64::consts::PI;

use crate::geometry::{P, Vec2Ext, kahan_norm};
use crate::random::Random;

/// A layout by name.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    /// The vertices on a circle.
    Circular,
    /// Stress majorization on the path lengths.
    KamadaKawai,
    /// The vertex sets in columns.
    Partite,
    /// Random places, from a fixed seed.
    Random,
    /// The vertices on rings.
    Shell,
    /// The eigenvectors of the Laplacian.
    Spectral,
    /// The vertices on a spiral.
    Spiral,
    /// Fruchterman-Reingold.
    Spring,
    /// A tree, its root on top.
    Tree,
}

/// The options of a layout. Each one is read only by its layouts.
#[derive(Clone, Debug)]
pub struct LayoutOptions {
    /// The largest coordinate.
    pub scale: f64,
    /// `Shell`: the vertices of each ring.
    pub shells: Vec<Vec<usize>>,
    /// `Shell`: the turn between rings (default pi over the number of rings).
    pub rotate: Option<f64>,
    /// `Spiral`: the distance between turns.
    pub resolution: f64,
    /// `Tree`: the root at the bottom.
    pub up: bool,
    /// `Tree`: the space between vertices, else the tree fills `scale`.
    pub vertex_spacing: Option<P>,
    /// `Partite`: the vertex sets.
    pub partitions: Vec<Vec<usize>>,
    /// `Tree`: the root.
    pub root: Option<usize>,
    /// `Spring`: the number of steps.
    pub iterations: usize,
}

/// The places of a layout, and the order in which they were first set.
struct Placed {
    at: Vec<Option<P>>,
    order: Vec<usize>,
}

impl Placed {
    fn new(n: usize) -> Self {
        Placed { at: vec![None; n], order: vec![] }
    }
    fn set(&mut self, v: usize, p: P) {
        if self.at[v].is_none() {
            self.order.push(v);
        }
        self.at[v] = Some(p);
    }
    fn get(&self, v: usize) -> Option<P> {
        self.at[v]
    }
    fn of(ps: Vec<P>) -> Self {
        let mut out = Placed::new(ps.len());
        for (v, p) in ps.into_iter().enumerate() {
            out.set(v, p);
        }
        out
    }
    /// The places, the origin for a vertex with none.
    fn points(self) -> Vec<P> {
        self.at.into_iter().map(|p| p.unwrap_or([0.0, 0.0])).collect()
    }
}

/// The place of each of the `n` vertices in `layout`; `edges` are indexes of vertices. A vertex
/// that the layout does not place is at the origin.
pub fn positions(
    n: usize,
    edges: &[(usize, usize)],
    layout: Layout,
    o: &LayoutOptions,
) -> Result<Vec<P>, String> {
    if let Some(&(a, b)) = edges.iter().find(|&&(a, b)| a >= n || b >= n) {
        return Err(format!("the edge ({a}, {b}) has a vertex that is not in the graph"));
    }
    let scale = o.scale;
    let placed = match layout {
        Layout::Circular => circular(n, scale),
        Layout::KamadaKawai => kamada_kawai(n, edges, scale),
        Layout::Partite => partite(n, scale, &o.partitions)?,
        Layout::Random => {
            let mut r = Random::new(0);
            Placed::of(
                (0..n)
                    .map(|_| {
                        let x = (2.0 * r.next() - 1.0) * scale;
                        [x, (2.0 * r.next() - 1.0) * scale]
                    })
                    .collect(),
            )
        }
        Layout::Shell => shell(n, scale, &o.shells, o.rotate),
        Layout::Spectral => spectral(n, edges, scale),
        Layout::Spiral => spiral(n, scale, o.resolution),
        Layout::Spring => spring(n, edges, scale, o.iterations),
        Layout::Tree => tree(n, edges, scale, o)?,
    };
    Ok(placed.points())
}

/// networkx's `rescale_layout`: centred, with the largest coordinate `scale`.
fn rescale(mut pos: Placed, scale: f64) -> Placed {
    if pos.order.is_empty() {
        return pos;
    }
    let ps: Vec<P> = pos.order.iter().filter_map(|&v| pos.get(v)).collect();
    let count = ps.len() as f64;
    let mean = [
        ps.iter().fold(0.0, |a, p| a + p[0]) / count,
        ps.iter().fold(0.0, |a, p| a + p[1]) / count,
    ];
    let lim = ps
        .iter()
        .map(|p| (p[0] - mean[0]).abs().max((p[1] - mean[1]).abs()))
        .fold(f64::NEG_INFINITY, f64::max);
    let k = if lim > 0.0 { scale / lim } else { 1.0 };
    for v in pos.order.clone() {
        if let Some(p) = pos.get(v) {
            pos.set(v, p.sub(mean).mul(k));
        }
    }
    pos
}

/// The point of `i` of `n` on the circle of radius `r` about `c`.
fn on_circle(i: usize, n: usize, r: f64, c: f64) -> P {
    let a = (2.0 * PI * i as f64) / n as f64;
    [a.cos() * r + c, a.sin() * r + c]
}

fn circular(n: usize, scale: f64) -> Placed {
    if n == 1 {
        return Placed::of(vec![[0.0, 0.0]]);
    }
    rescale(Placed::of((0..n).map(|i| on_circle(i, n, 1.0, 0.0)).collect()), scale)
}

/// The vertices next to each vertex, in the order of the edges.
fn neighbours(n: usize, edges: &[(usize, usize)]) -> Vec<Vec<usize>> {
    let mut next = vec![vec![]; n];
    for &(a, b) in edges {
        next[a].push(b);
        next[b].push(a);
    }
    next
}

/// The shortest path lengths between all vertices (breadth first).
fn distances(n: usize, edges: &[(usize, usize)]) -> Vec<Vec<f64>> {
    let next = neighbours(n, edges);
    (0..n)
        .map(|s| {
            let mut d = vec![f64::INFINITY; n];
            d[s] = 0.0;
            let mut queue = vec![s];
            let mut q = 0;
            while q < queue.len() {
                let x = queue[q];
                for &y in &next[x] {
                    if d[y] == f64::INFINITY {
                        d[y] = d[x] + 1.0;
                        queue.push(y);
                    }
                }
                q += 1;
            }
            d
        })
        .collect()
}

/// Fruchterman-Reingold, as networkx's `spring_layout`, from a circle.
fn spring(n: usize, edges: &[(usize, usize)], scale: f64, iterations: usize) -> Placed {
    if n <= 1 {
        return circular(n, scale);
    }
    let mut pos: Vec<P> = (0..n).map(|i| on_circle(i, n, 0.5, 0.5)).collect();
    let k = (1.0 / n as f64).sqrt();
    let mut t = 0.1;
    let dt = t / (iterations as f64 + 1.0);
    for _ in 0..iterations {
        let mut disp = vec![[0.0, 0.0]; n];
        for i in 0..n {
            for j in 0..n {
                if i == j {
                    continue;
                }
                let d = pos[i].sub(pos[j]);
                let dist = kahan_norm(d).max(0.01);
                disp[i] = disp[i].add(d.mul((k * k) / (dist * dist)));
            }
        }
        for &(a, b) in edges {
            let d = pos[a].sub(pos[b]);
            let dist = kahan_norm(d).max(0.01);
            let f = d.mul(dist / k);
            disp[a] = disp[a].sub(f);
            disp[b] = disp[b].add(f);
        }
        for i in 0..n {
            let length = kahan_norm(disp[i]).max(0.01);
            pos[i] = pos[i].add(disp[i].mul(t / length));
        }
        t -= dt;
    }
    rescale(Placed::of(pos), scale)
}

/// Stress majorization on the path lengths (the energy of networkx's `kamada_kawai_layout`).
fn kamada_kawai(n: usize, edges: &[(usize, usize)], scale: f64) -> Placed {
    if n <= 2 {
        return circular(n, scale);
    }
    let raw = distances(n, edges);
    let far = raw.iter().flatten().filter(|d| d.is_finite()).fold(1.0_f64, |a, &d| a.max(d)) + 1.0;
    let d: Vec<Vec<f64>> = raw
        .iter()
        .map(|row| row.iter().map(|&x| if x.is_finite() { x } else { far }).collect())
        .collect();
    let mut pos: Vec<P> = (0..n).map(|i| on_circle(i, n, 1.0, 0.0)).collect();
    for _ in 0..200 {
        for i in 0..n {
            let (mut sx, mut sy, mut sw) = (0.0, 0.0, 0.0);
            for j in 0..n {
                if i == j {
                    continue;
                }
                let dij = d[i][j];
                let w = 1.0 / (dij * dij);
                let pj = pos[j];
                let delta = pos[i].sub(pj);
                let dist = kahan_norm(delta).max(1e-9);
                sx += w * (pj[0] + (dij * delta[0]) / dist);
                sy += w * (pj[1] + (dij * delta[1]) / dist);
                sw += w;
            }
            pos[i] = [sx / sw, sy / sw];
        }
    }
    rescale(Placed::of(pos), scale)
}

/// The eigenvalues and eigenvectors of a symmetric matrix (Jacobi), by eigenvalue.
fn eigenvectors(a: &[Vec<f64>]) -> Vec<(f64, Vec<f64>)> {
    let n = a.len();
    let mut m = a.to_vec();
    let mut v: Vec<Vec<f64>> =
        (0..n).map(|i| (0..n).map(|j| if i == j { 1.0 } else { 0.0 }).collect()).collect();
    for _ in 0..100 {
        let mut off = 0.0;
        for (p, row) in m.iter().enumerate() {
            for x in &row[p + 1..] {
                off += x.powi(2);
            }
        }
        if off < 1e-18 {
            break;
        }
        for p in 0..n {
            for q in p + 1..n {
                if m[p][q].abs() < 1e-15 {
                    continue;
                }
                let theta = (m[q][q] - m[p][p]) / (2.0 * m[p][q]);
                let sign = if theta < 0.0 { -1.0 } else { 1.0 };
                let t = sign / (theta.abs() + (theta * theta + 1.0).sqrt());
                let c = 1.0 / (t * t + 1.0).sqrt();
                let s = t * c;
                for row in &mut m {
                    let (kp, kq) = (row[p], row[q]);
                    row[p] = c * kp - s * kq;
                    row[q] = s * kp + c * kq;
                }
                for k in 0..n {
                    let (pk, qk) = (m[p][k], m[q][k]);
                    m[p][k] = c * pk - s * qk;
                    m[q][k] = s * pk + c * qk;
                }
                for row in &mut v {
                    let (kp, kq) = (row[p], row[q]);
                    row[p] = c * kp - s * kq;
                    row[q] = s * kp + c * kq;
                }
            }
        }
    }
    let mut out: Vec<(f64, Vec<f64>)> =
        (0..n).map(|i| (m[i][i], v.iter().map(|row| row[i]).collect())).collect();
    out.sort_by(|x, y| x.0.partial_cmp(&y.0).unwrap_or(std::cmp::Ordering::Equal));
    out
}

/// The eigenvectors of the second and third smallest eigenvalues of the Laplacian
/// (networkx's `spectral_layout`).
fn spectral(n: usize, edges: &[(usize, usize)], scale: f64) -> Placed {
    if n <= 2 {
        return circular(n, scale);
    }
    let mut l = vec![vec![0.0; n]; n];
    for &(a, b) in edges {
        if a == b {
            continue;
        }
        for (i, j, w) in [(a, b, -1.0), (b, a, -1.0), (a, a, 1.0), (b, b, 1.0)] {
            l[i][j] += w;
        }
    }
    let e = eigenvectors(&l);
    rescale(Placed::of((0..n).map(|i| [e[1].1[i], e[2].1[i]]).collect()), scale)
}

fn shell(n: usize, scale: f64, shells: &[Vec<usize>], rotate: Option<f64>) -> Placed {
    let mut pos = Placed::new(n);
    if n == 1 {
        pos.set(0, [0.0, 0.0]);
        return pos;
    }
    let count = shells.len() as f64;
    let bump = scale / count;
    let rotate = rotate.unwrap_or(PI / count);
    let mut radius = if shells.first().is_some_and(|s| s.len() == 1) { 0.0 } else { bump };
    let mut first = rotate;
    for nodes in shells {
        for (i, &v) in nodes.iter().enumerate() {
            let theta = (2.0 * PI * i as f64) / nodes.len() as f64 + first;
            pos.set(v, [radius * theta.cos(), radius * theta.sin()]);
        }
        radius += bump;
        first += rotate;
    }
    pos
}

fn spiral(n: usize, scale: f64, resolution: f64) -> Placed {
    rescale(
        Placed::of(
            (0..n)
                .map(|i| {
                    let i = i as f64;
                    [i * (resolution * i).cos(), i * (resolution * i).sin()]
                })
                .collect(),
        ),
        scale,
    )
}

fn partite(n: usize, scale: f64, partitions: &[Vec<usize>]) -> Result<Placed, String> {
    if partitions.is_empty() {
        return Err("the \"partite\" layout needs the partitions".into());
    }
    let rest: Vec<usize> = (0..n).filter(|v| !partitions.iter().any(|p| p.contains(v))).collect();
    let mut layers: Vec<&[usize]> = partitions.iter().map(Vec::as_slice).collect();
    if !rest.is_empty() {
        layers.push(&rest);
    }
    let mut pos = Placed::new(n);
    let count = layers.len() as f64;
    for (i, layer) in layers.iter().enumerate() {
        for (j, &v) in layer.iter().enumerate() {
            pos.set(
                v,
                [i as f64 - (count - 1.0) / 2.0, j as f64 - (layer.len() as f64 - 1.0) / 2.0],
            );
        }
    }
    Ok(rescale(pos, scale))
}

/// Manim's `_tree_layout`: the root on top, each level one unit down.
fn tree(
    n: usize,
    edges: &[(usize, usize)],
    scale: f64,
    o: &LayoutOptions,
) -> Result<Placed, String> {
    let root = o.root.ok_or("the \"tree\" layout needs the root vertex")?;
    if root >= n {
        return Err("the root of the \"tree\" layout is not a vertex of the graph".into());
    }
    let not_tree = || "the \"tree\" layout needs a tree".to_string();
    if edges.len() + 1 != n {
        return Err(not_tree());
    }
    let neighbours = neighbours(n, edges);
    let o_sign = if o.up { 1.0 } else { -1.0 };
    let mut children: Vec<Option<Vec<usize>>> = vec![None; n];
    children[root] = Some(neighbours[root].clone());
    let mut stack: Vec<Vec<usize>> = vec![neighbours[root].clone()];
    let mut stick = vec![root];
    let mut parent: Vec<Option<usize>> = vec![None; n];
    for &c in &neighbours[root] {
        parent[c] = Some(root);
    }
    let mut pos = Placed::new(n);
    let mut obstruction: HashMap<i64, f64> = HashMap::new();
    let level = |y: f64| y as i64;
    let slide = |pos: &mut Placed,
                 obstruction: &mut HashMap<i64, f64>,
                 children: &[Option<Vec<usize>>],
                 v: usize,
                 dx: f64| {
        let mut row = vec![v];
        while !row.is_empty() {
            let mut next = vec![];
            for &u in &row {
                let [x, y] = pos.get(u).unwrap_or([0.0, 0.0]);
                pos.set(u, [x + dx, y]);
                let o = obstruction.get(&level(y)).copied().unwrap_or(0.0);
                obstruction.insert(level(y), (x + dx + 1.0).max(o));
                next.extend(children[u].iter().flatten());
            }
            row = next;
        }
    };
    while let Some(top) = stack.last_mut() {
        let Some(t) = top.pop() else {
            let p = stick.pop().unwrap_or(root);
            stack.pop();
            let cp = children[p].clone().unwrap_or_default();
            let y = o_sign * stack.len() as f64;
            if cp.is_empty() {
                pos.set(p, [obstruction.get(&level(y)).copied().unwrap_or(0.0), y]);
                obstruction.insert(level(y), pos.get(p).map_or(0.0, |q| q[0]) + 1.0);
            } else {
                let mut x = cp.iter().fold(0.0, |a, &c| a + pos.get(c).map_or(0.0, |q| q[0]))
                    / cp.len() as f64;
                pos.set(p, [x, y]);
                let ox = obstruction.get(&level(y)).copied().unwrap_or(0.0);
                if x < ox {
                    slide(&mut pos, &mut obstruction, &children, p, ox - x);
                    x = ox;
                }
                obstruction.insert(level(y), x + 1.0);
            }
            continue;
        };
        if children[t].is_some() {
            return Err(not_tree());
        }
        let pt = parent[t];
        let ct: Vec<usize> = neighbours[t].iter().copied().filter(|&u| Some(u) != pt).collect();
        for &c in &ct {
            parent[c] = Some(t);
        }
        children[t] = Some(ct.clone());
        stack.push(ct);
        stick.push(t);
    }
    let ps: Vec<P> = pos.order.iter().filter_map(|&v| pos.get(v)).collect();
    let fold =
        |f: fn(f64, f64) -> f64, i: usize, from: f64| ps.iter().fold(from, |a, p| f(a, p[i]));
    let (x_min, x_max) = (fold(f64::min, 0, f64::INFINITY), fold(f64::max, 0, f64::NEG_INFINITY));
    let (y_min, y_max) = (fold(f64::min, 1, f64::INFINITY), fold(f64::max, 1, f64::NEG_INFINITY));
    let center = [(x_min + x_max) / 2.0, (y_min + y_max) / 2.0];
    let (width, height) = (x_max - x_min, y_max - y_min);
    let sf = match o.vertex_spacing {
        Some(s) => s,
        None if width > 0.0 || height > 0.0 => {
            let k = (2.0 * scale) / width.max(height);
            [k, k]
        }
        None => [1.0, 1.0],
    };
    for v in pos.order.clone() {
        if let Some([x, y]) = pos.get(v) {
            pos.set(v, [(x - center[0]) * sf[0], (y - center[1]) * sf[1]]);
        }
    }
    Ok(pos)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn options() -> LayoutOptions {
        LayoutOptions {
            scale: 2.0,
            shells: vec![],
            rotate: None,
            resolution: 0.35,
            up: false,
            vertex_spacing: None,
            partitions: vec![],
            root: None,
            iterations: 50,
        }
    }

    const PATH: [(usize, usize); 3] = [(0, 1), (1, 2), (2, 3)];

    fn close(a: &[P], b: &[P]) {
        assert_eq!(a.len(), b.len());
        for (p, q) in a.iter().zip(b) {
            assert!((p[0] - q[0]).abs() < 1e-9 && (p[1] - q[1]).abs() < 1e-9, "{a:?} != {b:?}");
        }
    }

    /// The largest coordinate of a rescaled layout is its scale, about the centre.
    fn fills_scale(ps: &[P]) {
        let lim = ps.iter().map(|p| p[0].abs().max(p[1].abs())).fold(0.0, f64::max);
        assert!((lim - 2.0).abs() < 1e-9, "{ps:?}");
    }

    #[test]
    fn circular_is_a_circle() {
        let ps = positions(4, &PATH, Layout::Circular, &options()).unwrap();
        close(&ps, &[[2.0, 0.0], [0.0, 2.0], [-2.0, 0.0], [0.0, -2.0]]);
    }

    #[test]
    fn spring_and_kamada_kawai_spread_a_path() {
        for layout in [Layout::Spring, Layout::KamadaKawai, Layout::Spectral] {
            let ps = positions(4, &PATH, layout, &options()).unwrap();
            fills_scale(&ps);
            // The ends of the path are the farthest apart.
            let d = |a: usize, b: usize| ps[a].sub(ps[b]).norm();
            assert!(d(0, 3) > d(0, 1) && d(0, 3) > d(1, 2), "{layout:?}: {ps:?}");
        }
    }

    #[test]
    fn random_is_the_same_on_every_run() {
        let a = positions(3, &[], Layout::Random, &options()).unwrap();
        assert_eq!(a, positions(3, &[], Layout::Random, &options()).unwrap());
        assert!(a.iter().all(|p| p[0].abs() <= 2.0 && p[1].abs() <= 2.0));
        assert!((a[0][0] - (2.0 * 0.26642920868471265 - 1.0) * 2.0).abs() < 1e-15);
    }

    #[test]
    fn shell_puts_rings_around_the_centre() {
        let o = LayoutOptions { shells: vec![vec![0], vec![1, 2, 3]], ..options() };
        let ps = positions(4, &PATH, Layout::Shell, &o).unwrap();
        assert_eq!(ps[0], [0.0, 0.0]);
        for p in &ps[1..] {
            assert!((p.norm() - 1.0).abs() < 1e-12);
        }
    }

    #[test]
    fn spiral_turns_out() {
        let ps = positions(5, &[], Layout::Spiral, &options()).unwrap();
        fills_scale(&ps);
    }

    #[test]
    fn partite_puts_the_sets_in_columns() {
        let o = LayoutOptions { partitions: vec![vec![0, 1]], ..options() };
        let ps = positions(4, &PATH, Layout::Partite, &o).unwrap();
        close(&ps, &[[-2.0, -2.0], [-2.0, 2.0], [2.0, -2.0], [2.0, 2.0]]);
        assert!(positions(4, &PATH, Layout::Partite, &options()).is_err());
    }

    #[test]
    fn tree_puts_the_root_on_top() {
        let edges = [(0, 1), (0, 2), (1, 3)];
        let o = LayoutOptions { root: Some(0), ..options() };
        let ps = positions(4, &edges, Layout::Tree, &o).unwrap();
        close(&ps, &[[0.0, 2.0], [1.0, 0.0], [-1.0, 0.0], [1.0, -2.0]]);
        assert!(positions(4, &edges, Layout::Tree, &options()).is_err());
        assert!(positions(4, &PATH[..2], Layout::Tree, &o).is_err());
        // A cycle with as many edges as a tree.
        let cycle = [(1, 2), (2, 3), (3, 1)];
        let o = LayoutOptions { root: Some(1), ..options() };
        assert!(positions(4, &cycle, Layout::Tree, &o).is_err());
    }
}
