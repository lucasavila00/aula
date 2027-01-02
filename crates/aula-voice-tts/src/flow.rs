//! The network that samples the pitch, the voicing and the energy of a call (the setting `prosody` "flow"), or the
//! lengths of its tokens (the setting `durations` "flow"): aula-voice's `flow.py`. With the setting `high_levels`, the
//! first one also samples the levels of the highs of each frame. It goes from noise to one contour
//! (flow matching) in [`STEPS`] steps of DPM-Solver++ (2M): one of the ways to say a text, not their average.
//!
//! The noise is a function of the tokens only ([`text_key`]), so the same tokens give the same audio on every
//! run. Each frame has the noise of its place in its token. So when a token gets one frame more, the other tokens keep
//! their noise, and the melody stays.

use aula_kernels::transformer::{HEADS, StackWork, attend, depthwise, linear, rotary_table, take};
use aula_kernels::{GemmScratch, exp, gelu, layer_norm_welford as layer_norm};

use crate::model::{SEED, hash32};
use crate::weights::CHANNELS;

/// The channels of the network and of one of its attention heads.
const WIDTH: usize = 128;
const HEAD_WIDTH: usize = WIDTH / HEADS;
const INNER: usize = 384;
const KERNEL: usize = 7;
const BLOCKS: usize = 4;
/// The cosines, and the sines, of the time.
const WAVES: usize = FREQUENCIES.len();
/// The scale and the shift of the input of the attention, then those of the feed-forward part.
const SCALES: usize = 4;
const STEPS: usize = TIMES.len();
/// The token at both ends of a call. It is not a part of the text.
const PAD: u32 = 0;
/// The start number of the noise of the pitch, and that of the lengths.
pub(crate) const FLOW_SEED: u32 = SEED.wrapping_add(2_000_003);
pub(crate) const DURATION_SEED: u32 = SEED.wrapping_add(3_000_017);
/// What the noise of the levels adds to the number of the text. So the levels do not change the noise of the pitch.
const LEVEL_SEED: u32 = 1_000_033;
/// The pitch, the voicing and the energy: the first curves of a frame. The levels of the highs come after them.
pub(crate) const CURVES: usize = 3;

/// The time of the flow at each step, 0 to 1: `grid(8)` of `flow.py` in float32. The last time, 1, has no step.
const TIMES: [u32; 8] = [
    0x0000_0000,
    0x3db5_f350,
    0x3e42_8f60,
    0x3e9c_71c8,
    0x3ee0_0000,
    0x3f16_343f,
    0x3f40_0000,
    0x3f68_f5c2,
];
/// How each step moves the sample x, from the answer `end` of the network and the one of the step before
/// (DPM-Solver++ 2M): `x = rest * x + gain * (end + turn * (end - before))`. A row is `[rest, gain, turn]`. The
/// numbers depend on the times only: `walk` of `flow.py` in float64, then in float32. The first two steps and the
/// last one have no turn.
const MOVES: [[u32; 3]; STEPS] = [
    [0x3f69_4196, 0x3db5_f350, 0],
    [0x3f63_942a, 0x3de3_5eb2, 0],
    [0x3f5b_7a8f, 0x3e12_15c4, 0x3eb7_7114],
    [0x3f4f_5c29, 0x3e42_8f5a, 0x3ee7_d72c],
    [0x3f3c_14e5, 0x3e87_d635, 0x3f07_3840],
    [0x3f1a_dd3c, 0x3eca_4587, 0x3f1f_1fcc],
    [0x3eb8_51f0, 0x3f23_d708, 0x3f4f_e1e0],
    [0x0000_0000, 0x3f80_0000, 0],
];
/// 2 ** linspace(0, 10, 32), as PyTorch gives it in float32.
const FREQUENCIES: [u32; 32] = [
    0x3f80_0000,
    0x3fa0_1288,
    0x3fc8_2e56,
    0x3ffa_56e7,
    0x401c_886f,
    0x4043_c134,
    0x4074_cdd8,
    0x4099_1260,
    0x40bf_6d21,
    0x40ef_641f,
    0x4115_afe7,
    0x413b_318e,
    0x416a_190a,
    0x4192_6098,
    0x41b7_0df0,
    0x41e4_ebe9,
    0x420f_2408,
    0x4233_01c1,
    0x425f_dc1d,
    0x428b_f9c5,
    0x42af_0c7b,
    0x42da_e8f3,
    0x4308_e16f,
    0x432b_2d9d,
    0x4356_11ce,
    0x4385_da9d,
    0x43a7_64a3,
    0x43d1_560e,
    0x4402_e4ee,
    0x4423_b11b,
    0x444c_b51a,
    0x4480_0000,
];
/// The rotary inverse frequencies 1 / 10000^(2i / 32), as PyTorch gives them in float32.
const INVERSE_FREQUENCIES: [u32; HEAD_WIDTH / 2] = [
    0x3f80_0000,
    0x3f0f_f59a,
    0x3ea1_e89b,
    0x3e36_1887,
    0x3dcc_cccd,
    0x3d66_55c2,
    0x3d01_86e3,
    0x3c91_ad39,
    0x3c23_d70a,
    0x3bb8_449c,
    0x3b4f_3e38,
    0x3ae9_1528,
    0x3a83_126f,
    0x3a13_6a16,
    0x39a5_cb60,
    0x393a_7753,
];

/// The tensors before the blocks (`states`, `curves`, `time1` and `time2`), those of a block, and all of them.
const BEFORE: usize = 8;
const BLOCK: usize = 11;
const AFTER: usize = BEFORE + BLOCKS * BLOCK;
pub(crate) const TENSORS: usize = AFTER + 6;

/// Calls `add` with the name and the shape of each tensor, in the order of [`Flow::sample`].
pub(crate) fn tensors(prefix: &str, curves: usize, add: &mut dyn FnMut(String, &[usize])) {
    let linear = |name: String, from: usize, to: usize, add: &mut dyn FnMut(String, &[usize])| {
        add(format!("{name}.weight"), &[from, to]);
        add(format!("{name}.bias"), &[to]);
    };
    linear(format!("{prefix}.states"), CHANNELS, WIDTH, add);
    linear(format!("{prefix}.curves"), curves, WIDTH, add);
    linear(format!("{prefix}.time1"), 2 * WAVES, WIDTH, add);
    linear(format!("{prefix}.time2"), WIDTH, SCALES * WIDTH, add);
    for b in 0..BLOCKS {
        let p = format!("{prefix}.blocks.{b}");
        linear(format!("{p}.attention.qkv"), WIDTH, 3 * WIDTH, add);
        linear(format!("{p}.attention.out"), WIDTH, WIDTH, add);
        add(format!("{p}.depthwise.weight"), &[KERNEL, WIDTH]);
        add(format!("{p}.depthwise.bias"), &[WIDTH]);
        linear(format!("{p}.expand"), WIDTH, INNER, add);
        linear(format!("{p}.project"), INNER, WIDTH, add);
        // A matrix [SCALES, WIDTH] of PyTorch: the file has each matrix transposed.
        add(format!("{p}.time"), &[WIDTH, SCALES]);
    }
    add(format!("{prefix}.norm.weight"), &[WIDTH]);
    add(format!("{prefix}.norm.bias"), &[WIDTH]);
    linear(format!("{prefix}.out"), WIDTH, curves, add);
    add(format!("{prefix}.mean"), &[curves]);
    add(format!("{prefix}.scale"), &[curves]);
}

/// The number of a text: the sum of a hash of each place and its token, from the start number `seed`. The pads
/// do not count.
fn text_key(ids: &[u32], seed: u32) -> u32 {
    ids.iter().enumerate().filter(|&(_, &id)| id != PAD).fold(
        seed.wrapping_add(hash32(0)),
        |key, (place, &id)| {
            key.wrapping_add(hash32((place as u32).wrapping_mul(1 << 16).wrapping_add(id)))
        },
    )
}

/// Normal numbers, by the formula of Box and Muller from two hashes each.
fn noise<'a>(key: u32, out: impl Iterator<Item = &'a mut f32>) {
    let uniform = |n: u32| (hash32(key.wrapping_add(n)) as f64 + 0.5) / 4_294_967_296.0;
    for (i, value) in out.enumerate() {
        let (first, second) = (uniform(2 * i as u32), uniform(2 * i as u32 + 1));
        let radius = (-2.0 * libm::log(first)).sqrt();
        *value = (radius * libm::cos(2.0 * core::f64::consts::PI * second)) as f32;
    }
}

/// The work space of a call. It grows to the longest input, then stays.
#[derive(Default)]
pub(crate) struct FlowWork {
    rotary: Vec<f32>,
    /// The states of the rows, in the channels of the network: the same for each step.
    states: Vec<f32>,
    x: Vec<f32>,
    h: Vec<f32>,
    qkv: Vec<f32>,
    inner: Vec<f32>,
    end: Vec<f32>,
    /// The answer of the network at the step before.
    before: Vec<f32>,
    zeros: Vec<f32>,
}

/// A network: its numbers for each row, and what it computes from the time of each step only.
pub(crate) struct Flow {
    /// [`CURVES`], and the levels of the highs of a voice that has them, or 1 for the lengths.
    pub curves: usize,
    /// The start number of its noise.
    seed: u32,
    /// For each step and each block: 1 + the scale and the shift of the attention, then the same for the
    /// feed-forward part [STEPS, BLOCKS, SCALES, WIDTH].
    scales: Vec<f32>,
    ones: Vec<f32>,
    zeros: Vec<f32>,
}

impl Flow {
    /// From the tensors of the network, each linear weight packed.
    pub fn new(w: &[Vec<f32>], seed: u32) -> Flow {
        let mut work = GemmScratch::new(SCALES * WIDTH, WIDTH);
        let mut scales = Vec::with_capacity(STEPS * BLOCKS * SCALES * WIDTH);
        for bits in TIMES {
            let time = f32::from_bits(bits);
            let mut wave = [0.0f32; 2 * WAVES];
            for (i, &frequency) in FREQUENCIES.iter().enumerate() {
                let angle = time * f32::from_bits(frequency) * core::f32::consts::PI / 2.0;
                wave[i] = libm::cosf(angle);
                wave[WAVES + i] = libm::sinf(angle);
            }
            let mut hidden = [0.0f32; WIDTH];
            linear(&wave, 1, 2 * WAVES, &w[4], Some(&w[5]), WIDTH, &mut hidden, false, &mut work);
            for v in &mut hidden {
                *v *= 1.0 / (1.0 + exp(-*v)); // SiLU
            }
            let mut shared = [0.0f32; SCALES * WIDTH];
            linear(
                &hidden,
                1,
                WIDTH,
                &w[6],
                Some(&w[7]),
                SCALES * WIDTH,
                &mut shared,
                false,
                &mut work,
            );
            for b in 0..BLOCKS {
                let own = &w[BEFORE + b * BLOCK + BLOCK - 1];
                for part in 0..SCALES {
                    let one = if part % 2 == 0 { 1.0 } else { 0.0 };
                    scales.extend(
                        (0..WIDTH)
                            .map(|c| one + (shared[part * WIDTH + c] + own[c * SCALES + part])),
                    );
                }
            }
        }
        Flow {
            curves: w[AFTER + 4].len(),
            seed,
            scales,
            ones: vec![1.0; WIDTH],
            zeros: vec![0.0; WIDTH],
        }
    }

    /// The noise of the tokens of the text `ids`, a row for each: the start of [`Flow::sample`] for the lengths.
    pub fn noise_of_tokens(&self, ids: &[u32], out: &mut [f32]) {
        self.noise_of_rows(text_key(ids, self.seed), out);
    }

    /// The noise of the frames of the text `ids`, for the frames of each token `durations`: the start of [`Flow::sample`] for the
    /// pitch. Each token has a start number of its own.
    pub fn noise_of_frames(&self, ids: &[u32], durations: &[u32], out: &mut [f32]) {
        let key = text_key(ids, self.seed);
        let mut rest = out;
        for (token, &frames) in durations.iter().enumerate() {
            let (rows, after) = rest.split_at_mut(frames as usize * self.curves);
            self.noise_of_rows(key.wrapping_add(hash32(token as u32)), rows);
            rest = after;
        }
    }

    fn noise_of_rows(&self, key: u32, out: &mut [f32]) {
        let (curves, own) = (self.curves, self.curves.min(CURVES));
        noise(key, out.chunks_exact_mut(curves).flat_map(|row| &mut row[..own]));
        let levels = out.chunks_exact_mut(curves).flat_map(|row| &mut row[own..]);
        noise(key.wrapping_add(LEVEL_SEED), levels);
    }

    /// One contour, from its noise in `out` [rows, curves] and the states of its rows [rows, CHANNELS], to `out` in
    /// the units of the labels. `w` are the tensors of
    /// [`tensors`], each linear weight packed.
    pub fn sample(
        &self,
        w: &[Vec<f32>],
        states: &[f32],
        rows: usize,
        out: &mut [f32],
        s: &mut FlowWork,
        work: &mut StackWork,
    ) {
        let curves = self.curves;
        let rotary = take(&mut s.rotary, rows * HEAD_WIDTH);
        rotary_table(rows, &INVERSE_FREQUENCIES, rotary);
        let from = take(&mut s.states, rows * WIDTH);
        linear(states, rows, CHANNELS, &w[0], Some(&w[1]), WIDTH, from, false, &mut work.gemm);
        let x = take(&mut s.x, rows * WIDTH);
        let h = take(&mut s.h, rows * WIDTH);
        let qkv = take(&mut s.qkv, rows * 3 * WIDTH);
        let inner = take(&mut s.inner, rows * INNER);
        let end = take(&mut s.end, rows * curves);
        let before = take(&mut s.before, rows * curves);
        for (step, [rest, gain, turn]) in
            MOVES.map(|m| m.map(f32::from_bits)).into_iter().enumerate()
        {
            x.copy_from_slice(from);
            linear(out, rows, curves, &w[2], Some(&w[3]), WIDTH, x, true, &mut work.gemm);
            for b in 0..BLOCKS {
                let t = &w[BEFORE + b * BLOCK..BEFORE + (b + 1) * BLOCK];
                let at = (step * BLOCKS + b) * SCALES * WIDTH;
                let (first, second) =
                    self.scales[at..at + SCALES * WIDTH].split_at(SCALES / 2 * WIDTH);
                self.scaled_norm(x, first, h);
                linear(h, rows, WIDTH, &t[0], Some(&t[1]), 3 * WIDTH, qkv, false, &mut work.gemm);
                attend::<WIDTH, HEAD_WIDTH>(qkv, rows, rotary, h, work);
                linear(h, rows, WIDTH, &t[2], Some(&t[3]), WIDTH, x, true, &mut work.gemm);
                let y = &mut qkv[..rows * WIDTH];
                self.scaled_norm(x, second, y);
                depthwise::<KERNEL, _>(y, rows, WIDTH, &t[4], &t[5], h, &mut s.zeros);
                linear(h, rows, WIDTH, &t[6], Some(&t[7]), INNER, inner, false, &mut work.gemm);
                gelu(inner);
                linear(inner, rows, INNER, &t[8], Some(&t[9]), WIDTH, x, true, &mut work.gemm);
            }
            layer_norm(x, rows, WIDTH, &w[AFTER], &w[AFTER + 1]);
            linear(
                x,
                rows,
                WIDTH,
                &w[AFTER + 2],
                Some(&w[AFTER + 3]),
                curves,
                end,
                false,
                &mut work.gemm,
            );
            for ((v, &e), old) in out.iter_mut().zip(&*end).zip(&mut *before) {
                let goal = if turn == 0.0 { e } else { e + turn * (e - *old) };
                *v = rest * *v + gain * goal;
                *old = e;
            }
        }
        let (mean, scale) = (&w[AFTER + 4], &w[AFTER + 5]);
        for row in out.chunks_exact_mut(curves) {
            for c in 0..curves {
                row[c] = row[c] * scale[c] + mean[c];
            }
        }
    }

    /// The layer norm of each row of x with no weights, times the scale and plus the shift of `scales`
    /// [2, WIDTH], to y.
    fn scaled_norm(&self, x: &[f32], scales: &[f32], y: &mut [f32]) {
        y.copy_from_slice(x);
        layer_norm(y, y.len() / WIDTH, WIDTH, &self.ones, &self.zeros);
        let (scale, shift) = scales.split_at(WIDTH);
        for row in y.as_chunks_mut::<WIDTH>().0 {
            for c in 0..WIDTH {
                row[c] = row[c] * scale[c] + shift[c];
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    /// aula-voice's `flow.text_key` and `flow.noise`: the bits of the first four frames.
    #[test]
    fn the_noise_of_a_text_is_that_of_aula_voice() {
        assert_eq!(text_key(&[0, 50, 83, 156, 0], FLOW_SEED), 255_237_063);
        let mut got = [0.0f32; 4 * 3];
        noise(255_237_063, got.iter_mut());
        assert_eq!(
            got.map(f32::to_bits),
            [
                0xbe0f_d41c,
                0xbf13_d8a7,
                0xc01d_5750,
                0x3ed5_3ab3,
                0xbfd7_6819,
                0x3eb1_f499,
                0x3fc4_934f,
                0x3f83_1164,
                0xbf09_9316,
                0x3e71_f826,
                0x3f1a_a07c,
                0xbccd_4e1d,
            ]
        );
    }

    /// aula-voice's `flow.frame_noise`: the pitch and the levels of the first frame of a token, of its second one and of another token.
    #[test]
    fn the_noise_of_a_frame_is_that_of_its_token() {
        let flow = Flow {
            curves: CURVES + 35,
            seed: FLOW_SEED,
            scales: Vec::new(),
            ones: Vec::new(),
            zeros: Vec::new(),
        };
        let mut got = [0.0f32; 9 * (CURVES + 35)];
        flow.noise_of_frames(&[0, 50, 83, 156, 0], &[1, 2, 3, 1, 2], &mut got);
        let bits = [0, 1, 2, 6].map(|frame| {
            let row = &got[frame * flow.curves..];
            [row[0], row[2], row[CURVES], row[CURVES + 1]].map(f32::to_bits)
        });
        assert_eq!(
            bits,
            [
                [0xbe0f_d41c, 0xc01d_5750, 0x3fa9_141b, 0xbf3a_80c8],
                [0x3ebb_c133, 0x3f8c_c6f7, 0x401e_813d, 0x3ed2_4957],
                [0xbf96_0810, 0xbe72_efbf, 0x3fe8_ca17, 0x3fce_0e7d],
                [0xbf16_4e10, 0x3f8d_f064, 0xbee6_e36e, 0xbf63_f45b],
            ]
        );
    }
}
