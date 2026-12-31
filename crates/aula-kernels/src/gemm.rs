//! The one dense matrix product, for each linear layer, convolution and attention score of the models. Do not add a second
//! product.
//!
//! The portable form sums each K block from zero, then C = S0, then C = Sj + C. Multiply and add stay separate
//! `f32` operations, so every target gives the same bits. The wide form ([`crate::cpu`]) has one rounding for a
//! multiply and its add, and it does more rows and columns at a time.

use std::alloc::{Allocator, Global};

use crate::simd::V4;
use crate::{each_rows, wide};

/// MLAS's slice sizes of a non-packed SGEMM (sgemm.cpp and convolve.cpp, one thread):
/// (StrideN, StrideK).
pub fn strides(n: usize, k: usize) -> (usize, usize) {
    let (mut sn, mut sk) = (128, 128);
    if n >= k {
        while sk / 2 >= k {
            sn *= 2;
            sk /= 2;
        }
    } else {
        while sn > 16 && sn / 2 >= n {
            sk *= 2;
            sn /= 2;
        }
    }
    (sn, sk)
}

/// Writes K in blocks of `size` (the last one is shorter) into `out`, and returns how many were written.
/// `out` must already hold one slot per block. This does not allocate.
pub fn fill_blocks(k: usize, size: usize, out: &mut [usize]) -> usize {
    let size = size.max(1);
    let mut n = 0;
    let mut at = 0;
    while at < k {
        assert!(n < out.len(), "the block list is too short");
        out[n] = size.min(k - at);
        n += 1;
        at += size;
    }
    n
}

const R: usize = 4;
/// Columns in one packed strip.
pub(crate) const STRIP: usize = 8;
const L: usize = STRIP;

/// The floats of `pack(k, n)`.
pub(crate) fn packed_len(k: usize, n: usize) -> usize {
    n.div_ceil(L) * k * L
}

/// A weight [k, n] in strips of 8 columns: strip s holds w[kk, 8s..8s + 8] for each kk, zero padded.
pub fn pack(w: &[f32], k: usize, n: usize) -> Vec<f32> {
    let mut out = vec![0.0; packed_len(k, n)];
    for (s, strip) in out.chunks_exact_mut(k * L).enumerate() {
        let width = L.min(n - s * L);
        for kk in 0..k {
            strip[kk * L..kk * L + width]
                .copy_from_slice(&w[kk * n + s * L..kk * n + s * L + width]);
        }
    }
    out
}

/// Work space for one `gemm`. Size it once, at load. One inference does not grow it.
///
/// It holds the block sums and the K tile. Callers write a tile
/// before they read it.
pub struct GemmScratch<A: Allocator = Global> {
    acc: Vec<V4, A>,
    xa: Vec<f32, A>,
    strips: usize,
    block: usize,
}

impl GemmScratch<Global> {
    /// Space for products of at most `columns` columns and K blocks of at most `block` steps.
    /// The memory comes from the system allocator.
    pub fn new(columns: usize, block: usize) -> Self {
        Self::new_in(columns, block, Global)
    }
}

impl<A: Allocator + Clone> GemmScratch<A> {
    /// An empty work space. It does not allocate. [`GemmScratch::new_in`] gives it bytes.
    pub(crate) fn empty(alloc: A) -> Self {
        Self { acc: Vec::new_in(alloc.clone()), xa: Vec::new_in(alloc), strips: 1, block: 1 }
    }

    /// As [`GemmScratch::new`], with the memory of `alloc`.
    pub(crate) fn new_in(columns: usize, block: usize, alloc: A) -> Self {
        let strips = columns.div_ceil(STRIP).max(1);
        let block = block.max(1);
        // strip * row * half.
        let acc_len = strips * R * 2;
        let mut acc = Vec::with_capacity_in(acc_len, alloc.clone());
        acc.resize(acc_len, V4::zero());
        let mut xa = Vec::with_capacity_in(block * R, alloc);
        xa.resize(block * R, 0.0);
        Self { acc, xa, strips, block }
    }
}

/// y [rows, n] = x [rows, k] w [k, n] with w packed (`pack`), in the K blocks `sizes` (their sum is
/// k): each block summed from +0 in the order of k, the block
/// sums chained as C = S0, then C = Sj + C.
/// Then y = bias + y (if any), then y = old y + y (if `add`).
///
/// A group of 4 rows is the fast path. A remainder of 1, 2, or 3 rows computes only those rows.
/// The add order of each written row is the order of that row in the 4-row loop.
pub fn gemm<A: Allocator>(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    scratch: &mut GemmScratch<A>,
) {
    if rows == 0 || n == 0 {
        return;
    }
    let strips = n.div_ceil(L);
    assert!(strips <= scratch.strips, "gemm scratch has too few columns");
    let max_block = sizes.iter().copied().max().unwrap_or(0);
    assert!(max_block <= scratch.block, "gemm scratch K tile is too short");
    let x = &x[..rows * k];
    let y = &mut y[..rows * n];
    let w = &w[..packed_len(k, n)];
    wide!(
        wide_gemm(
            x: &[f32],
            rows: usize,
            k: usize,
            w: &[f32],
            n: usize,
            bias: Option<&[f32]>,
            add: bool,
            y: &mut [f32],
        )
    );
    let another = || Space::Another(GemmScratch::new(n, max_block));
    each_rows(y, n, R, k * n, &mut Space::Own(scratch), another, |space, first, y| {
        let (xa, acc) = space.parts();
        row_groups(&x[first * k..], y.len() / n, k, w, n, sizes, bias, add, y, xa, acc);
    });
}

/// The work space of some rows of a product: that of the caller, or one for another thread.
enum Space<'a, A: Allocator> {
    Own(&'a mut GemmScratch<A>),
    Another(GemmScratch),
}

impl<A: Allocator> Space<'_, A> {
    /// The K tile and the block sums.
    fn parts(&mut self) -> (&mut [f32], &mut [V4]) {
        match self {
            Space::Own(scratch) => (&mut scratch.xa, &mut scratch.acc),
            Space::Another(scratch) => (&mut scratch.xa, &mut scratch.acc),
        }
    }
}

/// The rows of [`gemm`] in the portable form.
fn row_groups(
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
) {
    let strips = n.div_ceil(L);
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group::<4>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            3 => block_group::<3>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            2 => block_group::<2>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            _ => block_group::<1>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
        }
        r0 += count;
    }
}

/// The steps of K that the wide form does at a time: the weights of one tile are then in the first cache of the CPU.
const WIDE_K: usize = 256;
/// The rows of a tile of the wide form: with two strips, its sums use 12 of the 16 registers of AVX2.
const WIDE_ROWS: usize = 6;

/// [`gemm`] in the wide form. The sums start from the bias and the old y.
#[inline(always)]
fn wide_gemm(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
) {
    for row in y.chunks_exact_mut(n) {
        match (bias, add) {
            (Some(bias), true) => row.iter_mut().zip(bias).for_each(|(y, b)| *y += b),
            (Some(bias), false) => row.copy_from_slice(&bias[..n]),
            (None, true) => {}
            (None, false) => row.fill(0.0),
        }
    }
    let strips = n.div_ceil(L);
    let mut k0 = 0;
    while k0 < k {
        let size = WIDE_K.min(k - k0);
        let block = |s: usize| &w[(s * k + k0) * L..(s * k + k0 + size) * L];
        let mut s = 0;
        while s + 2 <= strips {
            wide_rows([block(s), block(s + 1)], x, rows, k, k0, n, s * L, y);
            s += 2;
        }
        if s < strips {
            wide_rows([block(s)], x, rows, k, k0, n, s * L, y);
        }
        k0 += size;
    }
}

/// Adds the products of all rows with the block `w` of `STRIPS` strips to y, from the column `j0`.
#[inline(always)]
fn wide_rows<const STRIPS: usize>(
    w: [&[f32]; STRIPS],
    x: &[f32],
    rows: usize,
    k: usize,
    k0: usize,
    n: usize,
    j0: usize,
    y: &mut [f32],
) {
    let mut r = 0;
    while r < rows {
        let count = WIDE_ROWS.min(rows - r);
        let x = &x[r * k + k0..];
        let y = &mut y[r * n..(r + count) * n];
        match count {
            6 => wide_tile::<6, STRIPS>(w, x, k, n, j0, y),
            5 => wide_tile::<5, STRIPS>(w, x, k, n, j0, y),
            4 => wide_tile::<4, STRIPS>(w, x, k, n, j0, y),
            3 => wide_tile::<3, STRIPS>(w, x, k, n, j0, y),
            2 => wide_tile::<2, STRIPS>(w, x, k, n, j0, y),
            _ => wide_tile::<1, STRIPS>(w, x, k, n, j0, y),
        }
        r += count;
    }
}

/// `a` times `w`, and `sum`: with one rounding.
#[inline(always)]
fn fused(a: f32, w: [f32; L], sum: [f32; L]) -> [f32; L] {
    let mut out = [0.0; L];
    for l in 0..L {
        out[l] = a.mul_add(w[l], sum[l]);
    }
    out
}

/// The tile of `ROWS` rows and `STRIPS` strips.
#[inline(always)]
fn wide_tile<const ROWS: usize, const STRIPS: usize>(
    w: [&[f32]; STRIPS],
    x: &[f32],
    k: usize,
    n: usize,
    j0: usize,
    y: &mut [f32],
) {
    let w = w.map(|w| w.as_chunks::<L>().0);
    let size = w[0].len();
    let w = w.map(|w| &w[..size]);
    let x: [&[f32]; ROWS] = core::array::from_fn(|r| &x[r * k..][..size]);
    let mut sums = [[[0.0f32; L]; STRIPS]; ROWS];
    for i in 0..size {
        // A copy: the compiler then keeps the sums in registers.
        let mut now = sums;
        let w: [[f32; L]; STRIPS] = w.map(|w| w[i]);
        for r in 0..ROWS {
            let a = x[r][i];
            for s in 0..STRIPS {
                now[r][s] = fused(a, w[s], now[r][s]);
            }
        }
        sums = now;
    }
    for (sums, y) in sums.iter().zip(y.chunks_exact_mut(n)) {
        for (y, sum) in y[j0..].iter_mut().zip(sums.as_flattened()) {
            *y += sum;
        }
    }
}

fn block_group<const COUNT: usize>(
    x: &[f32],
    r0: usize,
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
        for s in 0..strips {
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
                // Layout: strip * row * half.
                let base = (s * R + r) * 2;
                for (h, lane) in row.iter().enumerate() {
                    // C = S0, then C = Sj + C. The new block is the left operand.
                    acc[base + h] = if b == 0 { *lane } else { lane.add(acc[base + h]) };
                }
            }
        }
        k0 += size;
    }
    for s in 0..strips {
        let j0 = s * L;
        let width = L.min(n - j0);
        for r in 0..COUNT {
            let base = (s * R + r) * 2;
            store_lane(
                &acc[base],
                &acc[base + 1],
                bias,
                add,
                j0,
                &mut y[(r0 + r) * n + j0..][..width],
            );
        }
    }
}

fn store_lane(lo: &V4, hi: &V4, bias: Option<&[f32]>, add: bool, j0: usize, out: &mut [f32]) {
    let (lo, hi) = (lo.array(), hi.array());
    for (l, slot) in out.iter_mut().enumerate() {
        let mut v = if l < 4 { lo[l] } else { hi[l - 4] };
        if let Some(b) = bias {
            v += b[j0 + l];
        }
        if add {
            v += *slot;
        }
        *slot = v;
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::portable;

    #[test]
    fn stride_rule() {
        assert_eq!(strides(600, 602), (128, 128));
        assert_eq!(strides(5, 48).1, 1024);
        assert_eq!(strides(100, 48).1, 64);
        assert_eq!(strides(5000, 7).0, 2048);
        let mut sizes = [0; 4];
        assert_eq!(fill_blocks(640, 256, &mut sizes), 3);
        assert_eq!(sizes, [256, 256, 128, 0]);
    }

    #[test]
    fn gemm_sums_blocks_in_order() {
        portable(sums_blocks_in_order);
    }

    fn sums_blocks_in_order() {
        // One row, k = 3 in blocks [2, 1]: (x0 w0 + x1 w1) then + x2 w2, then + bias.
        let x = [1e8f32, 1.0, -1e8];
        let w = pack(&[1.0f32, 1.0, 1.0], 3, 1);
        let mut y = [0.0f32];
        let mut s = GemmScratch::new(1, 4);
        gemm(&x, 1, 3, &w, 1, &[2, 1], Some(&[0.5]), false, &mut y, &mut s);
        assert_eq!(y[0], -1e8 + (1e8 + 1.0) + 0.5);
        let mut y = [0.0f32];
        gemm(&x, 1, 3, &w, 1, &[3], None, false, &mut y, &mut s);
        assert_eq!(y[0], (1e8f32 + 1.0) + -1e8);
    }

    /// Bits of one product, locked on `88761998` before this move.
    #[test]
    fn gemm_output_bits_stay() {
        portable(output_bits_stay);
    }

    fn output_bits_stay() {
        let x: Vec<f32> = (0..6).map(|i| (i as f32) * 0.5 - 1.0).collect();
        let raw: Vec<f32> = (0..12).map(|i| (i - 5) as f32 * 0.25).collect();
        let w = pack(&raw, 3, 4);
        let mut y = [0.0f32; 8];
        let mut s = GemmScratch::new(4, 4);
        gemm(&x, 2, 3, &w, 4, &[2, 1], Some(&[0.5, -0.25, 0.0, 1.0]), false, &mut y, &mut s);
        assert_eq!(
            y.map(f32::to_bits),
            [
                1_072_693_248,
                1_061_158_912,
                1_059_061_760,
                1_067_450_368,
                1_061_158_912,
                1_061_158_912,
                1_071_644_672,
                1_080_033_280,
            ]
        );
    }

    /// Each written row matches a one-row product, including a remainder of 1, 2, or 3 rows.
    #[test]
    fn short_rows_match_one_row() {
        let (k, n, rows) = (7usize, 5, 9);
        let raw: Vec<f32> = (0..k * n).map(|i| (i as f32) * 0.17 - 0.4).collect();
        let w = pack(&raw, k, n);
        let x: Vec<f32> = (0..rows * k).map(|i| (i as f32) * 0.05 - 1.0).collect();
        let bias = [0.25f32, -0.5, 0.0, 1.5, -0.125];
        let sizes = [4usize, 3];
        let mut all = vec![0.0f32; rows * n];
        let mut s = GemmScratch::new(n, 8);
        gemm(&x, rows, k, &w, n, &sizes, Some(&bias), true, &mut all, &mut s);
        for r in 0..rows {
            let mut one = vec![0.0f32; n];
            gemm(&x[r * k..(r + 1) * k], 1, k, &w, n, &sizes, Some(&bias), true, &mut one, &mut s);
            assert_eq!(&all[r * n..(r + 1) * n], &one[..], "row {r}");
        }
    }

    /// The wide form gives the sums of the portable one, for each number of rows and columns in a tile.
    #[test]
    fn the_wide_product_is_the_portable_one() {
        let number = |i: usize| (i * 7919 % 1009) as f32 / 1009.0 - 0.5;
        for (rows, k, n) in [(1, 3, 1), (5, 300, 17), (6, 256, 16), (13, 513, 31), (16, 40, 100)] {
            let x: Vec<f32> = (0..rows * k).map(number).collect();
            let w = pack(&(0..k * n).map(|i| number(i + 3)).collect::<Vec<_>>(), k, n);
            let bias: Vec<f32> = (0..n).map(number).collect();
            for (bias, add) in [(None, false), (None, true), (Some(&bias[..]), true)] {
                let product = || {
                    let mut y: Vec<f32> = (0..rows * n).map(number).collect();
                    let mut s = GemmScratch::new(n, 256);
                    let mut sizes = [0; 3];
                    let count = fill_blocks(k, 256, &mut sizes);
                    gemm(&x, rows, k, &w, n, &sizes[..count], bias, add, &mut y, &mut s);
                    y
                };
                for (wide, exact) in product().into_iter().zip(portable(product)) {
                    assert!((wide - exact).abs() < 1e-4, "{rows} {k} {n}: {wide}, {exact}");
                }
            }
        }
    }
}
