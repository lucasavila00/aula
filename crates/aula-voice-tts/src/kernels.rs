//! The kernels of the voice alone: the convolution over time and the duration predictor. The matrix
//! product, the transformer stack and the other shared kernels live in `aula-kernels`.
//! Rows are time steps: x [rows, channels], row-major.
//!
//! Each output value follows the order of operations of ONNX Runtime 1.31.1 (MLAS, one thread,
//! graph optimizations disabled), as packages/engine/test/parity/reference.ts shows them:
//!
//! - a matrix product sums each block of K from +0 in the order of k, and chains the block sums as
//!   C = S0, then C = Sj + C; then it adds the bias, then the residual;
//! - a convolution is a matrix product over its im2col columns (index ci * kernel + kx).
//!
//! The kernels keep this order. A full group is 4 rows and 8 columns. A short group computes
//! only its real rows.

use std::alloc::Allocator;

use aula_kernels::transformer::{empty, fill, linear, take};
use aula_kernels::{
    Arena, GemmScratch, SumOrder, fill_blocks, gelu, gemm, layer_norm_welford as layer_norm, pack,
    strides,
};

use crate::weights::{CHANNELS, PREDICTOR};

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

/// The work space of the duration predictor, sized in [`PredictorWork::reserve`].
pub struct PredictorWork {
    columns: Vec<f32, Arena>,
    a: Vec<f32, Arena>,
    b: Vec<f32, Arena>,
}

impl Default for PredictorWork {
    fn default() -> Self {
        Self { columns: empty(), a: empty(), b: empty() }
    }
}

impl PredictorWork {
    /// The floats it holds.
    pub fn floats(&self) -> usize {
        self.columns.capacity() + self.a.capacity() + self.b.capacity()
    }

    /// Bytes [`PredictorWork::reserve`] asks of the arena for `rows` time steps.
    pub fn bytes_for(rows: usize) -> usize {
        (rows * CHANNELS * 3 + 2 * rows * PREDICTOR) * 4 + 64
    }

    /// Sizes the buffers for `rows` time steps. The bytes come from `arena`.
    pub fn reserve(&mut self, rows: usize, arena: &Arena) {
        // The first convolution: kernel 3, `CHANNELS` inputs.
        self.columns = fill(arena, rows * CHANNELS * 3);
        self.a = fill(arena, rows * PREDICTOR);
        self.b = fill(arena, rows * PREDICTOR);
    }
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
    s: &mut PredictorWork,
    scratch: &mut GemmScratch<Arena>,
) {
    const P: usize = PREDICTOR;
    let ab = take(&mut s.a, rows * P);
    conv(x, rows, CHANNELS, conv1, &w[1], P, 3, ab, &mut s.columns, scratch);
    gelu(ab);
    layer_norm(ab, rows, P, &w[2], &w[3]);
    let bb = take(&mut s.b, rows * P);
    conv(ab, rows, P, conv2, &w[5], P, 3, bb, &mut s.columns, scratch);
    gelu(bb);
    layer_norm(bb, rows, P, &w[6], &w[7]);
    linear(bb, rows, P, &w[8], &w[9], outputs, y, false, scratch);
}
