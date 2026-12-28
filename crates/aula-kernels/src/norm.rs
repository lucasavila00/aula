use crate::wide;

/// Layer norm of each row, in place. Welford's mean and M2 in `f32`.
///
/// Epsilon is `1e-5`: [`layer_norm_eps`] has another one. Eight rows share the loop, and each row is still its own norm.
/// `std = sqrt(M2 / c + eps)`, then `y = (x - mean) / std * w + b`.
pub fn layer_norm_welford(x: &mut [f32], rows: usize, c: usize, w: &[f32], b: &[f32]) {
    layer_norm_eps(x, rows, c, w, b, 1e-5_f64 as f32);
}

/// [`layer_norm_welford`] with the epsilon `eps`.
pub fn layer_norm_eps(x: &mut [f32], rows: usize, c: usize, w: &[f32], b: &[f32], eps: f32) {
    wide!(norm(x: &mut [f32], rows: usize, c: usize, w: &[f32], b: &[f32], eps: f32));
    norm(x, rows, c, w, b, eps);
}

#[inline(always)]
fn norm(x: &mut [f32], rows: usize, c: usize, w: &[f32], b: &[f32], eps: f32) {
    const N: usize = 8;
    for group in x[..rows * c].chunks_mut(N * c) {
        let count = group.len() / c;
        let (mut mean, mut m2) = ([0.0f32; N], [0.0f32; N]);
        for h in 0..c {
            let step = (h + 1) as f32;
            let v: [f32; N] =
                core::array::from_fn(|r| if r < count { group[r * c + h] } else { 0.0 });
            for r in 0..N {
                let d = v[r] - mean[r];
                mean[r] += d / step;
                m2[r] += d * (v[r] - mean[r]);
            }
        }
        for (r, row) in group.chunks_exact_mut(c).enumerate() {
            let std = (m2[r] / c as f32 + eps).sqrt();
            for ((v, &wv), &bv) in row.iter_mut().zip(w).zip(b) {
                *v = (*v - mean[r]) / std * wv + bv;
            }
        }
    }
}
