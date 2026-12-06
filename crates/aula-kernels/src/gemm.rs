//! The one dense matrix product. `aula-tts` calls it for every linear layer, convolution, and
//! attention score. The tagger calls this same function. Do not add a second product.
//!
//! Weight packing lives in [`crate::gemm_pack`]. This file keeps the multiply and the add order.

use std::alloc::{Allocator, Global};

use crate::gemm_pack::{PANEL_ROWS, STRIP, pack_a_rows, packed_len, panels_match_blocks};
use crate::simd::V4;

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

/// K in blocks of `size` (the last one shorter).
pub fn blocks(k: usize, size: usize) -> Vec<usize> {
    let mut out = Vec::new();
    write_blocks(k, size, &mut out);
    out
}

/// Writes [`blocks`] into `out` and returns how many were written.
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

/// Writes [`blocks`] into `out`. When `out` already has room, this does not allocate.
pub fn write_blocks(k: usize, size: usize, out: &mut Vec<usize>) {
    let count = k.div_ceil(size.max(1));
    if out.len() < count {
        out.resize(count, 0);
    }
    let n = fill_blocks(k, size, out);
    out.truncate(n);
}

const R: usize = PANEL_ROWS;
const L: usize = STRIP;

/// How `gemm` adds along K.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum SumOrder {
    /// Each K block sums from zero. Then C = S0, then C = Sj + C.
    /// This is the duration model's order.
    Block,
    /// Four partial sums over the whole of K, then (s0 + s1) + (s2 + s3).
    /// This is the tagger's old dot order.
    Four,
}

/// Work space for one `gemm`. Size it once, at load. One inference does not grow it.
///
/// It holds the block sums (or the four partial sums) and the K tile. Callers write a tile
/// before they read it.
pub struct GemmScratch<A: Allocator = Global> {
    acc: Vec<V4, A>,
    xa: Vec<f32, A>,
    strips: usize,
    block: usize,
}

impl Default for GemmScratch<Global> {
    fn default() -> Self {
        Self::new(1, 1)
    }
}

impl GemmScratch<Global> {
    /// Space for `strips` column strips and a K block of `block` steps.
    /// The accumulator also holds the four partial sums of [`SumOrder::Four`].
    /// The memory comes from the system allocator.
    pub fn new(strips: usize, block: usize) -> Self {
        Self::new_in(strips, block, Global)
    }
}

impl<A: Allocator + Clone> GemmScratch<A> {
    /// An empty work space. It does not allocate. [`GemmScratch::new_in`] gives it bytes.
    pub fn empty(alloc: A) -> Self {
        Self { acc: Vec::new_in(alloc.clone()), xa: Vec::new_in(alloc), strips: 1, block: 1 }
    }

    /// Space for `strips` column strips and a K block of `block` steps, taken from `alloc`.
    /// The accumulator also holds the four partial sums of [`SumOrder::Four`].
    pub fn new_in(strips: usize, block: usize, alloc: A) -> Self {
        let strips = strips.max(1);
        let block = block.max(1);
        // partial * strip * row * half. Four partials, four rows, two halves.
        let acc_len = strips * 4 * R * 2;
        let mut acc = Vec::with_capacity_in(acc_len, alloc.clone());
        acc.resize(acc_len, V4::zero());
        let mut xa = Vec::with_capacity_in(block * R, alloc);
        xa.resize(block * R, 0.0);
        Self { acc, xa, strips, block }
    }

    /// Floats in the work space (each `V4` is four floats).
    pub fn floats(&self) -> usize {
        self.xa.len() + self.acc.len() * 4
    }
}

/// y [rows, n] = x [rows, k] w [k, n] with w packed ([`crate::gemm_pack::pack`]), in the K blocks
/// `sizes` (their sum is k) when `order` is [`SumOrder::Block`]: each block summed from +0 in the
/// order of k, the block sums chained as C = S0, then C = Sj + C.
/// [`SumOrder::Four`] ignores `sizes` and adds (s0 + s1) + (s2 + s3) over the whole of K.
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
    order: SumOrder,
    scratch: &mut GemmScratch<A>,
) {
    if rows == 0 || n == 0 {
        return;
    }
    let strips = n.div_ceil(L);
    assert!(strips <= scratch.strips, "gemm scratch has too few column strips");
    if order == SumOrder::Block {
        let max_block = sizes.iter().copied().max().unwrap_or(0);
        assert!(max_block <= scratch.block, "gemm scratch K tile is too short");
    }
    let x = &x[..rows * k];
    let y = &mut y[..rows * n];
    let w = &w[..packed_len(k, n)];
    let xa = &mut scratch.xa;
    let acc = &mut scratch.acc;
    match order {
        SumOrder::Block => block_rows(x, rows, k, w, n, sizes, bias, add, y, xa, acc, strips),
        SumOrder::Four => four_rows(x, rows, k, w, n, bias, add, y, acc, strips),
    }
}

/// The same product as [`gemm`] with [`SumOrder::Block`], but `w` comes from
/// [`crate::gemm_pack::pack_panels`] for `block`.
///
/// The float add order matches [`gemm`] on the strip pack of the same weights. The hot loop reads
/// contiguous panels in K-block order (ruy / XNNPACK packing).
pub fn gemm_panels<A: Allocator>(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    block: usize,
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    scratch: &mut GemmScratch<A>,
) {
    if rows == 0 || n == 0 {
        return;
    }
    assert!(
        panels_match_blocks(k, block, sizes),
        "panel gemm sizes must match pack_panels block size"
    );
    let strips = n.div_ceil(L);
    assert!(strips <= scratch.strips, "gemm scratch has too few column strips");
    let max_block = sizes.iter().copied().max().unwrap_or(0);
    assert!(max_block <= scratch.block, "gemm scratch K tile is too short");
    let x = &x[..rows * k];
    let y = &mut y[..rows * n];
    let w = &w[..packed_len(k, n)];
    let xa = &mut scratch.xa;
    let acc = &mut scratch.acc;
    block_rows_panels(x, rows, k, w, n, sizes, bias, add, y, xa, acc, strips);
}

fn block_rows(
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
) {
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

fn block_rows_panels(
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
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => block_group_panels::<4>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            3 => block_group_panels::<3>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            2 => block_group_panels::<2>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
            _ => block_group_panels::<1>(x, r0, k, w, n, sizes, bias, add, y, xa, acc, strips),
        }
        r0 += count;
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
        pack_a_rows::<COUNT>(x, r0, k, k0, size, xa);
        let xb = &xa[..size * R];
        for s in 0..strips {
            let strip = &w[s * k * L..(s + 1) * k * L];
            let wb = &strip[k0 * L..(k0 + size) * L];
            accumulate_strip::<COUNT>(xb, wb, b, s, acc);
        }
        k0 += size;
    }
    store_strips::<COUNT>(n, bias, add, y, r0, acc, strips);
}

fn block_group_panels<const COUNT: usize>(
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
    let mut w_at = 0;
    for (b, &size) in sizes.iter().enumerate() {
        pack_a_rows::<COUNT>(x, r0, k, k0, size, xa);
        let xb = &xa[..size * R];
        for s in 0..strips {
            let wb = &w[w_at..w_at + size * L];
            w_at += size * L;
            accumulate_strip::<COUNT>(xb, wb, b, s, acc);
        }
        k0 += size;
    }
    store_strips::<COUNT>(n, bias, add, y, r0, acc, strips);
}

/// One strip of the Block micro-kernel. Same mul/add tree for strip pack and panel pack.
fn accumulate_strip<const COUNT: usize>(xb: &[f32], wb: &[f32], b: usize, s: usize, acc: &mut [V4]) {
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
        // Layout: strip * row * half. Only the first partial of the four-sum buffer.
        let base = (s * R + r) * 2;
        for (h, lane) in row.iter().enumerate() {
            // C = S0, then C = Sj + C. The new block is the left operand.
            acc[base + h] = if b == 0 { *lane } else { lane.add(acc[base + h]) };
        }
    }
}

fn store_strips<const COUNT: usize>(
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    r0: usize,
    acc: &[V4],
    strips: usize,
) {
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

fn four_rows(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    acc: &mut [V4],
    strips: usize,
) {
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        match count {
            4 => four_group::<4>(x, r0, k, w, n, bias, add, y, acc, strips),
            3 => four_group::<3>(x, r0, k, w, n, bias, add, y, acc, strips),
            2 => four_group::<2>(x, r0, k, w, n, bias, add, y, acc, strips),
            _ => four_group::<1>(x, r0, k, w, n, bias, add, y, acc, strips),
        }
        r0 += count;
    }
}

fn four_group<const COUNT: usize>(
    x: &[f32],
    r0: usize,
    k: usize,
    w: &[f32],
    n: usize,
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
    acc: &mut [V4],
    strips: usize,
) {
    // partial * strip * row * half.
    for p in 0..4 {
        for s in 0..strips {
            for r in 0..COUNT {
                let base = ((p * strips + s) * R + r) * 2;
                acc[base] = V4::zero();
                acc[base + 1] = V4::zero();
            }
        }
    }
    let body = k / 4 * 4;
    let mut kk = 0;
    while kk < body {
        for s in 0..strips {
            let strip = &w[s * k * L..(s + 1) * k * L];
            for p in 0..4 {
                let w8 = &strip[(kk + p) * L..(kk + p + 1) * L];
                let lo = V4::load(w8[..4].try_into().unwrap());
                let hi = V4::load(w8[4..].try_into().unwrap());
                for r in 0..COUNT {
                    let a = V4::splat(x[(r0 + r) * k + kk + p]);
                    let base = ((p * strips + s) * R + r) * 2;
                    acc[base] = acc[base].add(a.mul(lo));
                    acc[base + 1] = acc[base + 1].add(a.mul(hi));
                }
            }
        }
        kk += 4;
    }
    for s in 0..strips {
        let j0 = s * L;
        let width = L.min(n - j0);
        let strip = &w[s * k * L..(s + 1) * k * L];
        for r in 0..COUNT {
            let mut lanes = [V4::zero(); 2];
            for h in 0..2 {
                let part = |p: usize| acc[((p * strips + s) * R + r) * 2 + h];
                // (s0 + s1) + (s2 + s3), then the tail one value at a time.
                let left = part(0).add(part(1));
                let right = part(2).add(part(3));
                let mut sum = left.add(right);
                let mut tail = kk;
                while tail < k {
                    let w8 = &strip[tail * L..(tail + 1) * L];
                    let a = V4::splat(x[(r0 + r) * k + tail]);
                    let lane = if h == 0 {
                        V4::load(w8[..4].try_into().unwrap())
                    } else {
                        V4::load(w8[4..].try_into().unwrap())
                    };
                    sum = sum.add(a.mul(lane));
                    tail += 1;
                }
                lanes[h] = sum;
            }
            store_lane(&lanes[0], &lanes[1], bias, add, j0, &mut y[(r0 + r) * n + j0..][..width]);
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
    use crate::gemm_pack::{pack, pack_panels};

    fn scratch(n: usize, block: usize) -> GemmScratch {
        GemmScratch::new(n.div_ceil(STRIP), block)
    }

    #[test]
    fn stride_rule() {
        assert_eq!(strides(1200, 1202), (128, 128));
        assert_eq!(strides(5, 48).1, 1024);
        assert_eq!(strides(100, 48).1, 64);
        assert_eq!(strides(5000, 7).0, 2048);
        assert_eq!(blocks(640, 256), vec![256, 256, 128]);
        let mut buf = Vec::with_capacity(8);
        write_blocks(640, 256, &mut buf);
        assert_eq!(buf, vec![256, 256, 128]);
    }

    #[test]
    fn gemm_sums_blocks_in_order() {
        // One row, k = 3 in blocks [2, 1]: (x0 w0 + x1 w1) then + x2 w2, then + bias.
        let x = [1e8f32, 1.0, -1e8];
        let w = pack(&[1.0f32, 1.0, 1.0], 3, 1);
        let mut y = [0.0f32];
        let mut s = scratch(1, 4);
        gemm(&x, 1, 3, &w, 1, &[2, 1], Some(&[0.5]), false, &mut y, SumOrder::Block, &mut s);
        assert_eq!(y[0], -1e8 + (1e8 + 1.0) + 0.5);
        let mut y = [0.0f32];
        gemm(&x, 1, 3, &w, 1, &[3], None, false, &mut y, SumOrder::Block, &mut s);
        assert_eq!(y[0], (1e8f32 + 1.0) + -1e8);
    }

    /// Bits of one product, locked on `88761998` before this move.
    #[test]
    fn gemm_output_bits_stay() {
        let x: Vec<f32> = (0..6).map(|i| (i as f32) * 0.5 - 1.0).collect();
        let raw: Vec<f32> = (0..12).map(|i| (i - 5) as f32 * 0.25).collect();
        let w = pack(&raw, 3, 4);
        let mut y = [0.0f32; 8];
        let mut s = scratch(4, 4);
        gemm(
            &x,
            2,
            3,
            &w,
            4,
            &[2, 1],
            Some(&[0.5, -0.25, 0.0, 1.0]),
            false,
            &mut y,
            SumOrder::Block,
            &mut s,
        );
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

    /// Panel pack and strip pack give the same bits for the Block order.
    #[test]
    fn gemm_panels_match_strip_bits() {
        let cases = [
            (5usize, 7, 11, 4usize),
            (9, 192, 576, 256),
            (17, 640, 192, 256),
            (3, 48, 64, 32),
            (8, 576, 128, 256),
        ];
        for (rows, k, n, block) in cases {
            let raw: Vec<f32> = (0..k * n).map(|i| (i as i32 - 9) as f32 * 0.03125).collect();
            let x: Vec<f32> = (0..rows * k).map(|i| (i as f32) * 0.015625 - 0.5).collect();
            let bias: Vec<f32> = (0..n).map(|i| (i as f32) * 0.125 - 1.0).collect();
            let sizes = blocks(k, block);
            let strip = pack(&raw, k, n);
            let panels = pack_panels(&raw, k, n, block);
            let mut y_strip = vec![0.25f32; rows * n];
            let mut y_panels = y_strip.clone();
            let mut s = scratch(n, block.max(1));
            gemm(
                &x,
                rows,
                k,
                &strip,
                n,
                &sizes,
                Some(&bias),
                true,
                &mut y_strip,
                SumOrder::Block,
                &mut s,
            );
            gemm_panels(
                &x, rows, k, &panels, n, block, &sizes, Some(&bias), true, &mut y_panels, &mut s,
            );
            assert_eq!(
                y_panels.iter().map(|v| v.to_bits()).collect::<Vec<_>>(),
                y_strip.iter().map(|v| v.to_bits()).collect::<Vec<_>>(),
                "rows={rows} k={k} n={n} block={block}"
            );
        }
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
        let mut s = scratch(n, 8);
        gemm(&x, rows, k, &w, n, &sizes, Some(&bias), true, &mut all, SumOrder::Block, &mut s);
        for r in 0..rows {
            let mut one = vec![0.0f32; n];
            gemm(
                &x[r * k..(r + 1) * k],
                1,
                k,
                &w,
                n,
                &sizes,
                Some(&bias),
                true,
                &mut one,
                SumOrder::Block,
                &mut s,
            );
            assert_eq!(&all[r * n..(r + 1) * n], &one[..], "row {r}");
        }
    }

    /// The four-sum order matches a scalar dot: (s0 + s1) + (s2 + s3), then the tail.
    #[test]
    fn four_sum_matches_scalar_dot() {
        let (k, n) = (10usize, 6);
        let raw: Vec<f32> = (0..k * n).map(|i| (i as i32 - 3) as f32 * 0.25).collect();
        let w = pack(&raw, k, n);
        let x: Vec<f32> = (0..k).map(|i| (i as f32) * 0.5 - 1.0).collect();
        let mut y = [0.0f32; 6];
        let mut s = scratch(n, 16);
        gemm(
            &x,
            1,
            k,
            &w,
            n,
            &[k],
            Some(&[0.5, -0.25, 0.0, 1.0, 0.125, -1.0]),
            false,
            &mut y,
            SumOrder::Four,
            &mut s,
        );
        for j in 0..n {
            let mut part = [0.0f32; 4];
            let body = k / 4 * 4;
            for kk in 0..body {
                part[kk % 4] += x[kk] * raw[kk * n + j];
            }
            let mut expect = (part[0] + part[1]) + (part[2] + part[3]);
            for kk in body..k {
                expect += x[kk] * raw[kk * n + j];
            }
            let bias = [0.5f32, -0.25, 0.0, 1.0, 0.125, -1.0][j];
            assert_eq!(y[j], expect + bias, "col {j}");
        }
    }

    /// Release speed of strip pack vs panel pack on duration shapes.
    /// `cargo test --release -p aula-kernels panel_pack_speed -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn panel_pack_speed() {
        use std::time::Instant;
        let shapes = [
            ("qkv", 128usize, 192usize, 576usize, 256usize),
            ("out", 128, 192, 192, 256),
            ("expand", 128, 192, 640, 256),
            ("project", 128, 640, 192, 256),
            ("conv1", 128, 576, 128, 256),
            ("attn_score", 64, 48, 128, 64),
        ];
        for (name, rows, k, n, block) in shapes {
            let raw: Vec<f32> = (0..k * n).map(|i| (i % 17) as f32 * 0.01).collect();
            let x: Vec<f32> = (0..rows * k).map(|i| (i % 13) as f32 * 0.01).collect();
            let bias = vec![0.1f32; n];
            let sizes = blocks(k, block);
            let strip = pack(&raw, k, n);
            let panels = pack_panels(&raw, k, n, block);
            let mut y = vec![0.0f32; rows * n];
            let mut s = scratch(n, block);
            let t0 = Instant::now();
            for _ in 0..200 {
                let _ = pack(&raw, k, n);
            }
            let pack_strip = t0.elapsed() / 200;
            let t0 = Instant::now();
            for _ in 0..200 {
                let _ = pack_panels(&raw, k, n, block);
            }
            let pack_panel = t0.elapsed() / 200;
            for _ in 0..5 {
                gemm(
                    &x, rows, k, &strip, n, &sizes, Some(&bias), false, &mut y, SumOrder::Block,
                    &mut s,
                );
                gemm_panels(
                    &x, rows, k, &panels, n, block, &sizes, Some(&bias), false, &mut y, &mut s,
                );
            }
            let iters = 200u32;
            let t0 = Instant::now();
            for _ in 0..iters {
                gemm(
                    &x, rows, k, &strip, n, &sizes, Some(&bias), false, &mut y, SumOrder::Block,
                    &mut s,
                );
            }
            let strip_t = t0.elapsed() / iters;
            let t0 = Instant::now();
            for _ in 0..iters {
                gemm_panels(
                    &x, rows, k, &panels, n, block, &sizes, Some(&bias), false, &mut y, &mut s,
                );
            }
            let panel_t = t0.elapsed() / iters;
            println!(
                "{name:12} {rows}x{k}x{n}: strip={:.3}ms panel={:.3}ms ({:.2}x) pack_strip={:.3}ms pack_panel={:.3}ms",
                strip_t.as_secs_f64() * 1e3,
                panel_t.as_secs_f64() * 1e3,
                strip_t.as_secs_f64() / panel_t.as_secs_f64().max(1e-12),
                pack_strip.as_secs_f64() * 1e3,
                pack_panel.as_secs_f64() * 1e3,
            );
        }
    }
}
