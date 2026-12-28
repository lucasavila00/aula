//! The transformer stack of the narrator's model and of the neural G2P: rotary attention, a
//! depthwise convolution over time and a feed-forward part in each block.
//! Rows are time steps: x [rows, channels], row-major.
//!
//! Each output value follows the order of operations of ONNX Runtime 1.31.1 (MLAS, one thread,
//! graph optimizations disabled): layer norm uses Welford's mean and M2 in float32, and the softmax
//! uses MLAS's exp and its four lane sums.

use std::alloc::Allocator;

use crate::exp::{softmax_exp, softmax_exp4};
use crate::wide;
use crate::{
    Arena, GemmScratch, STRIP as L, V4, fill_blocks, gelu, gemm, layer_norm_eps,
    layer_norm_welford, packed_len, strides,
};

/// The channels of a block.
pub const CHANNELS: usize = 192;
/// The attention heads of a block.
pub const HEADS: usize = 4;
/// The channels of a head.
pub const WIDTH: usize = CHANNELS / HEADS;
const PAIRS: usize = WIDTH / 2;
const _: () = assert!(PAIRS == INVERSE_FREQUENCIES.len());
/// The sizes of the blocks of a stack that are not the same in each model.
#[derive(Clone, Copy, Debug)]
pub struct Shape {
    /// The channels inside the feed-forward part.
    pub feedforward: usize,
    /// The kernel of the depthwise convolution: 5 or 7.
    pub kernel: usize,
}

impl Shape {
    /// Calls `add` with the name and the shape of each tensor of a stack of `layers` blocks, in the
    /// order of [`stack`].
    pub fn tensors(self, prefix: &str, layers: usize, add: &mut dyn FnMut(String, &[usize])) {
        let (c, f) = (CHANNELS, self.feedforward);
        for b in 0..layers {
            let p = format!("{prefix}.blocks.{b}");
            add(format!("{p}.norm1.weight"), &[c]);
            add(format!("{p}.norm1.bias"), &[c]);
            add(format!("{p}.attention.qkv.weight"), &[c, 3 * c]);
            add(format!("{p}.attention.qkv.bias"), &[3 * c]);
            add(format!("{p}.attention.out.weight"), &[c, c]);
            add(format!("{p}.attention.out.bias"), &[c]);
            add(format!("{p}.norm2.weight"), &[c]);
            add(format!("{p}.norm2.bias"), &[c]);
            add(format!("{p}.depthwise.weight"), &[self.kernel, c]);
            add(format!("{p}.depthwise.bias"), &[c]);
            add(format!("{p}.expand.weight"), &[c, f]);
            add(format!("{p}.expand.bias"), &[f]);
            add(format!("{p}.project.weight"), &[f, c]);
            add(format!("{p}.project.bias"), &[c]);
        }
        add(format!("{prefix}.norm.weight"), &[c]);
        add(format!("{prefix}.norm.bias"), &[c]);
    }
}

/// The K block of a matrix product with a constant (packed) weight.
pub const PACKED_K: usize = 256;

/// The rotary inverse frequencies as the ONNX graphs hold them (a constant [1, 24] that the exporter
/// computed in float32): 13 of the 24 differ from 1 / 10000^(2i / 48) by 1 to 3 ULP.
const INVERSE_FREQUENCIES: [u32; 24] = [
    1065353216, 1060006184, 1055761980, 1050798235, 1046256949, 1041649018, 1036831949, 1032554324,
    1027481237, 1023510243, 1018199495, 1014004726, 1008981770, 1004486377, 999823482, 995049016,
    990720361, 985686830, 981668463, 976394426, 972249692, 967166816, 962717863, 957999346,
];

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
    gemm(x, rows, k, w, n, &sizes[..count], Some(b), add, y, scratch);
}

/// A depthwise convolution over time with the kernel `K` (5 or 7), zero padded: x, y [rows, c],
/// `w` [K, c], `b` of c. The order of MLAS's GEMV: w0 x0, then taps 1 to 4 one by one (the last rows % 4
/// outputs of each slice of 2048 add them as ((w1 x1 + w2 x2) + w3 x3) + w4 x4), then the other
/// taps, then the bias.
pub fn depthwise<const K: usize, A: Allocator>(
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
    wide!(convolve::<K>(x: &[f32], rows: usize, c: usize, w: &[f32], b: &[f32], y: &mut [f32], zero: &[f32]));
    convolve::<K>(x, rows, c, w, b, y, zero);
}

/// [`depthwise`], with `zero` of c zeros.
#[inline(always)]
fn convolve<const K: usize>(
    x: &[f32],
    rows: usize,
    c: usize,
    w: &[f32],
    b: &[f32],
    y: &mut [f32],
    zero: &[f32],
) {
    let (slice, _) = strides(rows, K);
    let half = K / 2;
    for o in 0..rows {
        let start = o / slice * slice;
        let count = slice.min(rows - start);
        let tail = o - start >= count - count % 4;
        let tap = |k: usize| -> (&[f32], &[f32]) {
            let s = o + k;
            let row =
                if s < half || s - half >= rows { &zero[..c] } else { &x[(s - half) * c..][..c] };
            (&w[k * c..(k + 1) * c], row)
        };
        let taps: [(&[f32], &[f32]); K] = core::array::from_fn(tap);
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
            for k in 5..K {
                acc += t(k);
            }
            out[ch] = acc + b[ch];
        }
    }
}

/// `layer_norm` from x to y. The norm itself is [`layer_norm_welford`].
pub fn layer_norm_to(x: &[f32], rows: usize, c: usize, w: &[f32], b: &[f32], y: &mut [f32]) {
    y[..rows * c].copy_from_slice(&x[..rows * c]);
    layer_norm_welford(y, rows, c, w, b);
}

// --- Rotary attention ------------------------------------------------------------------------------

/// The rotary table of `rows` positions for heads of 2 × `frequencies` channels: cos
/// [rows, pairs], then sin [rows, pairs]. `frequencies` has the bits of the inverse frequencies. The angle is
/// position * inverse frequency in float32; cos and sin are musl's.
pub fn rotary_table(rows: usize, frequencies: &[u32], table: &mut [f32]) {
    let pairs = frequencies.len();
    let (cos, sin) = table[..2 * rows * pairs].split_at_mut(rows * pairs);
    for t in 0..rows {
        for (i, &bits) in frequencies.iter().enumerate() {
            let angle = t as f32 * f32::from_bits(bits);
            cos[t * pairs + i] = libm::cosf(angle);
            sin[t * pairs + i] = libm::sinf(angle);
        }
    }
}

/// MLAS's softmax of one row, in place: exp(x - max), the sum in four lanes, (l0 + l2) + (l1 + l3),
/// then the tail; times 1 / sum.
fn softmax(row: &mut [f32]) {
    wide!(softmax_wide(row: &mut [f32]));
    let (chunks, rest) = row.as_chunks_mut::<4>();
    let mut tops = V4::splat(f32::NEG_INFINITY);
    for chunk in chunks.iter() {
        tops = tops.max(V4::load(chunk));
    }
    let shift = -tops
        .array()
        .iter()
        .chain(rest.iter())
        .fold(f32::NEG_INFINITY, |top, &v| if v > top { v } else { top });
    let mut sums = V4::zero();
    for chunk in chunks {
        let v = softmax_exp4(V4::load(chunk).add(V4::splat(shift)));
        sums = sums.add(v);
        *chunk = v.array();
    }
    let lanes = sums.array();
    let mut sum = (lanes[0] + lanes[2]) + (lanes[1] + lanes[3]);
    for v in rest {
        *v = softmax_exp(*v + shift);
        sum += *v;
    }
    let scale = 1.0 / sum;
    for v in row.iter_mut() {
        *v *= scale;
    }
}

/// The softmax of one row, in place, in the wide form: the sum in 32 lanes.
#[inline(always)]
fn softmax_wide(row: &mut [f32]) {
    const LANES: usize = 32;
    let mut tops = [f32::NEG_INFINITY; LANES];
    let (chunks, rest) = row.as_chunks::<LANES>();
    for chunk in chunks {
        for (top, &v) in tops.iter_mut().zip(chunk) {
            *top = if v > *top { v } else { *top };
        }
    }
    let top = tops.iter().chain(rest).fold(f32::NEG_INFINITY, |top, &v| top.max(v));
    for v in row.iter_mut() {
        *v = softmax_exp(*v - top);
    }
    let mut sums = [0.0f32; LANES];
    let (chunks, rest) = row.as_chunks::<LANES>();
    for chunk in chunks {
        for (sum, v) in sums.iter_mut().zip(chunk) {
            *sum += v;
        }
    }
    let scale = 1.0 / sums.iter().chain(rest).sum::<f32>();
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
    /// The matrix-product work space. Sized once, in [`StackWork::reserve`].
    pub gemm: GemmScratch<Arena>,
}

/// A buffer with no space, which does not allocate.
pub fn empty() -> Vec<f32, Arena> {
    Vec::new_in(Arena::default())
}

impl Default for StackWork {
    fn default() -> Self {
        Self {
            rotary: empty(),
            h: empty(),
            qkv: empty(),
            inner: empty(),
            q: empty(),
            kt: empty(),
            v: empty(),
            scores: empty(),
            out: empty(),
            zeros: empty(),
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
            + self.gemm.floats()
    }

    /// Bytes [`StackWork::reserve`] asks of the arena for these sizes, including alignment slack.
    pub fn bytes_for<const CHANNELS: usize, const WIDTH: usize>(
        rows: usize,
        columns: usize,
        feedforward: usize,
    ) -> usize {
        let strips = columns.max(rows).max(feedforward).max(3 * CHANNELS).div_ceil(L).max(1);
        let acc = strips * 4 * 4 * 2;
        let floats = rows * WIDTH
            + rows * CHANNELS
            + rows * 3 * CHANNELS
            + rows * feedforward
            + rows * WIDTH
            + packed_len(WIDTH, rows)
            + packed_len(rows, WIDTH)
            + QUERIES * rows
            + QUERIES * WIDTH
            + CHANNELS
            + 2048 * 4;
        floats * 4 + acc * std::mem::size_of::<V4>() + 4096
    }

    /// Sizes every buffer of a stack with CHANNELS channels, WIDTH channels in a head and the feed-forward channels
    /// `feedforward` for `rows` time steps, and the matrix product for `columns` outputs. The bytes come from `arena`.
    /// One later inference of that size does not grow these buffers.
    pub fn reserve<const CHANNELS: usize, const WIDTH: usize>(
        &mut self,
        rows: usize,
        columns: usize,
        feedforward: usize,
        arena: &Arena,
    ) {
        self.rotary = fill(arena, rows * WIDTH);
        self.h = fill(arena, rows * CHANNELS);
        self.qkv = fill(arena, rows * 3 * CHANNELS);
        self.inner = fill(arena, rows * feedforward);
        self.q = fill(arena, rows * WIDTH);
        self.kt = fill(arena, packed_len(WIDTH, rows));
        self.v = fill(arena, packed_len(rows, WIDTH));
        self.scores = fill(arena, QUERIES * rows);
        self.out = fill(arena, QUERIES * WIDTH);
        self.zeros = fill(arena, CHANNELS);
        let strips = columns.max(rows).max(feedforward).max(3 * CHANNELS).div_ceil(L);
        // The stride rule used here never asks for a K block longer than 1024.
        // 2048 leaves room for that block and for the DFT block list's longest step.
        self.gemm = GemmScratch::new_in(strips, 2048, arena.clone());
    }
}

/// A buffer of `n` zeros from `arena`.
pub fn fill(arena: &Arena, n: usize) -> Vec<f32, Arena> {
    let mut v = Vec::with_capacity_in(n, arena.clone());
    v.resize(n, 0.0);
    v
}

const QUERIES: usize = 64;

/// Self-attention of all [`HEADS`] heads: qkv [rows, 3 * CHANNELS] to y [rows, CHANNELS]. A head has WIDTH
/// channels, and `rotary` is its [`rotary_table`]. q and k are rotated, then each scaled by
/// sqrt(1 / sqrt(WIDTH)).
pub fn attend<const CHANNELS: usize, const WIDTH: usize>(
    qkv: &[f32],
    rows: usize,
    rotary: &[f32],
    y: &mut [f32],
    s: &mut StackWork,
) {
    const { assert!(CHANNELS == HEADS * WIDTH && WIDTH.is_multiple_of(L)) };
    let pairs = WIDTH / 2;
    let root = (1.0 / (WIDTH as f32).sqrt()).sqrt();
    let (cos, sin) = rotary[..2 * rows * pairs].split_at(rows * pairs);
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
    // more than 48 rows, so 256 slots cover 65,536 rows.
    let mut value_blocks = [0usize; 256];
    let value_n = fill_blocks(rows, strides(WIDTH, rows).1, &mut value_blocks);
    let value_blocks = &value_blocks[..value_n];
    for head in 0..HEADS {
        for r in 0..rows {
            let row = &qkv[r * 3 * CHANNELS..(r + 1) * 3 * CHANNELS];
            let qr = &row[head * WIDTH..(head + 1) * WIDTH];
            let kr = &row[CHANNELS + head * WIDTH..CHANNELS + (head + 1) * WIDTH];
            for i in 0..pairs {
                let (c0, s0) = (cos[r * pairs + i], sin[r * pairs + i]);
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
                &mut s.gemm,
            );
            for row in scores[..count * rows].chunks_exact_mut(rows) {
                // The mask of the graph: + 0.
                for x in row.iter_mut() {
                    *x += 0.0;
                }
                softmax(row);
            }
            gemm(scores, count, rows, v, WIDTH, value_blocks, None, false, out, &mut s.gemm);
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

/// The tensors of one block of a stack, in the order of [`Shape::tensors`].
pub const BLOCK_TENSORS: usize = 14;

/// A transformer stack: `layers` blocks, then a layer norm. x [rows, CHANNELS] changes in place; the
/// output goes to y. `w` are the tensors of the stack ([`Shape::tensors`]), each linear weight packed.
pub fn stack(
    shape: Shape,
    w: &[Vec<f32>],
    layers: usize,
    x: &mut [f32],
    rows: usize,
    y: &mut [f32],
    s: &mut StackWork,
) {
    let feedforward = shape.feedforward;
    let mut rotary = std::mem::replace(&mut s.rotary, empty());
    rotary_table(rows, &INVERSE_FREQUENCIES, take(&mut rotary, 2 * rows * PAIRS));
    let mut h = std::mem::replace(&mut s.h, empty());
    let mut qkv = std::mem::replace(&mut s.qkv, empty());
    let mut inner = std::mem::replace(&mut s.inner, empty());
    let x = &mut x[..rows * CHANNELS];
    for l in 0..layers {
        let t = &w[l * BLOCK_TENSORS..(l + 1) * BLOCK_TENSORS];
        let hb = take(&mut h, rows * CHANNELS);
        layer_norm_to(x, rows, CHANNELS, &t[0], &t[1], hb);
        let qb = take(&mut qkv, rows * 3 * CHANNELS);
        linear(hb, rows, CHANNELS, &t[2], &t[3], 3 * CHANNELS, qb, false, &mut s.gemm);
        attend::<CHANNELS, WIDTH>(qb, rows, &rotary, hb, s);
        linear(hb, rows, CHANNELS, &t[4], &t[5], CHANNELS, x, true, &mut s.gemm);
        let n2 = &mut qb[..rows * CHANNELS];
        layer_norm_to(x, rows, CHANNELS, &t[6], &t[7], n2);
        match shape.kernel {
            5 => depthwise::<5, _>(n2, rows, CHANNELS, &t[8], &t[9], hb, &mut s.zeros),
            7 => depthwise::<7, _>(n2, rows, CHANNELS, &t[8], &t[9], hb, &mut s.zeros),
            other => unreachable!("no depthwise convolution with the kernel {other}"),
        }
        let ib = take(&mut inner, rows * feedforward);
        linear(hb, rows, CHANNELS, &t[10], &t[11], feedforward, ib, false, &mut s.gemm);
        gelu(ib);
        linear(ib, rows, feedforward, &t[12], &t[13], CHANNELS, x, true, &mut s.gemm);
    }
    let norm = layers * BLOCK_TENSORS;
    layer_norm_to(x, rows, CHANNELS, &w[norm], &w[norm + 1], y);
    s.rotary = rotary;
    s.h = h;
    s.qkv = qkv;
    s.inner = inner;
}

/// The tensors of a block of [`post_norm_block`].
pub const POST_NORM_TENSORS: usize = 12;

/// Calls `add` with the name and the shape of each tensor of the block `prefix`, in the order of [`post_norm_block`].
pub fn post_norm_tensors<const CHANNELS: usize>(
    prefix: &str,
    feedforward: usize,
    add: &mut dyn FnMut(String, &[usize]),
) {
    let (c, f) = (CHANNELS, feedforward);
    let mut layer = |name: &str, weight: &[usize], bias: usize| {
        add(format!("{prefix}.{name}.weight"), weight);
        add(format!("{prefix}.{name}.bias"), &[bias]);
    };
    layer("attention.qkv", &[c, 3 * c], 3 * c);
    layer("attention.out", &[c, c], c);
    layer("norm1", &[c], c);
    layer("expand", &[c, f], f);
    layer("project", &[f, c], c);
    layer("norm2", &[c], c);
}

/// A transformer block of the form of BERT, in place: attention with no rotary places and a feed-forward part, each with
/// its layer norm after it. x is [rows, CHANNELS], `w` are the tensors of [`post_norm_tensors`], each linear weight packed,
/// and `eps` is the epsilon of the norms.
pub fn post_norm_block<const CHANNELS: usize, const WIDTH: usize>(
    w: &[Vec<f32>],
    feedforward: usize,
    eps: f32,
    x: &mut [f32],
    rows: usize,
    s: &mut StackWork,
) {
    let x = &mut x[..rows * CHANNELS];
    let mut rotary = std::mem::replace(&mut s.rotary, empty());
    let mut h = std::mem::replace(&mut s.h, empty());
    let mut qkv = std::mem::replace(&mut s.qkv, empty());
    let mut inner = std::mem::replace(&mut s.inner, empty());
    // The cosines 1 and the sines 0: no turn.
    let (cos, sin) = take(&mut rotary, rows * WIDTH).split_at_mut(rows * WIDTH / 2);
    cos.fill(1.0);
    sin.fill(0.0);
    let hb = take(&mut h, rows * CHANNELS);
    let qb = take(&mut qkv, rows * 3 * CHANNELS);
    linear(x, rows, CHANNELS, &w[0], &w[1], 3 * CHANNELS, qb, false, &mut s.gemm);
    attend::<CHANNELS, WIDTH>(qb, rows, &rotary, hb, s);
    linear(hb, rows, CHANNELS, &w[2], &w[3], CHANNELS, x, true, &mut s.gemm);
    layer_norm_eps(x, rows, CHANNELS, &w[4], &w[5], eps);
    let ib = take(&mut inner, rows * feedforward);
    linear(x, rows, CHANNELS, &w[6], &w[7], feedforward, ib, false, &mut s.gemm);
    gelu(ib);
    linear(ib, rows, feedforward, &w[8], &w[9], CHANNELS, x, true, &mut s.gemm);
    layer_norm_eps(x, rows, CHANNELS, &w[10], &w[11], eps);
    s.rotary = rotary;
    s.h = h;
    s.qkv = qkv;
    s.inner = inner;
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::pack;

    /// The speed of the kernels: `cargo test --release -p aula-kernels kernel_speed -- --ignored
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
        for (name, count, k, n) in [("scores", 64, 32, 1243), ("values", 64, 1243, 32)] {
            let w = vec![0.1f32; packed_len(k, n)];
            let mut y = vec![0.0f32; count * n];
            let mut scratch = GemmScratch::new(n.div_ceil(L), 256);
            let mut sizes = [0; 16];
            let blocks = fill_blocks(k, 256, &mut sizes);
            let t = Instant::now();
            for _ in 0..100 {
                gemm(&x, count, k, &w, n, &sizes[..blocks], None, false, &mut y, &mut scratch);
            }
            let s = t.elapsed().as_secs_f64() / 100.0;
            println!("linear {name}: {:.1} GFLOP/s", 2.0 * (count * k * n) as f64 / s / 1e9);
        }
        let mut g = x.clone();
        let t = Instant::now();
        gelu(&mut g);
        println!("gelu: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / g.len() as f64);
        let mut l = x.clone();
        let t = Instant::now();
        layer_norm_welford(&mut l, rows * k / 256, 256, &b, &b);
        println!("layer norm: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / l.len() as f64);
        let mut zeros = Vec::new();
        let wd = vec![0.1f32; 7 * 256];
        let t = Instant::now();
        depthwise::<7, _>(&x, rows * k / 256, 256, &wd, &b, &mut g, &mut zeros);
        println!("depthwise: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / g.len() as f64);
        let mut row: Vec<f32> = (0..1024).map(|i| (i % 13) as f32 * 0.1).collect();
        let t = Instant::now();
        for _ in 0..1000 {
            softmax(&mut row);
        }
        println!("softmax: {:.2} ns/value", t.elapsed().as_secs_f64() * 1e9 / 1024.0 / 1000.0);
    }
}
