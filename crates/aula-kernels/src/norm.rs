/// Layer norm of each row, in place. Welford's mean and M2 in `f32`.
///
/// Epsilon is `1e-5`. Eight rows share the loop, and each row is still its own norm.
/// `std = sqrt(M2 / c + eps)`, then `y = (x - mean) / std * w + b`.
///
/// This is the duration model's norm. The tagger uses a two-pass norm with epsilon `1e-8`.
/// Do not swap the two formulas.
pub fn layer_norm_welford(x: &mut [f32], rows: usize, c: usize, w: &[f32], b: &[f32]) {
    const N: usize = 8;
    let eps = 1e-5_f64 as f32;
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

/// Layer norm of one row, from `x` to `y`. Two passes: the mean, then the variance.
///
/// Epsilon is `1e-8`. `y = (x - mean) * (1 / sqrt(variance / n + eps)) * gain + bias`.
///
/// This is the tagger's norm. The duration model uses [`layer_norm_welford`].
/// Do not swap the two formulas.
pub fn layer_norm_two_pass(x: &[f32], gain: &[f32], bias: &[f32], y: &mut [f32]) {
    let n = x.len();
    let mut mean = 0.0f32;
    for &v in x {
        mean += v;
    }
    mean /= n as f32;
    let mut var = 0.0f32;
    for &v in x {
        let d = v - mean;
        var += d * d;
    }
    var = var / n as f32 + 1e-8;
    let scale = 1.0 / var.sqrt();
    for i in 0..n {
        y[i] = (x[i] - mean) * scale * gain[i] + bias[i];
    }
}
