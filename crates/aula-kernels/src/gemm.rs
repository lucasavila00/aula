//! The one dense matrix product. `aula-tts` calls it for every linear layer, convolution, and
//! attention score. The tagger will call this same function. Do not add a second product.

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
    (0..k).step_by(size.max(1)).map(|k0| size.min(k - k0)).collect()
}

const R: usize = 4;
/// Columns in one packed strip. Attention in `aula-tts` uses this same width.
pub const STRIP: usize = 8;
const L: usize = STRIP;

/// The floats of `pack(k, n)`.
pub fn packed_len(k: usize, n: usize) -> usize {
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

/// y [rows, n] = x [rows, k] w [k, n] with w packed (`pack`), in the K blocks `sizes` (their sum is
/// k): each block summed from +0 in the order of k, the block sums chained as C = S0, then C = Sj + C.
/// Then y = bias + y (if any), then y = old y + y (if `add`).
pub fn gemm(
    x: &[f32],
    rows: usize,
    k: usize,
    w: &[f32],
    n: usize,
    sizes: &[usize],
    bias: Option<&[f32]>,
    add: bool,
    y: &mut [f32],
) {
    let x = &x[..rows * k];
    let y = &mut y[..rows * n];
    let strips: Vec<&[f32]> = w[..packed_len(k, n)].chunks_exact(k * L).collect();
    // The block sums of 4 rows, for each strip of 8 columns.
    let mut c = vec![[[V4::zero(); 2]; R]; strips.len()];
    // 4 rows of x for one K block, interleaved: [k][4].
    let mut xa = [0.0f32; R * 1024];
    let mut r0 = 0;
    while r0 < rows {
        let count = R.min(rows - r0);
        let mut k0 = 0;
        for (b, &size) in sizes.iter().enumerate() {
            // Rows past the end repeat the last row; their sums are not written.
            for r in 0..R {
                let from = (r0 + r.min(count - 1)) * k + k0;
                for (i, &v) in x[from..from + size].iter().enumerate() {
                    xa[i * R + r] = v;
                }
            }
            let xb = &xa[..size * R];
            for (strip, cs) in strips.iter().zip(c.iter_mut()) {
                let wb = &strip[k0 * L..(k0 + size) * L];
                let mut s = [[V4::zero(); 2]; R];
                for (w8, x4) in wb.chunks_exact(L).zip(xb.chunks_exact(R)) {
                    let lo = V4::load(w8[..4].try_into().unwrap());
                    let hi = V4::load(w8[4..].try_into().unwrap());
                    for r in 0..R {
                        let a = V4::splat(x4[r]);
                        s[r][0] = s[r][0].add(a.mul(lo));
                        s[r][1] = s[r][1].add(a.mul(hi));
                    }
                }
                for r in 0..R {
                    for h in 0..2 {
                        cs[r][h] = if b == 0 { s[r][h] } else { s[r][h].add(cs[r][h]) };
                    }
                }
            }
            k0 += size;
        }
        for (st, cs) in c.iter().enumerate() {
            let j0 = st * L;
            let width = L.min(n - j0);
            for (r, cr) in cs.iter().enumerate().take(count) {
                let (lo, hi) = (cr[0].array(), cr[1].array());
                let out = &mut y[(r0 + r) * n + j0..(r0 + r) * n + j0 + width];
                for l in 0..width {
                    let mut v = if l < 4 { lo[l] } else { hi[l - 4] };
                    if let Some(b) = bias {
                        v += b[j0 + l];
                    }
                    if add {
                        v += out[l];
                    }
                    out[l] = v;
                }
            }
        }
        r0 += R;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn stride_rule() {
        assert_eq!(strides(1200, 1202), (128, 128));
        assert_eq!(strides(5, 48).1, 1024);
        assert_eq!(strides(100, 48).1, 64);
        assert_eq!(strides(5000, 7).0, 2048);
        assert_eq!(blocks(640, 256), vec![256, 256, 128]);
    }

    #[test]
    fn gemm_sums_blocks_in_order() {
        // One row, k = 3 in blocks [2, 1]: (x0 w0 + x1 w1) then + x2 w2, then + bias.
        let x = [1e8f32, 1.0, -1e8];
        let w = pack(&[1.0f32, 1.0, 1.0], 3, 1);
        let mut y = [0.0f32];
        gemm(&x, 1, 3, &w, 1, &[2, 1], Some(&[0.5]), false, &mut y);
        assert_eq!(y[0], -1e8 + (1e8 + 1.0) + 0.5);
        let mut y = [0.0f32];
        gemm(&x, 1, 3, &w, 1, &[3], None, false, &mut y);
        assert_eq!(y[0], (1e8f32 + 1.0) + -1e8);
    }

    /// Bits of one product, locked on `88761998` before this move.
    #[test]
    fn gemm_output_bits_stay() {
        let x: Vec<f32> = (0..6).map(|i| (i as f32) * 0.5 - 1.0).collect();
        let raw: Vec<f32> = (0..12).map(|i| (i - 5) as f32 * 0.25).collect();
        let w = pack(&raw, 3, 4);
        let mut y = [0.0f32; 8];
        gemm(&x, 2, 3, &w, 4, &[2, 1], Some(&[0.5, -0.25, 0.0, 1.0]), false, &mut y);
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
}
