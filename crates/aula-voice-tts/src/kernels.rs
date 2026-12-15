//! The kernels of the body: convolutions, rotary attention, the transformer stack and the duration
//! predictor. The matrix product, `pack`, `strides`, `blocks`, the Welford layer norm and GELU live
//! in `aula-kernels`. Call those functions. Do not copy them back into this file.
//! Rows are time steps: x [rows, channels], row-major.
//!
//! Each output value follows the order of operations of ONNX Runtime 1.31.1 (MLAS, one thread,
//! graph optimizations disabled), as packages/engine/test/parity/reference.ts shows them:
//!
//! - a matrix product sums each block of K from +0 in the order of k, and chains the block sums as
//!   C = S0, then C = Sj + C; then it adds the bias, then the residual;
//! - a convolution is a matrix product over its im2col columns (index ci * kernel + kx);
//! - layer norm uses Welford's mean and M2 in float32;
//! - the softmax uses MLAS's exp and its four lane sums.
//!
//! The kernels keep this order. A full group is 4 rows and 8 columns. A short group computes
//! only its real rows.

use std::alloc::Allocator;

use crate::mlas::{gelu, softmax_exp, softmax_exp4};
use crate::simd::V4;
use crate::tables::INVERSE_FREQUENCIES;
use crate::weights::{CHANNELS, FEEDFORWARD, HEAD_KERNEL, KERNEL};

pub use aula_kernels::layer_norm_welford as layer_norm;
pub use aula_kernels::{
    Arena, GemmScratch, SumOrder, fill_blocks, gemm, pack, packed_len, strides,
};

/// The attention heads of a transformer block (`heads` of config.json).
pub(crate) const HEADS: usize = 4;
const WIDTH: usize = CHANNELS / HEADS;
const _: () = assert!(WIDTH == 48, "the rotary table (tables.rs) is for a head width of 48");
const PAIRS: usize = WIDTH / 2;
// The depthwise convolution below adds 7 taps (`kernel` and `head_kernel` of config.json).
const _: () = assert!(KERNEL == 7 && HEAD_KERNEL == 7);
/// The K block of a matrix product with a constant (packed) weight.
pub const PACKED_K: usize = 256;
/// Columns in one packed strip. This is `aula_kernels::STRIP`.
const L: usize = aula_kernels::STRIP;

/// A buffer of at least `n` floats from `v` (it grows and never shrinks). The values are those of the
/// last use: callers write before they read.
pub fn take<A: Allocator>(v: &mut Vec<f32, A>, n: usize) -> &mut [f32] {
    if v.len() < n {
        v.resize(n, 0.0);
    }
    &mut v[..n]
}

/// A linear layer (MatMul with a constant weight, then Add of the bias): y = x w + b, or y += x w + b.
/// `w` is packed (`pack`).
pub fn linear<A: Allocator>(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    b: &[f32],
    n: usize,
    y: &mut [f32],
    add: bool,
    scratch: &mut GemmScratch<A>,
) {
    // The longest K in this model is 903, so 16 blocks of 256 cover every linear layer.
    let mut sizes = [0usize; 16];
    let count = fill_blocks(k, PACKED_K, &mut sizes);
    gemm(x, rows, k, w, n, &sizes[..count], Some(b), add, y, SumOrder::Block, scratch);
}

/// The weight of a convolution [kernel, in, out] in im2col order [in * kernel + kx, out], packed.
pub fn im2col_weight(w: &[f32], kernel: usize, cin: usize, cout: usize) -> Vec<f32> {
    let mut out = vec![0.0; kernel * cin * cout];
    for kx in 0..kernel {
        for ci in 0..cin {
            let from = (kx * cin + ci) * cout;
            let to = (ci * kernel + kx) * cout;
            out[to..to + cout].copy_from_slice(&w[from..from + cout]);
        }
    }
    pack(&out, kernel * cin, cout)
}

/// A 1-D convolution over time, zero padded (Conv, not depthwise): x [rows, cin], w in im2col order
/// (`im2col_weight`), b [cout], y [rows, cout]. `columns` is work space.
pub fn conv<A: Allocator, B: Allocator>(
    x: &[f32],
    rows: usize,
    cin: usize,
    w: &[f32],
    b: &[f32],
    cout: usize,
    kernel: usize,
    y: &mut [f32],
    columns: &mut Vec<f32, A>,
    scratch: &mut GemmScratch<B>,
) {
    let k = cin * kernel;
    let half = kernel / 2;
    let cols = take(columns, rows * k);
    for o in 0..rows {
        let col = &mut cols[o * k..(o + 1) * k];
        for kx in 0..kernel {
            let s = o + kx;
            if s < half || s - half >= rows {
                for ci in 0..cin {
                    col[ci * kernel + kx] = 0.0;
                }
            } else {
                let row = &x[(s - half) * cin..(s - half + 1) * cin];
                for (ci, &v) in row.iter().enumerate() {
                    col[ci * kernel + kx] = v;
                }
            }
        }
    }
    conv_gemm(cols, rows, k, w, cout, Some(b), y, scratch);
}

/// MlasConv's matrix product of the im2col columns `cols` [rows, k] with `w` (packed [k, cout]):
/// y [rows, cout]. The rows are the output positions.
pub fn conv_gemm<A: Allocator>(
    cols: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    cout: usize,
    b: Option<&[f32]>,
    y: &mut [f32],
    scratch: &mut GemmScratch<A>,
) {
    if cout > rows {
        // One MlasGemm. The longest convolution K in this model is under 2048 steps.
        let mut sizes = [0usize; 2048];
        let count = fill_blocks(k, strides(rows, k).1, &mut sizes);
        gemm(cols, rows, k, w, cout, &sizes[..count], b, false, y, SumOrder::Block, scratch);
        return;
    }
    // MlasConvOperation: slices of N (the time steps) and K by the stride rule; each slice's
    // MlasSgemmOperation splits K again by the rule of its own sizes.
    let (sn, sk) = strides(rows, k);
    let mut start = 0;
    while start < rows {
        let count_n = sn.min(rows - start);
        let mut sizes = [0usize; 2048];
        let mut n_sizes = 0;
        let mut k0 = 0;
        while k0 < k {
            let count_k = sk.min(k - k0);
            let inner = strides(count_n, count_k).1;
            n_sizes += fill_blocks(count_k, inner, &mut sizes[n_sizes..]);
            k0 += sk;
        }
        gemm(
            &cols[start * k..],
            count_n,
            k,
            w,
            cout,
            &sizes[..n_sizes],
            b,
            false,
            &mut y[start * cout..],
            SumOrder::Block,
            scratch,
        );
        start += sn;
    }
}

/// A depthwise convolution over time with kernel 7, zero padded: x, y [rows, c], w [7, c], b [c].
/// The order of MLAS's GEMV: w0 x0, then taps 1 to 4 one by one (the last rows % 4 outputs of each
/// slice of 2048 add them as ((w1 x1 + w2 x2) + w3 x3) + w4 x4), then taps 5 and 6, then the bias.
pub fn depthwise<A: Allocator>(
    x: &[f32],
    rows: usize,
    c: usize,
    w: &[f32],
    b: &[f32],
    y: &mut [f32],
    zeros: &mut Vec<f32, A>,
) {
    // Only ever resized with zeros: never written.
    let zero = &take(zeros, c)[..];
    let (slice, _) = strides(rows, 7);
    for o in 0..rows {
        let start = o / slice * slice;
        let count = slice.min(rows - start);
        let tail = o - start >= count - count % 4;
        let tap = |k: usize| -> (&[f32], &[f32]) {
            let s = o + k;
            let row =
                if s < 3 || s - 3 >= rows { &zero[..c] } else { &x[(s - 3) * c..(s - 2) * c] };
            (&w[k * c..(k + 1) * c], row)
        };
        let taps: [(&[f32], &[f32]); 7] = core::array::from_fn(tap);
        let out = &mut y[o * c..(o + 1) * c];
        for ch in 0..c {
            let t = |k: usize| taps[k].0[ch] * taps[k].1[ch];
            let mut acc = t(0);
            if tail {
                acc += ((t(1) + t(2)) + t(3)) + t(4);
            } else {
                acc += t(1);
                acc += t(2);
                acc += t(3);
                acc += t(4);
            }
            acc += t(5);
            acc += t(6);
            out[ch] = acc + b[ch];
        }
    }
}

/// `layer_norm` from x to y. The norm itself is `aula_kernels::layer_norm_welford`.
pub fn layer_norm_to(x: &[f32], rows: usize, c: usize, w: &[f32], b: &[f32], y: &mut [f32]) {
    y[..rows * c].copy_from_slice(&x[..rows * c]);
    layer_norm(y, rows, c, w, b);
}

// --- Rotary attention ------------------------------------------------------------------------------

/// The rotary table of `rows` positions: cos [rows, PAIRS], then sin [rows, PAIRS]. The angle is
/// position * inverse frequency in float32; cos and sin are musl's.
fn rotary_table(rows: usize, table: &mut [f32]) {
    let (cos, sin) = table[..2 * rows * PAIRS].split_at_mut(rows * PAIRS);
    for t in 0..rows {
        for i in 0..PAIRS {
            let angle = t as f32 * f32::from_bits(INVERSE_FREQUENCIES[i]);
            cos[t * PAIRS + i] = libm::cosf(angle);
            sin[t * PAIRS + i] = libm::sinf(angle);
        }
    }
}

/// MLAS's softmax of one row, in place: exp(x - max), the sum in four lanes, (l0 + l2) + (l1 + l3),
/// then the tail; times 1 / sum.
fn softmax(row: &mut [f32]) {
    let d = row.len();
    let mut top = f32::NEG_INFINITY;
    for &v in row.iter() {
        if v > top {
            top = v;
        }
    }
    let shift = -top;
    let (chunks, rest) = row.as_chunks_mut::<4>();
    for chunk in chunks {
        let v = V4::load(chunk).add(V4::splat(shift));
        chunk.copy_from_slice(&softmax_exp4(v).array());
    }
    for v in rest {
        *v = softmax_exp(*v + shift);
    }
    let body = if d >= 4 { d / 4 * 4 } else { 0 };
    let mut sum = 0.0f32;
    if body > 0 {
        let mut lanes = [0.0f32; 4];
        for chunk in row[..body].as_chunks::<4>().0 {
            for l in 0..4 {
                lanes[l] += chunk[l];
            }
        }
        sum = (lanes[0] + lanes[2]) + (lanes[1] + lanes[3]);
    }
    for &v in &row[body..] {
        sum += v;
    }
    let scale = 1.0 / sum;
    for v in row.iter_mut() {
        *v *= scale;
    }
}

/// The work space of the transformer stacks. The buffers share one [`Arena`], sized in
/// [`StackWork::reserve`].
pub struct StackWork {
    rotary: Vec<f32, Arena>,
    h: Vec<f32, Arena>,
    qkv: Vec<f32, Arena>,
    inner: Vec<f32, Arena>,
    q: Vec<f32, Arena>,
    kt: Vec<f32, Arena>,
    v: Vec<f32, Arena>,
    scores: Vec<f32, Arena>,
    out: Vec<f32, Arena>,
    zeros: Vec<f32, Arena>,
    columns: Vec<f32, Arena>,
    a: Vec<f32, Arena>,
    b: Vec<f32, Arena>,
    /// The matrix-product work space. Sized once, in [`StackWork::reserve`].
    pub(crate) gemm: GemmScratch<Arena>,
}

fn empty_f32() -> Vec<f32, Arena> {
    Vec::new_in(Arena::default())
}

impl Default for StackWork {
    fn default() -> Self {
        Self {
            rotary: empty_f32(),
            h: empty_f32(),
            qkv: empty_f32(),
            inner: empty_f32(),
            q: empty_f32(),
            kt: empty_f32(),
            v: empty_f32(),
            scores: empty_f32(),
            out: empty_f32(),
            zeros: empty_f32(),
            columns: empty_f32(),
            a: empty_f32(),
            b: empty_f32(),
            gemm: GemmScratch::empty(Arena::default()),
        }
    }
}

impl StackWork {
    /// The floats it holds.
    pub fn floats(&self) -> usize {
        self.rotary.capacity()
            + self.h.capacity()
            + self.qkv.capacity()
            + self.inner.capacity()
            + self.q.capacity()
            + self.kt.capacity()
            + self.v.capacity()
            + self.scores.capacity()
            + self.out.capacity()
            + self.zeros.capacity()
            + self.columns.capacity()
            + self.a.capacity()
            + self.b.capacity()
            + self.gemm.floats()
    }

    /// Bytes [`StackWork::reserve`] asks of the arena for these sizes, including alignment slack.
    pub fn bytes_for(rows: usize, columns: usize) -> usize {
        let strips = columns.max(rows).max(FEEDFORWARD).div_ceil(L).max(1);
        let acc = strips * 4 * 4 * 2;
        let floats = 2 * rows * PAIRS
            + rows * CHANNELS
            + rows * 3 * CHANNELS
            + rows * FEEDFORWARD
            + rows * WIDTH
            + packed_len(WIDTH, rows)
            + packed_len(rows, WIDTH)
            + QUERIES * rows
            + QUERIES * WIDTH
            + CHANNELS
            + rows * CHANNELS * 3
            + rows * 128
            + rows * 128
            + 2048 * 4;
        floats * 4 + acc * std::mem::size_of::<V4>() + 4096
    }

    /// Sizes every buffer of the stack, the attention and the duration predictor for `rows`
    /// time steps, and the matrix product for `columns` outputs. The bytes come from `arena`.
    /// One later inference of that size does not grow these buffers.
    pub fn reserve(&mut self, rows: usize, columns: usize, arena: &Arena) {
        self.rotary = fill(arena, 2 * rows * PAIRS);
        self.h = fill(arena, rows * CHANNELS);
        self.qkv = fill(arena, rows * 3 * CHANNELS);
        self.inner = fill(arena, rows * FEEDFORWARD);
        self.q = fill(arena, rows * WIDTH);
        self.kt = fill(arena, packed_len(WIDTH, rows));
        self.v = fill(arena, packed_len(rows, WIDTH));
        self.scores = fill(arena, QUERIES * rows);
        self.out = fill(arena, QUERIES * WIDTH);
        self.zeros = fill(arena, CHANNELS);
        // The duration predictor's first convolution: kernel 3, `CHANNELS` inputs.
        self.columns = fill(arena, rows * CHANNELS * 3);
        self.a = fill(arena, rows * 128);
        self.b = fill(arena, rows * 128);
        let strips = columns.max(rows).max(FEEDFORWARD).div_ceil(L);
        // The stride rule used here never asks for a K block longer than 1024.
        // 2048 leaves room for that block and for the DFT block list's longest step.
        self.gemm = GemmScratch::new_in(strips, 2048, arena.clone());
    }
}

pub(crate) fn fill(arena: &Arena, n: usize) -> Vec<f32, Arena> {
    let mut v = Vec::with_capacity_in(n, arena.clone());
    v.resize(n, 0.0);
    v
}

const QUERIES: usize = 64;

/// Self-attention of all heads: qkv [rows, 3 * CHANNELS] to y [rows, CHANNELS]. q and k are rotated,
/// then each scaled by sqrt(1 / sqrt(48)).
fn attend(qkv: &[f32], rows: usize, rotary: &[f32], y: &mut [f32], s: &mut StackWork) {
    let root = (1.0 / (WIDTH as f32).sqrt()).sqrt();
    let (cos, sin) = rotary[..2 * rows * PAIRS].split_at(rows * PAIRS);
    let q = take(&mut s.q, rows * WIDTH);
    // k and v packed as the B of the two products (`pack`): k as [WIDTH, rows], v as [rows, WIDTH].
    let kt = take(&mut s.kt, packed_len(WIDTH, rows));
    let v = take(&mut s.v, packed_len(rows, WIDTH));
    let scores = take(&mut s.scores, QUERIES * rows);
    let out = take(&mut s.out, QUERIES * WIDTH);
    let mut score_blocks = [0usize; 8];
    let score_n = fill_blocks(WIDTH, strides(rows, WIDTH).1, &mut score_blocks);
    let score_blocks = &score_blocks[..score_n];
    // Value K is the row count. The stride rule keeps each block at 256 once there are
    // more than 48 rows, so 256 slots cover [`crate::MAX_FRAMES`].
    let mut value_blocks = [0usize; 256];
    let value_n = fill_blocks(rows, strides(WIDTH, rows).1, &mut value_blocks);
    let value_blocks = &value_blocks[..value_n];
    for head in 0..HEADS {
        for r in 0..rows {
            let row = &qkv[r * 3 * CHANNELS..(r + 1) * 3 * CHANNELS];
            let qr = &row[head * WIDTH..(head + 1) * WIDTH];
            let kr = &row[CHANNELS + head * WIDTH..CHANNELS + (head + 1) * WIDTH];
            for i in 0..PAIRS {
                let (c0, s0) = (cos[r * PAIRS + i], sin[r * PAIRS + i]);
                let (a, b) = (qr[2 * i], qr[2 * i + 1]);
                q[r * WIDTH + 2 * i] = (a * c0 - b * s0) * root;
                q[r * WIDTH + 2 * i + 1] = (a * s0 + b * c0) * root;
                let (a, b) = (kr[2 * i], kr[2 * i + 1]);
                let at = (r / L * WIDTH + 2 * i) * L + r % L;
                kt[at] = (a * c0 - b * s0) * root;
                kt[at + L] = (a * s0 + b * c0) * root;
            }
            let vr = &row[2 * CHANNELS + head * WIDTH..2 * CHANNELS + (head + 1) * WIDTH];
            for (strip, values) in vr.as_chunks::<L>().0.iter().enumerate() {
                v[(strip * rows + r) * L..(strip * rows + r + 1) * L].copy_from_slice(values);
            }
        }
        let mut first = 0;
        while first < rows {
            let count = QUERIES.min(rows - first);
            gemm(
                &q[first * WIDTH..],
                count,
                WIDTH,
                kt,
                rows,
                score_blocks,
                None,
                false,
                scores,
                SumOrder::Block,
                &mut s.gemm,
            );
            for row in scores[..count * rows].chunks_exact_mut(rows) {
                // The mask of the graph: + 0.
                for x in row.iter_mut() {
                    *x += 0.0;
                }
                softmax(row);
            }
            gemm(
                scores,
                count,
                rows,
                v,
                WIDTH,
                value_blocks,
                None,
                false,
                out,
                SumOrder::Block,
                &mut s.gemm,
            );
            for i in 0..count {
                let t = first + i;
                y[t * CHANNELS + head * WIDTH..t * CHANNELS + (head + 1) * WIDTH]
                    .copy_from_slice(&out[i * WIDTH..(i + 1) * WIDTH]);
            }
            first += QUERIES;
        }
    }
}

// --- The transformer stack -------------------------------------------------------------------------

/// The tensors of one block of a stack.
pub const BLOCK_TENSORS: usize = 14;

/// A transformer stack: `layers` blocks, then a layer norm. x [rows, CHANNELS] changes in place; the
/// output goes to y. `w` are the stack's tensors.
pub fn stack(
    w: &[Vec<f32>],
    layers: usize,
    x: &mut [f32],
    rows: usize,
    y: &mut [f32],
    s: &mut StackWork,
) {
    let mut rotary = std::mem::replace(&mut s.rotary, empty_f32());
    rotary_table(rows, take(&mut rotary, 2 * rows * PAIRS));
    let mut h = std::mem::replace(&mut s.h, empty_f32());
    let mut qkv = std::mem::replace(&mut s.qkv, empty_f32());
    let mut inner = std::mem::replace(&mut s.inner, empty_f32());
    let x = &mut x[..rows * CHANNELS];
    for l in 0..layers {
        let t = &w[l * BLOCK_TENSORS..(l + 1) * BLOCK_TENSORS];
        let hb = take(&mut h, rows * CHANNELS);
        layer_norm_to(x, rows, CHANNELS, &t[0], &t[1], hb);
        let qb = take(&mut qkv, rows * 3 * CHANNELS);
        linear(hb, rows, CHANNELS, &t[2], &t[3], 3 * CHANNELS, qb, false, &mut s.gemm);
        attend(qb, rows, &rotary, hb, s);
        linear(hb, rows, CHANNELS, &t[4], &t[5], CHANNELS, x, true, &mut s.gemm);
        let n2 = &mut qb[..rows * CHANNELS];
        layer_norm_to(x, rows, CHANNELS, &t[6], &t[7], n2);
        depthwise(n2, rows, CHANNELS, &t[8], &t[9], hb, &mut s.zeros);
        let ib = take(&mut inner, rows * FEEDFORWARD);
        linear(hb, rows, CHANNELS, &t[10], &t[11], FEEDFORWARD, ib, false, &mut s.gemm);
        gelu(ib);
        linear(ib, rows, FEEDFORWARD, &t[12], &t[13], CHANNELS, x, true, &mut s.gemm);
    }
    let norm = layers * BLOCK_TENSORS;
    layer_norm_to(x, rows, CHANNELS, &w[norm], &w[norm + 1], y);
    s.rotary = rotary;
    s.h = h;
    s.qkv = qkv;
    s.inner = inner;
}

/// The duration predictor: x [rows, CHANNELS] to y [rows, outputs]. `w`: its 10 tensors; `conv1` and
/// `conv2` are its convolution weights in im2col order.
pub fn predictor(
    w: &[Vec<f32>],
    conv1: &[f32],
    conv2: &[f32],
    x: &[f32],
    rows: usize,
    outputs: usize,
    y: &mut [f32],
    s: &mut StackWork,
) {
    const P: usize = 128;
    let mut a = std::mem::replace(&mut s.a, empty_f32());
    let mut b = std::mem::replace(&mut s.b, empty_f32());
    let ab = take(&mut a, rows * P);
    conv(x, rows, CHANNELS, conv1, &w[1], P, 3, ab, &mut s.columns, &mut s.gemm);
    gelu(ab);
    layer_norm(ab, rows, P, &w[2], &w[3]);
    let bb = take(&mut b, rows * P);
    conv(ab, rows, P, conv2, &w[5], P, 3, bb, &mut s.columns, &mut s.gemm);
    gelu(bb);
    layer_norm(bb, rows, P, &w[6], &w[7]);
    linear(bb, rows, P, &w[8], &w[9], outputs, y, false, &mut s.gemm);
    s.a = a;
    s.b = b;
}

#[cfg(test)]
mod tests {
    use super::*;

    /// The speed of the kernels: `cargo test --release -p aula-voice-tts kernel_speed -- --ignored
    /// --nocapture`.
    #[test]
    #[ignore]
    fn kernel_speed() {
        use std::time::Instant;
        let (rows, k, n) = (1024, 768, 256);
        let x: Vec<f32> = (0..rows * k).map(|i| (i % 7) as f32 * 0.1).collect();
        let w: Vec<f32> = (0..k * n).map(|i| (i % 5) as f32 * 0.1).collect();
        let b = vec![0.5f32; n];
        let mut y = vec![0.0f32; rows * n];
        let w = pack(&w, k, n);
        let mut scratch = GemmScratch::new(n.div_ceil(L), 256);
        let t = Instant::now();
        for _ in 0..10 {
            linear(&x, rows, k, &w, &b, n, &mut y, false, &mut scratch);
        }
        let s = t.elapsed().as_secs_f64() / 10.0;
        println!("linear {rows}x{k}x{n}: {:.1} GFLOP/s", 2.0 * (rows * k * n) as f64 / s / 1e9);
        let mut g = x.clone();
        let t = Instant::now();
        gelu(&mut g);
        println!("gelu: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / g.len() as f64);
        let mut l = x.clone();
        let t = Instant::now();
        layer_norm(&mut l, rows * k / 256, 256, &b, &b);
        println!("layer norm: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / l.len() as f64);
        let mut zeros = Vec::new();
        let wd = vec![0.1f32; 7 * 256];
        let t = Instant::now();
        depthwise(&x, rows * k / 256, 256, &wd, &b, &mut g, &mut zeros);
        println!("depthwise: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / g.len() as f64);
        let mut row: Vec<f32> = (0..1024).map(|i| (i % 13) as f32 * 0.1).collect();
        let t = Instant::now();
        for _ in 0..1000 {
            softmax(&mut row);
        }
        println!("softmax: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / 1024.0 / 1000.0);
    }
}
