//! Packing for the dense matrix product.
//!
//! The strip pack and the panel pack hold the same weight values. They differ only in the order of
//! the strips inside each K block. The panel pack follows the ruy / XNNPACK idea: the hot loop of
//! the Block sum order reads one contiguous, NR-wide panel per strip, and the panels of one K block
//! sit next to each other. Pack weights one time at load (or at build). The hot path does not pack
//! weights again.
//!
//! This file owns packing only. The multiply and add live in `gemm`. Keep that split so other gemm
//! work can change the micro-kernel without touching the pack layouts.

/// Columns in one packed strip. Attention in `aula-tts` uses this same width.
pub const STRIP: usize = 8;
/// Rows in one A panel (the micro-kernel height).
pub const PANEL_ROWS: usize = 4;

const L: usize = STRIP;
const R: usize = PANEL_ROWS;

/// The floats of [`pack`] and [`pack_panels`] for shape `[k, n]`.
pub fn packed_len(k: usize, n: usize) -> usize {
    n.div_ceil(L) * k * L
}

/// A weight [k, n] in strips of 8 columns: strip s holds w[kk, 8s..8s + 8] for each kk, zero padded.
/// Layout: `[strip][k][STRIP]`.
pub fn pack(w: &[f32], k: usize, n: usize) -> Vec<f32> {
    let mut out = vec![0.0; packed_len(k, n)];
    pack_into(w, k, n, &mut out);
    out
}

/// Writes [`pack`] into `out`. `out` must hold [`packed_len`] floats.
pub fn pack_into(w: &[f32], k: usize, n: usize, out: &mut [f32]) {
    assert_eq!(out.len(), packed_len(k, n), "pack buffer length");
    out.fill(0.0);
    for (s, strip) in out.chunks_exact_mut(k * L).enumerate() {
        let width = L.min(n - s * L);
        for kk in 0..k {
            strip[kk * L..kk * L + width]
                .copy_from_slice(&w[kk * n + s * L..kk * n + s * L + width]);
        }
    }
}

/// A weight [k, n] packed for the Block sum order with a fixed K block size.
///
/// Layout: for each K block in order (see [`super::gemm::blocks`]), then for each strip, then for
/// each step of that block: `STRIP` floats, zero padded. The hot loop walks this buffer from the
/// start and reads one contiguous panel per strip.
///
/// The values match [`pack`]. Only the strip order inside each K block changes.
pub fn pack_panels(w: &[f32], k: usize, n: usize, block: usize) -> Vec<f32> {
    let mut out = vec![0.0; packed_len(k, n)];
    pack_panels_into(w, k, n, block, &mut out);
    out
}

/// Writes [`pack_panels`] into `out`. `out` must hold [`packed_len`] floats.
pub fn pack_panels_into(w: &[f32], k: usize, n: usize, block: usize, out: &mut [f32]) {
    assert_eq!(out.len(), packed_len(k, n), "panel pack buffer length");
    let block = block.max(1);
    let strips = n.div_ceil(L);
    out.fill(0.0);
    let mut at = 0;
    let mut k0 = 0;
    while k0 < k {
        let size = block.min(k - k0);
        for s in 0..strips {
            let width = L.min(n - s * L);
            let panel = &mut out[at..at + size * L];
            for kk in 0..size {
                panel[kk * L..kk * L + width]
                    .copy_from_slice(&w[(k0 + kk) * n + s * L..(k0 + kk) * n + s * L + width]);
            }
            at += size * L;
        }
        k0 += size;
    }
    debug_assert_eq!(at, out.len());
}

/// Packs `COUNT` input rows into the A panel that the Block micro-kernel reads.
///
/// Layout of `xa`: for each K step in the block, `PANEL_ROWS` floats (row 0..COUNT, then unused
/// slots). This is the ruy LHS pack for a micro-kernel of height [`PANEL_ROWS`].
pub fn pack_a_rows<const COUNT: usize>(
    x: &[f32],
    r0: usize,
    k: usize,
    k0: usize,
    size: usize,
    xa: &mut [f32],
) {
    assert!(COUNT <= R, "A panel has {R} rows");
    assert!(xa.len() >= size * R, "A panel buffer is too short");
    for r in 0..COUNT {
        let from = (r0 + r) * k + k0;
        for (i, &v) in x[from..from + size].iter().enumerate() {
            xa[i * R + r] = v;
        }
    }
}

/// True when `sizes` is the Block list of `k` for `block` (the list [`pack_panels`] used).
pub fn panels_match_blocks(k: usize, block: usize, sizes: &[usize]) -> bool {
    let block = block.max(1);
    let mut expect = 0;
    let mut at = 0;
    while at < k {
        if expect >= sizes.len() || sizes[expect] != block.min(k - at) {
            return false;
        }
        at += sizes[expect];
        expect += 1;
    }
    expect == sizes.len()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::gemm::blocks;

    #[test]
    fn panel_pack_holds_same_values_as_strip_pack() {
        let (k, n, block) = (10usize, 13, 4);
        let raw: Vec<f32> = (0..k * n).map(|i| (i as f32) * 0.1 - 1.0).collect();
        let strip = pack(&raw, k, n);
        let panels = pack_panels(&raw, k, n, block);
        let sizes = blocks(k, block);
        let strips = n.div_ceil(L);
        let mut k0 = 0;
        let mut panel_at = 0;
        for &size in &sizes {
            for s in 0..strips {
                let strip_panel = &strip[s * k * L + k0 * L..s * k * L + (k0 + size) * L];
                let panel = &panels[panel_at..panel_at + size * L];
                assert_eq!(panel, strip_panel, "block at {k0} strip {s}");
                panel_at += size * L;
            }
            k0 += size;
        }
        assert!(panels_match_blocks(k, block, &sizes));
        assert!(!panels_match_blocks(k, block, &[k]));
    }

    #[test]
    fn pack_a_rows_interleaves_rows() {
        // Two rows, K = 3: panel steps hold (row0, row1, pad, pad).
        let x = [1.0f32, 2.0, 3.0, 10.0, 20.0, 30.0];
        let mut xa = [0.0f32; 3 * R];
        pack_a_rows::<2>(&x, 0, 3, 0, 3, &mut xa);
        assert_eq!(xa[0], 1.0);
        assert_eq!(xa[1], 10.0);
        assert_eq!(xa[R], 2.0);
        assert_eq!(xa[R + 1], 20.0);
        assert_eq!(xa[2 * R], 3.0);
        assert_eq!(xa[2 * R + 1], 30.0);
    }
}
