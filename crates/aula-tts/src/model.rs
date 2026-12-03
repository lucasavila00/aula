//! The model: the aula-voice student. Its body (the text encoder, the duration predictor and the
//! frame transformers) and its head (ConvNeXt blocks and an inverse STFT).

use crate::fft::Plan;
use crate::kernels::{
    BLOCK_TENSORS, StackWork, blocks, conv, depthwise, gemm, im2col_weight, layer_norm, linear,
    pack, predictor, stack, take,
};
use crate::mlas::{exp, gelu};
use crate::musl;
use crate::tables::STUDENT_WINDOW;
use crate::weights::{CHANNELS, Weights, tensor_list};

// The head.
pub const HOP: usize = 300;
const FFT: usize = 1200;
const BINS: usize = FFT / 2 + 1;
const HEAD: usize = 256;
const INNER: usize = 768;
const HEAD_KERNEL: usize = 7;
const HEAD_BLOCK: usize = 9;
/// The K block of the DFT MatMul (two activations): MLAS's stride rule for n = 1200, k = 1202.
const DFT_BLOCK: usize = 128;

/// The model's `speed` input: always 1: the durations as the model predicts them. The engine gives no
/// other speed, because another speed adds a vowel at the end of a short input (aula issue #527).
pub(crate) const SPEED: f32 = 1.0;

/// The largest duration logit that counts: log(401) in float32.
pub(crate) const TOP_LOGIT: f32 = 5.993_961_3_f64 as f32;

const fn stack_tensors(layers: usize) -> usize {
    layers * BLOCK_TENSORS + 2
}

/// The index of the first tensor of each part.
struct Layout {
    voices: usize,
    encoder: usize,
    duration: usize,
    frame_voices: usize,
    prosody: usize,
    prosody_head: usize,
    acoustic: usize,
    after: usize,
}

fn layout() -> Layout {
    let encoder = 2;
    let duration = encoder + stack_tensors(4);
    let frame_voices = duration + 10;
    let prosody = frame_voices + 3;
    let prosody_head = prosody + stack_tensors(2);
    let acoustic = prosody_head + 4;
    Layout {
        voices: 1,
        encoder,
        duration,
        frame_voices,
        prosody,
        prosody_head,
        acoustic,
        after: acoustic + stack_tensors(5),
    }
}

/// The work space of a call. It grows to the longest input, then stays.
#[derive(Default)]
pub struct Scratch {
    stack: StackWork,
    embed: Vec<f32>,
    pub hidden: Vec<f32>,
    pub logits: Vec<f32>,
    features: Vec<f32>,
    frames: Vec<f32>,
    prosody_hidden: Vec<f32>,
    prosody: Vec<f32>,
    voiced: Vec<f32>,
    condition: Vec<f32>,
    acoustic: Vec<f32>,
    fft_work: Vec<f32>,
    segment: Vec<f32>,
    spectrum: Vec<f32>,
    wave: Vec<f32>,
    envelope: Vec<f32>,
    head_input: Vec<f32>,
    head_x: Vec<f32>,
    head_y: Vec<f32>,
    head_inner: Vec<f32>,
    head_update: Vec<f32>,
    head_out: Vec<f32>,
    columns: Vec<f32>,
    zeros: Vec<f32>,
    owner: Vec<u32>,
}

impl Scratch {
    /// The bytes it holds.
    pub fn bytes(&self) -> usize {
        let v = [
            &self.embed,
            &self.hidden,
            &self.logits,
            &self.features,
            &self.frames,
            &self.prosody_hidden,
            &self.prosody,
            &self.voiced,
            &self.condition,
            &self.acoustic,
            &self.fft_work,
            &self.segment,
            &self.spectrum,
            &self.wave,
            &self.envelope,
            &self.head_input,
            &self.head_x,
            &self.head_y,
            &self.head_inner,
            &self.head_update,
            &self.head_out,
            &self.columns,
            &self.zeros,
        ];
        4 * (v.iter().map(|v| v.capacity()).sum::<usize>()
            + self.stack.floats()
            + self.owner.capacity())
    }
}

/// A model and its tensors.
pub struct Model {
    pub vocab: usize,
    pub voices: usize,
    head_blocks: usize,
    t: Vec<Vec<f32>>,
    l: Layout,
    conv1: Vec<f32>,
    conv2: Vec<f32>,
    embed: Vec<f32>,
    plan: Plan,
    /// The inverse DFT as a matrix [1202, 1200] (only in the parity build).
    basis: Option<Vec<f32>>,
}

/// The inverse DFT as the graph builds it: rows k < 601 are W[k] cos(angle), rows 601 + k
/// are -W[k] sin(angle), angle = ((k n) mod 1200) * float32(2 pi / 1200); W = 1/1200 for bins 0 and
/// 600, 2/1200 for the others.
fn student_basis() -> Vec<f32> {
    let step = f32::from_bits(0x3bab_92a6);
    let mut basis = vec![0.0f32; 2 * BINS * FFT];
    for k in 0..BINS {
        let w = f32::from_bits(if k == 0 || k == BINS - 1 { 0x3a5a_740e } else { 0x3ada_740e });
        for n in 0..FFT {
            let angle = ((k * n) % FFT) as f32 * step;
            basis[k * FFT + n] = w * libm::cosf(angle);
            basis[(BINS + k) * FFT + n] = -w * libm::sinf(angle);
        }
    }
    pack(&basis, 2 * BINS, FFT)
}

impl Model {
    /// A model from checked weights. `parity`: the DFT as a matrix product, as the graph does it.
    pub fn new(w: Weights, parity: bool) -> Model {
        let l = layout();
        let mut t = w.tensors;
        // The weights of the linear layers, packed for `gemm`.
        let linear = [
            "qkv.weight",
            "attention.out.weight",
            "expand.weight",
            "project.weight",
            "duration.out.weight",
            "frame_position.weight",
            "prosody_head.weight",
            "prosody_projection.weight",
            "head.out.weight",
        ];
        for (tensor, (name, shape)) in
            t.iter_mut().zip(tensor_list(w.vocab, w.voices, w.head_blocks))
        {
            if linear.iter().any(|suffix| name.ends_with(suffix)) {
                *tensor = pack(tensor, shape[0], shape[1]);
            }
        }
        let conv1 = im2col_weight(&t[l.duration], 3, CHANNELS, 128);
        let conv2 = im2col_weight(&t[l.duration + 4], 3, 128, 128);
        let embed = im2col_weight(&t[l.after], HEAD_KERNEL, CHANNELS + 3, HEAD);
        let mut model = Model {
            vocab: w.vocab,
            voices: w.voices,
            head_blocks: w.head_blocks,
            t,
            l,
            conv1,
            conv2,
            embed,
            plan: Plan::new(FFT),
            basis: None,
        };
        model.set_parity(parity);
        model
    }

    /// Chooses the DFT: a matrix product (parity) or the FFT.
    pub fn set_parity(&mut self, parity: bool) {
        self.basis = parity.then(student_basis);
    }

    /// Whether the DFT is a matrix product.
    pub fn parity(&self) -> bool {
        self.basis.is_some()
    }

    /// The weight file's tensors and the work space, in bytes.
    pub fn weight_bytes(&self) -> usize {
        4 * (self.t.iter().map(|v| v.len()).sum::<usize>()
            + self.conv1.len()
            + self.conv2.len()
            + self.embed.len()
            + self.basis.as_ref().map_or(0, |b| b.len()))
    }

    /// The encoder output (to `s.hidden` [count, CHANNELS]) and the duration logits (to `s.logits`
    /// [count]). The ids and the voice are checked.
    pub fn encode(&self, ids: &[u32], voice: usize, s: &mut Scratch) {
        let l = &self.l;
        let t = &self.t;
        let count = ids.len();
        let x = take(&mut s.embed, count * CHANNELS);
        let voices = &t[l.voices][voice * CHANNELS..(voice + 1) * CHANNELS];
        for (i, row) in x.chunks_exact_mut(CHANNELS).enumerate() {
            let e = &t[0][ids[i] as usize * CHANNELS..(ids[i] as usize + 1) * CHANNELS];
            for c in 0..CHANNELS {
                row[c] = e[c] + voices[c];
            }
        }
        let hidden = take(&mut s.hidden, count * CHANNELS);
        stack(&t[l.encoder..l.encoder + stack_tensors(4)], 4, x, count, hidden, &mut s.stack);
        let logits = take(&mut s.logits, count);
        predictor(
            &t[l.duration..l.duration + 10],
            &self.conv1,
            &self.conv2,
            hidden,
            count,
            1,
            logits,
            &mut s.stack,
        );
    }

    /// The frames of each token from the logits of `encode`: round((exp(clip(x, 0, log 401)) - 1) /
    /// [`SPEED`]), ties to even, at least 1.
    pub fn durations(&self, logits: &[f32]) -> Vec<u32> {
        logits
            .iter()
            .map(|&x| {
                let value = ((exp(x.clamp(0.0, TOP_LOGIT)) - 1.0) / SPEED).round_ties_even();
                if value >= 1.0 { value as u32 } else { 1 }
            })
            .collect()
    }

    /// The audio of a call after `encode`, for the given durations (their sum is `total`, at least 1).
    pub fn audio(&self, ids: &[u32], durations: &[u32], voice: usize, s: &mut Scratch) -> Vec<f32> {
        let l = &self.l;
        let t = &self.t;
        let total: usize = durations.iter().map(|&d| d as usize).sum();
        s.owner.clear();
        for (i, &d) in durations.iter().enumerate() {
            s.owner.extend(core::iter::repeat_n(i as u32, d as usize));
        }
        let owner = &s.owner;
        // The length expansion.
        let features = take(&mut s.features, total * 3);
        let mut start = 0;
        let mut previous = u32::MAX;
        for i in 0..total {
            let token = owner[i];
            if token != previous {
                start = i;
                previous = token;
            }
            let owned = durations[token as usize].max(1);
            let relative = ((i - start) as f32 + 0.5) / owned as f32;
            features[3 * i] = relative;
            features[3 * i + 1] = 1.0 - relative;
            features[3 * i + 2] = musl::logf(1.0 + owned as f32) / 4.0;
        }
        let x = take(&mut s.frames, total * CHANNELS);
        linear(
            features,
            total,
            3,
            &t[l.frame_voices + 1],
            &t[l.frame_voices + 2],
            CHANNELS,
            x,
            false,
        );
        let voices = &t[l.frame_voices][voice * CHANNELS..(voice + 1) * CHANNELS];
        for (i, row) in x.chunks_exact_mut(CHANNELS).enumerate() {
            let h = &s.hidden[owner[i] as usize * CHANNELS..(owner[i] as usize + 1) * CHANNELS];
            for c in 0..CHANNELS {
                row[c] = (h[c] + row[c]) + voices[c];
            }
        }
        // Frame transformer A and the prosody head.
        let prosody_hidden = take(&mut s.prosody_hidden, total * CHANNELS);
        stack(
            &t[l.prosody..l.prosody + stack_tensors(2)],
            2,
            x,
            total,
            prosody_hidden,
            &mut s.stack,
        );
        let prosody = take(&mut s.prosody, total * 3);
        linear(
            prosody_hidden,
            total,
            CHANNELS,
            &t[l.prosody_head],
            &t[l.prosody_head + 1],
            3,
            prosody,
            false,
        );
        let vowels = &t[l.after + 4 + self.head_blocks * HEAD_BLOCK + 4];
        let voiced = take(&mut s.voiced, total);
        for i in 0..total {
            let mut v = prosody[3 * i + 1];
            if vowels[ids[owner[i] as usize] as usize] > 0.5 && v < 2.0 {
                v = 2.0;
            }
            voiced[i] = if v > 0.0 { 1.0 } else { 0.0 };
        }
        let condition = take(&mut s.condition, total * 3);
        for i in 0..total {
            condition[3 * i] = prosody[3 * i].clamp(-2.0, 1.5);
            condition[3 * i + 1] = voiced[i];
            condition[3 * i + 2] = prosody[3 * i + 2].clamp(-4.5, 3.0);
        }
        // Frame transformer B.
        linear(
            condition,
            total,
            3,
            &t[l.prosody_head + 2],
            &t[l.prosody_head + 3],
            CHANNELS,
            prosody_hidden,
            true,
        );
        let acoustic = take(&mut s.acoustic, total * CHANNELS);
        stack(
            &t[l.acoustic..l.acoustic + stack_tensors(5)],
            5,
            prosody_hidden,
            total,
            acoustic,
            &mut s.stack,
        );
        self.head(total, s)
    }

    fn head(&self, frames: usize, s: &mut Scratch) -> Vec<f32> {
        let first = self.l.after;
        let t = &self.t;
        const IN: usize = CHANNELS + 3;
        let input = take(&mut s.head_input, frames * IN);
        for i in 0..frames {
            input[i * IN..i * IN + CHANNELS]
                .copy_from_slice(&s.acoustic[i * CHANNELS..(i + 1) * CHANNELS]);
            input[i * IN + CHANNELS..(i + 1) * IN].copy_from_slice(&s.condition[i * 3..i * 3 + 3]);
        }
        let x = take(&mut s.head_x, frames * HEAD);
        conv(input, frames, IN, &self.embed, &t[first + 1], HEAD, HEAD_KERNEL, x, &mut s.columns);
        layer_norm(x, frames, HEAD, &t[first + 2], &t[first + 3]);
        let y = take(&mut s.head_y, frames * HEAD);
        let inner = take(&mut s.head_inner, frames * INNER);
        let update = take(&mut s.head_update, frames * HEAD);
        for b in 0..self.head_blocks {
            let w = &t[first + 4 + b * HEAD_BLOCK..first + 4 + (b + 1) * HEAD_BLOCK];
            depthwise(x, frames, HEAD, &w[0], &w[1], y, &mut s.zeros);
            layer_norm(y, frames, HEAD, &w[2], &w[3]);
            linear(y, frames, HEAD, &w[4], &w[5], INNER, inner, false);
            gelu(inner);
            linear(inner, frames, INNER, &w[6], &w[7], HEAD, update, false);
            for (xr, ur) in x.chunks_exact_mut(HEAD).zip(update.chunks_exact(HEAD)) {
                for c in 0..HEAD {
                    xr[c] += w[8][c] * ur[c];
                }
            }
        }
        let last = first + 4 + self.head_blocks * HEAD_BLOCK;
        layer_norm(x, frames, HEAD, &t[last], &t[last + 1]);
        let out = take(&mut s.head_out, frames * 2 * BINS);
        linear(x, frames, HEAD, &t[last + 2], &t[last + 3], 2 * BINS, out, false);
        self.istft(frames, s)
    }

    /// The inverse STFT of the head's output [frames, 1202] (log magnitudes, then phases).
    fn istft(&self, frames: usize, s: &mut Scratch) -> Vec<f32> {
        let out = &mut s.head_out[..frames * 2 * BINS];
        // Exp(Clip(x, max 6)) times Cos and Sin of the phase: [re (601), im (601)] for each frame.
        for row in out.chunks_exact_mut(2 * BINS) {
            let (magnitudes, phases) = row.split_at_mut(BINS);
            for k in 0..BINS {
                let magnitude = exp(magnitudes[k].min(6.0));
                let phase = phases[k];
                magnitudes[k] = magnitude * libm::cosf(phase);
                phases[k] = magnitude * libm::sinf(phase);
            }
        }
        let window: [f32; FFT] = core::array::from_fn(|i| f32::from_bits(STUDENT_WINDOW[i]));
        // The frames [frames, 1200], times the window.
        let wave_frames = take(&mut s.segment, frames * FFT);
        match &self.basis {
            Some(basis) => gemm(
                out,
                frames,
                2 * BINS,
                basis,
                FFT,
                &blocks(2 * BINS, DFT_BLOCK),
                None,
                false,
                wave_frames,
            ),
            None => {
                let plan = &self.plan;
                let fft_work = take(&mut s.fft_work, plan.work_size());
                let spectrum = take(&mut s.spectrum, 2 * BINS);
                for (row, frame) in
                    out.chunks_exact(2 * BINS).zip(wave_frames.chunks_exact_mut(FFT))
                {
                    for k in 0..BINS {
                        spectrum[2 * k] = row[k];
                        spectrum[2 * k + 1] = row[BINS + k];
                    }
                    plan.irfft(spectrum, frame, fft_work);
                }
            }
        }
        for frame in wave_frames.chunks_exact_mut(FFT) {
            for (v, w) in frame.iter_mut().zip(&window) {
                *v *= w;
            }
        }
        // Overlap-add as the graph: four quarters of each frame, padded and added as
        // ((q0 + q1) + q2) + q3; the envelope the same from the squared window.
        let squares: [f32; FFT] = core::array::from_fn(|i| window[i] * window[i]);
        let chunks = frames + 3;
        let wave = take(&mut s.wave, chunks * HOP);
        let envelope = take(&mut s.envelope, chunks * HOP);
        for j in 0..chunks {
            for i in 0..HOP {
                let part = |q: usize| -> (f32, f32) {
                    if j >= q && j - q < frames {
                        (wave_frames[(j - q) * FFT + q * HOP + i], squares[q * HOP + i])
                    } else {
                        (0.0, 0.0)
                    }
                };
                let (p0, p1, p2, p3) = (part(0), part(1), part(2), part(3));
                wave[j * HOP + i] = ((p0.0 + p1.0) + p2.0) + p3.0;
                envelope[j * HOP + i] = ((p0.1 + p1.1) + p2.1) + p3.1;
            }
        }
        let pad = (FFT - HOP) / 2;
        (0..frames * HOP).map(|i| wave[i + pad] / envelope[i + pad].max(1e-8)).collect()
    }
}
