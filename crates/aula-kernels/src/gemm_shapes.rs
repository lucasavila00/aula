//! Shape-specialized Block gemm for the common duration-model shapes.
//!
//! Each path keeps the same float add tree as [`super::block_rows`] (MLAS
//! `SumOrder::Block`: each K block from +0, then C = S0, then C = Sj + C).
//! The paths only fix K, N, and the K block list so the compiler can specialize
//! the loops. They do not change multiply or add order.

use crate::gemm::store_lane;
use crate::simd::V4;
use crate::STRIP;

const R: usize = 4;
const L: usize = STRIP;

/// Runs a shape-specialized Block path when `(k, n, sizes)` match a known shape.
/// Returns `true` when this path wrote `y`.
pub(crate) fn try_block_specialized(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
    strips: usize,
) -> bool {
    match (k, n) {
        // 192 / 8 = 24 strips, 576 / 8 = 72, 640 / 8 = 80.
        (192, 192) if sizes == [192] => {
            block_rows_kn::<192, 192, 24>(x, rows, w, bias, add, y, xa, acc);
            true
        }
        (192, 576) if sizes == [192] => {
            block_rows_kn::<192, 576, 72>(x, rows, w, bias, add, y, xa, acc);
            true
        }
        (192, 640) if sizes == [192] => {
            block_rows_kn::<192, 640, 80>(x, rows, w, bias, add, y, xa, acc);
            true
        }
        (640, 192) if sizes == [256, 256, 128] => {
            block_rows_sized::<640, 192, 24, 3>(
                x, rows, w, &[256, 256, 128], bias, add, y, xa, acc,
            );
            true
        }
        (48, _) if sizes == [48] && strips == n.div_ceil(L) => {
            block_rows_k48(x, rows, w, n, bias, add, y, xa, acc, strips);
            true
        }
        (_, 48) if strips == 6 && sizes.iter().copied().sum::<usize>() == k => {
            block_rows_n48(x, rows, k, w, sizes, bias, add, y, xa, acc);
            true
        }
        _ => false,
    }
}

fn block_rows_kn<const K: usize, const N: usize, const STRIPS: usize>(
    x: &[f32],
    rows: usize,
    w: &[f32],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group_one::<4, K, N, STRIPS>(x, r0, w, bias, add, y, xa, acc),
            3 => block_group_one::<3, K, N, STRIPS>(x, r0, w, bias, add, y, xa, acc),
            2 => block_group_one::<2, K, N, STRIPS>(x, r0, w, bias, add, y, xa, acc),
            _ => block_group_one::<1, K, N, STRIPS>(x, r0, w, bias, add, y, xa, acc),
        }
        r0 += count;
    }
}

fn block_rows_sized<const K: usize, const N: usize, const STRIPS: usize, const BLOCKS: usize>(
    x: &[f32],
    rows: usize,
    w: &[f32],
    sizes: &[usize; BLOCKS],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group_sized::<4, K, N, STRIPS, BLOCKS>(x, r0, w, sizes, bias, add, y, xa, acc),
            3 => block_group_sized::<3, K, N, STRIPS, BLOCKS>(x, r0, w, sizes, bias, add, y, xa, acc),
            2 => block_group_sized::<2, K, N, STRIPS, BLOCKS>(x, r0, w, sizes, bias, add, y, xa, acc),
            _ => block_group_sized::<1, K, N, STRIPS, BLOCKS>(x, r0, w, sizes, bias, add, y, xa, acc),
        }
        r0 += count;
    }
}

fn block_rows_k48(
    x: &[f32],
    rows: usize,
    w: &[f32],
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
    strips: usize,
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group_one_var_n::<4, 48>(x, r0, w, n, bias, add, y, xa, acc, strips),
            3 => block_group_one_var_n::<3, 48>(x, r0, w, n, bias, add, y, xa, acc, strips),
            2 => block_group_one_var_n::<2, 48>(x, r0, w, n, bias, add, y, xa, acc, strips),
            _ => block_group_one_var_n::<1, 48>(x, r0, w, n, bias, add, y, xa, acc, strips),
        }
        r0 += count;
    }
}

fn block_rows_n48(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    // N = 48 → 6 strips of 8.
    block_rows_n48_strips::<48, 6>(x, rows, k, w, sizes, bias, add, y, xa, acc);
}

fn block_rows_n48_strips<const N: usize, const STRIPS: usize>(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group_var_k::<4, N, STRIPS>(x, r0, k, w, sizes, bias, add, y, xa, acc),
            3 => block_group_var_k::<3, N, STRIPS>(x, r0, k, w, sizes, bias, add, y, xa, acc),
            2 => block_group_var_k::<2, N, STRIPS>(x, r0, k, w, sizes, bias, add, y, xa, acc),
            _ => block_group_var_k::<1, N, STRIPS>(x, r0, k, w, sizes, bias, add, y, xa, acc),
        }
        r0 += count;
    }
}

/// One K block of size `K`, fixed `N` and `STRIPS`. Same adds as the generic path.
fn block_group_one<const COUNT: usize, const K: usize, const N: usize, const STRIPS: usize>(
    x: &[f32],
    r0: usize,
    w: &[f32],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    for r in 0..COUNT {
        let from = (r0 + r) * K;
        for (i, &v) in x[from..from + K].iter().enumerate() {
            xa[i * R + r] = v;
        }
    }
    let xb = &xa[..K * R];
    // One K block: store each strip sum at once. The bytes match a write through `acc`
    // then a read, because this path has no later block to chain.
    let _ = acc;
    for s in 0..STRIPS {
        let strip = &w[s * K * L..(s + 1) * K * L];
        let wb = &strip[..K * L];
        let mut sum = [[V4::zero(); 2]; COUNT];
        for (w8, x4) in wb.as_chunks::<L>().0.iter().zip(xb.as_chunks::<R>().0) {
            let lo = V4::load(w8[..4].try_into().unwrap());
            let hi = V4::load(w8[4..].try_into().unwrap());
            for (r, slot) in sum.iter_mut().enumerate() {
                let a = V4::splat(x4[r]);
                slot[0] = slot[0].add(a.mul(lo));
                slot[1] = slot[1].add(a.mul(hi));
            }
        }
        let j0 = s * L;
        let width = L.min(N - j0);
        for (r, row) in sum.iter().enumerate() {
            store_lane(
                &row[0],
                &row[1],
                bias,
                add,
                j0,
                &mut y[(r0 + r) * N + j0..][..width],
            );
        }
    }
}

/// Fixed `K` and `N` with a fixed block list. Same adds as the generic path.
fn block_group_sized<
    const COUNT: usize,
    const K: usize,
    const N: usize,
    const STRIPS: usize,
    const BLOCKS: usize,
>(
    x: &[f32],
    r0: usize,
    w: &[f32],
    sizes: &[usize; BLOCKS],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    let mut k0 = 0;
    for (b, &size) in sizes.iter().enumerate() {
        for r in 0..COUNT {
            let from = (r0 + r) * K + k0;
            for (i, &v) in x[from..from + size].iter().enumerate() {
                xa[i * R + r] = v;
            }
        }
        let xb = &xa[..size * R];
        for s in 0..STRIPS {
            let strip = &w[s * K * L..(s + 1) * K * L];
            let wb = &strip[k0 * L..(k0 + size) * L];
            let mut sum = [[V4::zero(); 2]; COUNT];
            for (w8, x4) in wb.as_chunks::<L>().0.iter().zip(xb.as_chunks::<R>().0) {
                let lo = V4::load(w8[..4].try_into().unwrap());
                let hi = V4::load(w8[4..].try_into().unwrap());
                for (r, slot) in sum.iter_mut().enumerate() {
                    let a = V4::splat(x4[r]);
                    slot[0] = slot[0].add(a.mul(lo));
                    slot[1] = slot[1].add(a.mul(hi));
                }
            }
            for (r, row) in sum.iter().enumerate() {
                let base = (s * R + r) * 2;
                for (h, lane) in row.iter().enumerate() {
                    // C = S0, then C = Sj + C. The new block is the left operand.
                    acc[base + h] = if b == 0 { *lane } else { lane.add(acc[base + h]) };
                }
            }
        }
        k0 += size;
    }
    for s in 0..STRIPS {
        let j0 = s * L;
        let width = L.min(N - j0);
        for r in 0..COUNT {
            let base = (s * R + r) * 2;
            store_lane(
                &acc[base],
                &acc[base + 1],
                bias,
                add,
                j0,
                &mut y[(r0 + r) * N + j0..][..width],
            );
        }
    }
}

/// One K block of size `K`, variable `n`. Used for skinny attention scores (K = 48).
fn block_group_one_var_n<const COUNT: usize, const K: usize>(
    x: &[f32],
    r0: usize,
    w: &[f32],
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
    strips: usize,
) {
    for r in 0..COUNT {
        let from = (r0 + r) * K;
        for (i, &v) in x[from..from + K].iter().enumerate() {
            xa[i * R + r] = v;
        }
    }
    let xb = &xa[..K * R];
    let _ = acc;
    for s in 0..strips {
        let strip = &w[s * K * L..(s + 1) * K * L];
        let wb = &strip[..K * L];
        let mut sum = [[V4::zero(); 2]; COUNT];
        for (w8, x4) in wb.as_chunks::<L>().0.iter().zip(xb.as_chunks::<R>().0) {
            let lo = V4::load(w8[..4].try_into().unwrap());
            let hi = V4::load(w8[4..].try_into().unwrap());
            for (r, slot) in sum.iter_mut().enumerate() {
                let a = V4::splat(x4[r]);
                slot[0] = slot[0].add(a.mul(lo));
                slot[1] = slot[1].add(a.mul(hi));
            }
        }
        let j0 = s * L;
        let width = L.min(n - j0);
        for (r, row) in sum.iter().enumerate() {
            store_lane(
                &row[0],
                &row[1],
                bias,
                add,
                j0,
                &mut y[(r0 + r) * n + j0..][..width],
            );
        }
    }
}

/// Fixed `N` and `STRIPS`, variable K and block list. Used for skinny attention values (N = 48).
fn block_group_var_k<const COUNT: usize, const N: usize, const STRIPS: usize>(
    x: &[f32],
    r0: usize,
    k: usize,
    w: &[f32],
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    xa: &mut [f32],
    acc: &mut [V4],
) {
    let mut k0 = 0;
    for (b, &size) in sizes.iter().enumerate() {
        for r in 0..COUNT {
            let from = (r0 + r) * k + k0;
            for (i, &v) in x[from..from + size].iter().enumerate() {
                xa[i * R + r] = v;
            }
        }
        let xb = &xa[..size * R];
        for s in 0..STRIPS {
            let strip = &w[s * k * L..(s + 1) * k * L];
            let wb = &strip[k0 * L..(k0 + size) * L];
            let mut sum = [[V4::zero(); 2]; COUNT];
            for (w8, x4) in wb.as_chunks::<L>().0.iter().zip(xb.as_chunks::<R>().0) {
                let lo = V4::load(w8[..4].try_into().unwrap());
                let hi = V4::load(w8[4..].try_into().unwrap());
                for (r, slot) in sum.iter_mut().enumerate() {
                    let a = V4::splat(x4[r]);
                    slot[0] = slot[0].add(a.mul(lo));
                    slot[1] = slot[1].add(a.mul(hi));
                }
            }
            for (r, row) in sum.iter().enumerate() {
                let base = (s * R + r) * 2;
                for (h, lane) in row.iter().enumerate() {
                    acc[base + h] = if b == 0 { *lane } else { lane.add(acc[base + h]) };
                }
            }
        }
        k0 += size;
    }
    for s in 0..STRIPS {
        let j0 = s * L;
        let width = L.min(N - j0);
        for r in 0..COUNT {
            let base = (s * R + r) * 2;
            store_lane(
                &acc[base],
                &acc[base + 1],
                bias,
                add,
                j0,
                &mut y[(r0 + r) * N + j0..][..width],
            );
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gemm::{GemmScratch, SumOrder, gemm, gemm_block_generic, pack};

    fn scratch(n: usize, block: usize) -> GemmScratch {
        GemmScratch::new(n.div_ceil(L), block)
    }

    fn bits_eq(a: &[f32], b: &[f32]) {
        assert_eq!(a.len(), b.len());
        for (i, (x, y)) in a.iter().zip(b.iter()).enumerate() {
            assert_eq!(x.to_bits(), y.to_bits(), "float {i}");
        }
    }

    fn fill_x(rows: usize, k: usize) -> Vec<f32> {
        (0..rows * k).map(|i| (i as f32) * 0.017 - 0.9).collect()
    }

    fn fill_w(k: usize, n: usize) -> Vec<f32> {
        let raw: Vec<f32> = (0..k * n).map(|i| (i as i32 - 11) as f32 * 0.031).collect();
        pack(&raw, k, n)
    }

    fn compare_shape(rows: usize, k: usize, n: usize, sizes: &[usize], add: bool) {
        let x = fill_x(rows, k);
        let w = fill_w(k, n);
        let bias: Vec<f32> = (0..n).map(|j| (j as f32) * 0.01 - 0.2).collect();
        let mut y_spec = vec![0.125f32; rows * n];
        let mut y_gen = y_spec.clone();
        let mut s = scratch(n, sizes.iter().copied().max().unwrap_or(1));
        gemm(
            &x,
            rows,
            k,
            &w,
            n,
            sizes,
            Some(&bias),
            add,
            &mut y_spec,
            SumOrder::Block,
            &mut s,
        );
        gemm_block_generic(
            &x,
            rows,
            k,
            &w,
            n,
            sizes,
            Some(&bias),
            add,
            &mut y_gen,
            &mut s,
        );
        bits_eq(&y_spec, &y_gen);
    }

    #[test]
    fn specialized_matches_generic_linear_shapes() {
        for rows in [1usize, 3, 4, 7, 64] {
            compare_shape(rows, 192, 192, &[192], false);
            compare_shape(rows, 192, 576, &[192], false);
            compare_shape(rows, 192, 640, &[192], true);
            compare_shape(rows, 640, 192, &[256, 256, 128], true);
        }
    }

    #[test]
    fn specialized_matches_generic_skinny_attention() {
        for rows in [1usize, 4, 17, 64] {
            // Scores: K = 48, N = M (token count).
            for n in [17usize, 48, 100, 256] {
                compare_shape(rows, 48, n, &[48], false);
            }
            // Values: N = 48, K = M.
            for k in [17usize, 48, 100] {
                compare_shape(rows, k, 48, &[k], false);
            }
            compare_shape(rows, 300, 48, &[256, 44], false);
        }
    }

    /// Speed of specialized vs generic on the hot duration shapes.
    /// `cargo test -p aula-kernels specialized_speed --release -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn specialized_speed() {
        use std::hint::black_box;
        use std::time::Instant;
        let shapes: &[(usize, usize, usize, &[usize])] = &[
            (128, 192, 576, &[192]),
            (128, 192, 192, &[192]),
            (128, 192, 640, &[192]),
            (128, 640, 192, &[256, 256, 128]),
            (64, 48, 128, &[48]),
            (64, 128, 48, &[128]),
        ];
        for &(rows, k, n, sizes) in shapes {
            let x = fill_x(rows, k);
            let w = fill_w(k, n);
            let bias: Vec<f32> = (0..n).map(|j| (j as f32) * 0.01).collect();
            let mut y = vec![0.0f32; rows * n];
            let mut s = scratch(n, sizes.iter().copied().max().unwrap_or(1));
            let warm = 50;
            let reps = 800;
            // Alternate pairs so both paths share the same thermal and cache noise.
            for _ in 0..warm {
                gemm(
                    black_box(&x),
                    rows,
                    k,
                    black_box(&w),
                    n,
                    sizes,
                    Some(&bias),
                    false,
                    &mut y,
                    SumOrder::Block,
                    &mut s,
                );
                gemm_block_generic(
                    black_box(&x),
                    rows,
                    k,
                    black_box(&w),
                    n,
                    sizes,
                    Some(&bias),
                    false,
                    &mut y,
                    &mut s,
                );
            }
            let mut spec = std::time::Duration::ZERO;
            let mut generic = std::time::Duration::ZERO;
            for _ in 0..reps {
                let t0 = Instant::now();
                gemm(
                    black_box(&x),
                    rows,
                    k,
                    black_box(&w),
                    n,
                    sizes,
                    Some(&bias),
                    false,
                    &mut y,
                    SumOrder::Block,
                    &mut s,
                );
                spec += t0.elapsed();
                black_box(&y);
                let t1 = Instant::now();
                gemm_block_generic(
                    black_box(&x),
                    rows,
                    k,
                    black_box(&w),
                    n,
                    sizes,
                    Some(&bias),
                    false,
                    &mut y,
                    &mut s,
                );
                generic += t1.elapsed();
                black_box(&y);
            }
            let ratio = generic.as_secs_f64() / spec.as_secs_f64().max(1e-12);
            println!(
                "{rows}x{k}x{n}: specialized {:?}, generic {:?}, speedup {ratio:.3}x",
                spec / reps,
                generic / reps
            );
        }
    }

    #[test]
    fn dispatch_rejects_unknown_block_list() {
        let x = fill_x(4, 192);
        let w = fill_w(192, 192);
        let mut y = vec![0.0f32; 4 * 192];
        let mut s = scratch(192, 192);
        // Wrong block list for K = 192: specialized path must not run; generic still works.
        gemm(
            &x,
            4,
            192,
            &w,
            192,
            &[128, 64],
            None,
            false,
            &mut y,
            SumOrder::Block,
            &mut s,
        );
        let mut y2 = vec![0.0f32; 4 * 192];
        gemm_block_generic(&x, 4, 192, &w, 192, &[128, 64], None, false, &mut y2, &mut s);
        bits_eq(&y, &y2);
    }
}
