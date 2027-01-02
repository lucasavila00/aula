//! The model: the aula-voice student. Its body (the text encoder, the frame transformers, and the two
//! networks that sample the lengths and the pitch) and its head (ConvNeXt with a seeded harmonic source,
//! then an inverse STFT).

use aula_kernels::transformer::{
    BLOCK_TENSORS, StackWork, WIDTH, depthwise, fill, linear, stack, take,
};
use aula_kernels::{
    Arena, each_rows, exp, fill_blocks, gelu, gemm, layer_norm_welford as layer_norm, pack, wide,
};

use crate::EngineError;
use crate::config::{Parts, Settings};
use crate::fft::Plan;
use crate::flow::{self, CURVES, Flow, FlowWork};
use crate::kernels::{conv, im2col_weight};
use crate::meaning::{self, MeaningWork, Vocabulary};
use crate::musl::{self, eight};
use crate::rate::{BIN_HZ, HARMONIC_LIMIT, PARTS, SampleRate};
use crate::weights::{
    ACOUSTIC_LAYERS, CHANNELS, ENCODER_LAYERS, FEEDFORWARD, HEAD, HEAD_INNER as INNER, HEAD_KERNEL,
    PROSODY_LAYERS, READING, STACK, TEXT_STATES, VOWELS, Weights,
};

// The head "convnext-src" of aula-voice. The values that config.json also has are checked against the
// model's config.json when the engine loads it (config.rs, aula issue #792). A frequency is in Hz, so it has the same bins
// at each sample rate ([`SampleRate`]).
/// The tensors of a block of the head.
const HEAD_BLOCK: usize = 9;
/// The K block of the DFT MatMul (two activations): MLAS's stride rule for n = 600, k = 602, and for the double of them.
const DFT_BLOCK: usize = 128;
pub(crate) const PITCH_REF: f32 = 200.0;
pub(crate) const F0_MIN: f32 = 50.0;
pub(crate) const F0_MAX: f32 = 600.0;
/// The soft edge of the source, in octaves above the band limit (`source_fade` of config.json;
/// aula-voice issue #138). The harmonics go on up to HARMONIC_LIMIT × 2^1
/// (5 kHz), at a level that falls from 1 at the limit to 0 at the end of the edge.
pub(crate) const SOURCE_FADE: f64 = 1.0;
/// ln(2) × SOURCE_FADE in float32: the divisor of the soft edge (model.fade_level).
const FADE_OCTAVES: f32 = (core::f64::consts::LN_2 * SOURCE_FADE) as f32;
pub(crate) const SEED: u32 = 20_261_203;
const NOISE_SEED: u32 = SEED.wrapping_add(1_000_003);
const MAX_HARMONICS: usize = 256;
/// The end of the soft edge in Hz: HARMONIC_LIMIT × 2^SOURCE_FADE (a const
/// cannot use powf, so the 2 is written out for SOURCE_FADE = 1).
const SOURCE_TOP: f64 = HARMONIC_LIMIT * 2.0;
const _: () = assert!(SOURCE_FADE == 1.0, "SOURCE_TOP is HARMONIC_LIMIT x 2^SOURCE_FADE");
/// Harmonics kept at the lowest F0: ceil(SOURCE_TOP / f0_min) (export.SourceGraph.top).
const TOP_HARMONICS: usize = 101;
const _: () = {
    let top = SOURCE_TOP / F0_MIN as f64;
    assert!(((TOP_HARMONICS - 1) as f64) < top && top <= TOP_HARMONICS as f64);
    assert!(TOP_HARMONICS < MAX_HARMONICS);
};
/// The output band (model.source_band with 0 octaves): the first bin above the band limit plus the
/// window's main lobe, the first k with k > HARMONIC_LIMIT / BIN_HZ + 2. From this bin, the head makes
/// the phase itself: the phasor of the source is 1.
const BAND_FROM: usize = 65;
const _: () = {
    let edge = HARMONIC_LIMIT / BIN_HZ + 2.0;
    assert!(BAND_FROM as f64 > edge && (BAND_FROM - 1) as f64 <= edge);
};
/// The input band (model.source_band with SOURCE_FADE octaves): the first k with
/// k > SOURCE_TOP / BIN_HZ + 2. From this bin, the features of the head have no source.
const INPUT_BAND_FROM: usize = 128;
const _: () = {
    let edge = SOURCE_TOP / BIN_HZ + 2.0;
    assert!(INPUT_BAND_FROM as f64 > edge && (INPUT_BAND_FROM - 1) as f64 <= edge);
};
/// The noise rule of the head, in Hz (`unvoiced_noise` of config.json): in a frame with voicing 0,
/// the bins above this frequency are the noise in time only, at the level of the two parts together.
pub(crate) const UNVOICED_NOISE: f64 = 4000.0;
/// The first bin above UNVOICED_NOISE.
const NOISE_FROM: usize = 101;
const _: () = {
    assert!(NOISE_FROM as f64 * BIN_HZ > UNVOICED_NOISE);
    assert!((NOISE_FROM - 1) as f64 * BIN_HZ <= UNVOICED_NOISE);
};
/// A breath is an unvoiced frame with an energy more than this below that of the loudest frame of the
/// call: 30 dB in the units of the energy of the condition (aula-voice `model.BREATH_BELOW`). All
/// its bins are the noise (`breath_noise` of config.json).
const BREATH_BELOW: f32 = 1.75;

/// The model's `speed` input: always 1: the durations as the model predicts them. The engine gives no
/// other speed, because another speed adds a vowel at the end of a short input (aula issue #527).
const SPEED: f32 = 1.0;

/// The largest duration logit that counts: log(401) in float32.
pub(crate) const TOP_LOGIT: f32 = 5.993_961_3_f64 as f32;

const fn stack_tensors(layers: usize) -> usize {
    layers * BLOCK_TENSORS + 2
}

/// The index of the first tensor of each part.
struct Layout {
    voices: usize,
    encoder: usize,
    /// The network that samples the lengths.
    duration: usize,
    frame_voices: usize,
    prosody: usize,
    /// The network that samples the curves of the frames.
    curves: usize,
    projection: usize,
    acoustic: usize,
    after: usize,
    vowels: usize,
    /// The token table, the encoder and the frame transformer of the text part of the two networks: those of the sound part
    /// for a voice with one text part.
    reading: usize,
    reading_encoder: usize,
    reading_stack: usize,
    /// The layer of what the language model knows, then the language model.
    text_states: Option<usize>,
}

fn layout(list: &[(String, Vec<usize>)]) -> Layout {
    let place = |name: &str| list.iter().position(|(other, _)| other == name);
    let encoder = 2;
    let duration = encoder + stack_tensors(ENCODER_LAYERS);
    let frame_voices = duration + flow::TENSORS;
    let prosody = frame_voices + 3;
    let curves = prosody + stack_tensors(PROSODY_LAYERS);
    let projection = curves + flow::TENSORS;
    let acoustic = projection + 2;
    let own = place(READING);
    Layout {
        voices: 1,
        encoder,
        duration,
        frame_voices,
        prosody,
        curves,
        projection,
        acoustic,
        after: acoustic + stack_tensors(ACOUSTIC_LAYERS),
        vowels: place(VOWELS).expect("the vowel table"),
        reading: own.unwrap_or(0),
        reading_encoder: own.map_or(encoder, |own| own + 1),
        reading_stack: own.map_or(prosody, |own| own + 1 + stack_tensors(ENCODER_LAYERS)),
        text_states: place(TEXT_STATES),
    }
}

/// The work space of a call. It grows to the longest input, then stays.
pub struct Scratch {
    /// The block that holds the buffers of the tokens. Sized in [`Scratch::grow_tokens`].
    arena: Arena,
    /// The time steps that `stack` has the size for.
    rows: usize,
    stack: StackWork,
    embed: Vec<f32, Arena>,
    /// The states of the tokens for the sound part.
    pub hidden: Vec<f32, Arena>,
    /// Those for the networks of the lengths and of the pitch, for a voice with a text part of its own for them.
    reading: Vec<f32, Arena>,
    meaning: MeaningWork,
    logits: Vec<f32, Arena>,
    features: Vec<f32>,
    frames: Vec<f32>,
    prosody_hidden: Vec<f32>,
    /// The states of the frames for the network of the pitch, as `reading`.
    pitch_states: Vec<f32>,
    prosody: Vec<f32>,
    flow: FlowWork,
    condition: Vec<f32>,
    /// The levels of the highs of each frame, for a voice that has them: 0 in an unvoiced frame.
    levels: Vec<f32>,
    /// What the levels add to the log magnitude of each bin.
    level_out: Vec<f32>,
    acoustic: Vec<f32>,
    frame: FrameWork,
    wave_frames: Vec<f32>,
    wave: Vec<f32>,
    envelope: Vec<f32>,
    head_input: Vec<f32>,
    head_x: Vec<f32>,
    head_y: Vec<f32>,
    head_inner: Vec<f32>,
    head_update: Vec<f32>,
    head_out: Vec<f32>,
    pitches: Vec<Pitch>,
    source_wave: Vec<f32>,
    /// The train of pulses of the highs, for a voice that has it.
    pulse_wave: Vec<f32>,
    /// What the head says about the pulses in each bin of each frame: their share, before the sigmoid, then their phase.
    pulses: Vec<f32>,
    source_features: Vec<f32>,
    complex: Vec<f32>,
    columns: Vec<f32>,
    zeros: Vec<f32>,
    owner: Vec<u32>,
    /// The frame count of each token.
    duration_out: Vec<u32, Arena>,
}

/// The work space of the transforms of one frame.
#[derive(Default)]
struct FrameWork {
    fft_work: Vec<f32>,
    segment: Vec<f32>,
    spectrum: Vec<f32>,
    /// The STFT of the noise in time: its re parts, then its im parts.
    noise: Vec<f32>,
}

/// The multiply-adds of the transforms of a frame, about: some frames are a part of the work for a thread.
const FRAME_COST: usize = 20_000;

impl Scratch {
    /// Whether each of the `frames` frames of the last audio is voiced.
    pub fn voiced(&self, frames: usize) -> Vec<bool> {
        self.condition.as_chunks::<3>().0[..frames].iter().map(|row| row[1] > 0.5).collect()
    }
}

impl Default for Scratch {
    fn default() -> Self {
        let arena = Arena::default();
        Self {
            arena: arena.clone(),
            rows: 0,
            stack: StackWork::default(),
            embed: Vec::new_in(arena.clone()),
            hidden: Vec::new_in(arena.clone()),
            reading: Vec::new_in(arena.clone()),
            meaning: MeaningWork::default(),
            logits: Vec::new_in(arena.clone()),
            features: Vec::new(),
            frames: Vec::new(),
            prosody_hidden: Vec::new(),
            pitch_states: Vec::new(),
            prosody: Vec::new(),
            flow: FlowWork::default(),
            condition: Vec::new(),
            levels: Vec::new(),
            level_out: Vec::new(),
            acoustic: Vec::new(),
            frame: FrameWork::default(),
            wave_frames: Vec::new(),
            wave: Vec::new(),
            envelope: Vec::new(),
            head_input: Vec::new(),
            head_x: Vec::new(),
            head_y: Vec::new(),
            head_inner: Vec::new(),
            head_update: Vec::new(),
            head_out: Vec::new(),
            pitches: Vec::new(),
            source_wave: Vec::new(),
            pulse_wave: Vec::new(),
            pulses: Vec::new(),
            source_features: Vec::new(),
            complex: Vec::new(),
            columns: Vec::new(),
            zeros: Vec::new(),
            owner: Vec::new(),
            duration_out: Vec::new_in(arena),
        }
    }
}

impl Scratch {
    /// Sizes the buffers of a call of `tokens` tokens, with outputs of at most `widest` columns. A call that is not longer than the ones before allocates nothing.
    pub fn grow_tokens(&mut self, tokens: usize, widest: usize) {
        if tokens > self.duration_out.len() {
            let tokens = tokens.next_multiple_of(GROW);
            let floats = tokens * CHANNELS * 3 + tokens;
            self.arena = Arena::with_bytes((floats + tokens) * 4);
            self.embed = fill(&self.arena, tokens * CHANNELS);
            self.hidden = fill(&self.arena, tokens * CHANNELS);
            self.reading = fill(&self.arena, tokens * CHANNELS);
            self.logits = fill(&self.arena, tokens);
            let mut durations = Vec::with_capacity_in(tokens, self.arena.clone());
            durations.resize(tokens, 0);
            self.duration_out = durations;
        }
        self.grow_rows(tokens, widest);
    }

    /// Sizes the buffers of the transformers and of the matrix product for `rows` time steps, tokens or frames, and
    /// outputs of at most `widest` columns. The
    /// buffers of the tokens keep their values.
    pub fn grow_rows(&mut self, rows: usize, widest: usize) {
        if rows > self.rows {
            self.rows = rows.next_multiple_of(GROW);
            // The scores of a call have a column for each row.
            let columns = self.rows.max(widest);
            let bytes = StackWork::bytes_for::<CHANNELS, WIDTH>(self.rows, columns, FEEDFORWARD);
            // The old buffers go before the new ones come.
            self.stack = StackWork::default();
            let arena = Arena::with_bytes(bytes);
            self.stack.reserve::<CHANNELS, WIDTH>(self.rows, columns, FEEDFORWARD, &arena);
        }
    }
}

/// The step of the sizes of the buffers, in tokens and in frames.
pub(crate) const GROW: usize = 256;

/// A model and its tensors.
pub struct Model {
    pub vocab: usize,
    head_blocks: usize,
    parts: Parts,
    rate: SampleRate,
    /// That of the language model, for a voice that has one.
    vocabulary: Option<Vocabulary>,
    t: Vec<Vec<f32>>,
    l: Layout,
    /// The network that samples the lengths of the tokens.
    lengths: Flow,
    /// The network that samples the pitch, the voicing and the energy of the frames, and the levels of the highs.
    pitch: Flow,
    embed: Vec<f32>,
    plan: Plan,
    /// The window of the head, for its two transforms.
    window: Vec<f32>,
    /// The inverse DFT as a matrix [2 × bins, FFT] (only in a test: `Model::set_parity`).
    basis: Option<Vec<f32>>,
    /// The forward DFT of the source's bins below INPUT_BAND_FROM, as the graph builds it: for each
    /// such bin, its cos row, then its -sin row, in groups of ROWS rows: [group, FFT, ROWS].
    forward: Vec<f32>,
    /// Start phase of harmonic k (index 0 unused), from hash32(SEED + k).
    seeded_phases: Vec<f32>,
}

/// A 32-bit integer hash (lowbias32, by Chris Wellons): the same as aula_voice.model.hash32.
pub(crate) fn hash32(mut value: u32) -> u32 {
    value ^= value >> 16;
    value = value.wrapping_mul(0x7FEB_352D);
    value ^= value >> 15;
    value = value.wrapping_mul(0x846C_A68B);
    value ^ (value >> 16)
}

/// The angle of a sample at bin 1, as the graph has it.
fn angle_step(rate: SampleRate) -> f32 {
    (2.0 * core::f64::consts::PI / rate.fft() as f64) as f32
}

/// The inverse DFT as the graph builds it: rows k < bins are W[k] cos(angle), rows bins + k
/// are -W[k] sin(angle), angle = ((k n) mod FFT) * float32(2 pi / FFT); W = 1 / FFT for the first and
/// the last bin, 2 / FFT for the others.
#[cfg(test)]
fn student_basis(rate: SampleRate) -> Vec<f32> {
    let (fft, bins, step) = (rate.fft(), rate.bins(), angle_step(rate));
    let mut basis = vec![0.0f32; 2 * bins * fft];
    for k in 0..bins {
        let part = if k == 0 || k == bins - 1 { 1.0 } else { 2.0 };
        let w = (part / fft as f64) as f32;
        for n in 0..fft {
            let angle = ((k * n) % fft) as f32 * step;
            basis[k * fft + n] = w * libm::cosf(angle);
            basis[(bins + k) * fft + n] = -w * libm::sinf(angle);
        }
    }
    pack(&basis, 2 * bins, fft)
}

/// The forward DFT as the graph builds it, for the bins k < INPUT_BAND_FROM: angle = ((k n) mod FFT)
/// × float32(2 pi / FFT); row 2k is cos(angle), row 2k + 1 is -sin(angle), each over n. The bins
/// from INPUT_BAND_FROM are not used: the head gets no source there.
fn forward_basis(rate: SampleRate) -> Vec<f32> {
    let (fft, step) = (rate.fft(), angle_step(rate));
    let mut basis = vec![0.0f32; INPUT_BAND_FROM * 2 * fft];
    for k in 0..INPUT_BAND_FROM {
        let (group, row) = (2 * k / ROWS, 2 * k % ROWS);
        for n in 0..fft {
            let angle = ((k * n) % fft) as f32 * step;
            let at = (group * fft + n) * ROWS + row;
            basis[at] = libm::cosf(angle);
            basis[at + 1] = -libm::sinf(angle);
        }
    }
    basis
}

/// The rows of the forward DFT that are computed at once.
const ROWS: usize = 8;
const _: () = assert!((2 * INPUT_BAND_FROM).is_multiple_of(ROWS));

/// The product of a windowed frame with the forward DFT `basis` ([`forward_basis`]), in float64 as the graph: the re
/// parts of the bins, then their im parts, to `spectrum`. The sum of each row is in the order of n.
fn forward(basis: &[f32], frame: &[f32], spectrum: &mut [f32]) {
    wide!(forward_rows(basis: &[f32], frame: &[f32], spectrum: &mut [f32]));
    forward_rows(basis, frame, spectrum);
}

#[inline(always)]
fn forward_rows(basis: &[f32], frame: &[f32], spectrum: &mut [f32]) {
    let bins = spectrum.len() / 2;
    for (group, rows) in basis.chunks_exact(ROWS * frame.len()).enumerate() {
        let mut sums = [0.0f64; ROWS];
        for (rows, &x) in rows.as_chunks::<ROWS>().0.iter().zip(frame) {
            for j in 0..ROWS {
                sums[j] += x as f64 * rows[j] as f64;
            }
        }
        for (j, sum) in sums.into_iter().enumerate() {
            // Row 2k is the real part of bin k, row 2k + 1 its imaginary part.
            let (k, part) = ((group * ROWS + j) / 2, j % 2);
            spectrum[part * bins + k] = sum as f32;
        }
    }
}

/// The band limit of the train of pulses, as a part of the sample rate: nearly all the harmonics.
const PULSE_LIMIT: f64 = 0.47;
/// The phase of the fundamental at a pulse (aula-voice `model.POP_PLACE`).
const PULSE_PLACE: f64 = -1.5;

/// One sample of the train of pulses at the angle `theta` of the fundamental: the sum of cos(k x) at x = theta -
/// [`PULSE_PLACE`] for each k up to `harmonics`, times sqrt(2 / harmonics). The harmonic above the last whole one has the rest
/// of `harmonics` as its level, so it fades in and out as the pitch moves. At a low pitch there are 452 harmonics, so this
/// is the closed form of the sum: sin((n + 1/2) x) / (2 sin(x / 2)) - 1/2.
fn pulse(theta: f64, harmonics: f64) -> f64 {
    let turn = core::f64::consts::TAU;
    let x = theta - PULSE_PLACE;
    // From -π to π: the angle is exact near the pulse.
    let x = x - turn * libm::rint(x / turn);
    let whole = libm::floor(harmonics);
    let (sin, cos) = libm::sincos((whole + 0.5) * x);
    let (half_sin, half_cos) = libm::sincos(x / 2.0);
    let sum = if half_sin == 0.0 { whole } else { sin / (2.0 * half_sin) - 0.5 };
    let next = cos * half_cos - sin * half_sin;
    (sum + (harmonics - whole) * next) * libm::sqrt(2.0 / harmonics)
}

/// The harmonics that the source makes at once.
const LANES: usize = 8;
const _: () = {
    assert!(TOP_HARMONICS.next_multiple_of(LANES) <= MAX_HARMONICS);
    // The largest angle: the last harmonic at a full turn, and its start phase.
    let turns = TOP_HARMONICS.next_multiple_of(LANES) + 1;
    assert!(turns as f32 * core::f32::consts::TAU < musl::COSF8_TOP);
};

/// The levels of the harmonics `k` in the soft edge (model.fade_level): 1 up to the band limit
/// (k <= harmonics, the number of harmonics below the limit), then a raised cosine on a log scale that
/// falls to 0 at SOURCE_FADE octaves above the limit. In float32, as the graph.
#[inline(always)]
fn fade_levels(k: [f32; LANES], harmonics: f32) -> [f32; LANES] {
    if k[LANES - 1] <= harmonics {
        return [1.0; LANES];
    }
    let log = musl::logf8(eight(k, |k| k / harmonics));
    let cos =
        musl::cosf8(eight(log, |log| core::f32::consts::PI * (log / FADE_OCTAVES).clamp(0.0, 1.0)));
    // Up to the limit the log is not above 0: x is 0, and 0.5 + 0.5 cos(0) is exactly 1.
    eight(cos, |cos| 0.5 + 0.5 * cos)
}

/// One sample of the source: the sum of its harmonics at the angle `theta`, in the order of k.
/// `phases` has the start phase of each harmonic, from k = 1.
#[inline(always)]
fn harmonic_sum(phases: &[f32], theta: f32, harmonics: f32, present: f32) -> f32 {
    let mut sample = 0.0f32;
    let mut before: [f32; LANES] = core::array::from_fn(|i| i as f32);
    for phases in phases[..TOP_HARMONICS.next_multiple_of(LANES)].as_chunks::<LANES>().0 {
        if before[0] >= present {
            break;
        }
        let k = eight(before, |before| before + 1.0);
        let fade = fade_levels(k, harmonics);
        let cos = musl::cosf8(core::array::from_fn(|i| k[i] * theta + phases[i]));
        // The top harmonic faded in and out as the pitch moves, times the soft edge. Above it the
        // level is 0.
        let terms: [f32; LANES] =
            core::array::from_fn(|i| (present - before[i]).clamp(0.0, 1.0) * fade[i] * cos[i]);
        for term in terms {
            sample += term;
        }
        before = eight(before, |before| before + LANES as f32);
    }
    sample
}

/// The harmonic source at the pitch `knots` (the log Hz of each frame, and one more), to `wave` [frames × hop].
/// `pulses` gets the train of pulses at the same pitch, or it is empty. `pitches` is work space.
fn harmonics(
    rate: SampleRate,
    phases: &[f32],
    knots: &[f64],
    pitches: &mut Vec<Pitch>,
    wave: &mut [f32],
    pulses: &mut [f32],
) {
    let (hop, hertz) = (rate.hop(), f64::from(rate.hertz()));
    let two_pi = 2.0 * core::f64::consts::PI;
    let mut theta = 0.0f64;
    // The angle goes on from each sample to the next one, so it comes first. The samples are then on their own.
    pitches.clear();
    pitches.extend((0..wave.len()).map(|at| {
        let (t, weight) = (at / hop, (at % hop) as f64 / hop as f64);
        let frequency = libm::exp(knots[t] * (1.0 - weight) + knots[t + 1] * weight);
        theta = (theta + two_pi * frequency / hertz).rem_euclid(two_pi);
        Pitch { theta, frequency }
    }));
    let pitches = &pitches[..];
    each_rows(
        wave,
        hop,
        1,
        hop * HARMONIC_COST,
        &mut (),
        || (),
        |(), first, wave| {
            harmonic_samples(phases, &pitches[first * hop..], wave);
        },
    );
    each_rows(
        pulses,
        hop,
        1,
        hop * HARMONIC_COST,
        &mut (),
        || (),
        |(), first, pulses| {
            for (out, &Pitch { theta, frequency }) in pulses.iter_mut().zip(&pitches[first * hop..])
            {
                *out = pulse(theta, (PULSE_LIMIT * hertz / frequency).max(1.0)) as f32;
            }
        },
    );
}

/// The fundamental at one sample of the source: its angle, and its frequency in Hz.
struct Pitch {
    theta: f64,
    frequency: f64,
}

/// The multiply-adds of one sample of the source, about.
const HARMONIC_COST: usize = 200;

/// The samples of the source at `pitches`, to `wave`.
fn harmonic_samples(phases: &[f32], pitches: &[Pitch], wave: &mut [f32]) {
    wide!(harmonic_sums(phases: &[f32], pitches: &[Pitch], wave: &mut [f32]));
    harmonic_sums(phases, pitches, wave);
}

#[inline(always)]
fn harmonic_sums(phases: &[f32], pitches: &[Pitch], wave: &mut [f32]) {
    for (out, &Pitch { theta, frequency }) in wave.iter_mut().zip(pitches) {
        let harmonics = (HARMONIC_LIMIT / frequency).max(1.0) as f32;
        // The harmonics in the source: up to the end of the soft edge.
        let present = (SOURCE_TOP / frequency).max(1.0) as f32;
        let sample = harmonic_sum(phases, theta as f32, harmonics, present);
        *out = sample * libm::sqrtf(2.0 / harmonics);
    }
}

fn seeded_phases() -> Vec<f32> {
    (0..=MAX_HARMONICS)
        .map(|k| {
            if k == 0 {
                0.0
            } else {
                (2.0 * core::f64::consts::PI * hash32(SEED.wrapping_add(k as u32)) as f64
                    / 4_294_967_296.0) as f32
            }
        })
        .collect()
}

/// Sample n of the aperiodic noise in time (model.time_noise): hash32(NOISE_SEED + n)
/// (n modulo 2^32), scaled to zero mean and unit variance. It depends on n only, and it does not
/// repeat for 2^32 samples.
fn time_noise(n: i64) -> f32 {
    // `as u32` keeps the low 32 bits: NOISE_SEED + n modulo 2^32, also for n < 0.
    let value = hash32((NOISE_SEED as i64 + n) as u32);
    (((value as f64 + 0.5) / 4_294_967_296.0 - 0.5) * libm::sqrt(12.0)) as f32
}

impl Model {
    /// A model from checked weights, with the FFT.
    pub fn new(w: Weights) -> Model {
        let mut t = w.tensors;
        // The weights of the linear layers, packed for `gemm`.
        let linear = [
            "qkv.weight",
            "attention.out.weight",
            "expand.weight",
            "project.weight",
            "frame_position.weight",
            "prosody_projection.weight",
            "_flow.states.weight",
            "_flow.curves.weight",
            "_flow.time1.weight",
            "_flow.time2.weight",
            "_flow.out.weight",
            "head.out.weight",
            "source_in.weight",
            "level_in.weight",
            "level_out.weight",
            "pop_out.weight",
            "text_states.weight",
            "text_model.up.weight",
        ];
        let Settings { parts, rate, .. } = w.settings;
        let l = layout(&w.list);
        for (tensor, (name, shape)) in t.iter_mut().zip(w.list) {
            if linear.iter().any(|suffix| name.ends_with(suffix)) {
                *tensor = pack(tensor, shape[0], shape[1]);
            }
        }
        let lengths = Flow::new(&t[l.duration..l.duration + flow::TENSORS], flow::DURATION_SEED);
        let pitch = Flow::new(&t[l.curves..l.curves + flow::TENSORS], flow::FLOW_SEED);
        let embed = im2col_weight(&t[l.after], HEAD_KERNEL, CHANNELS + 3, HEAD);
        Model {
            vocab: w.vocab,
            head_blocks: w.head_blocks,
            parts,
            rate,
            vocabulary: w.vocabulary,
            t,
            l,
            lengths,
            pitch,
            embed,
            plan: Plan::new(rate.fft()),
            window: rate.window(),
            basis: None,
            forward: forward_basis(rate),
            seeded_phases: seeded_phases(),
        }
    }

    /// Chooses the DFT: a matrix product (parity) or the FFT.
    #[cfg(test)]
    pub(crate) fn set_parity(&mut self, parity: bool) {
        self.basis = parity.then(|| student_basis(self.rate));
    }

    /// Whether the voice has a language model.
    pub fn knows_words(&self) -> bool {
        self.vocabulary.is_some()
    }

    /// What the networks of the lengths and of the pitch read of a call: the states of its tokens. The ids are checked.
    /// `text` and `words` are those of [`crate::SpeechOptions`].
    pub fn read(
        &self,
        ids: &[u32],
        text: &str,
        words: &[u32],
        s: &mut Scratch,
    ) -> Result<(), EngineError> {
        s.grow_tokens(ids.len(), 3 * self.rate.bins());
        if !self.parts.reading {
            self.text_part(ids, self.l.reading, self.l.reading_encoder, false, s);
            return Ok(());
        }
        if let (Some(vocabulary), Some(first)) = (&self.vocabulary, self.l.text_states) {
            meaning::states(&self.t[first + 1..], vocabulary, text, words, &mut s.meaning)?;
        }
        self.text_part(ids, self.l.reading, self.l.reading_encoder, true, s);
        Ok(())
    }

    /// What the sound part reads of a call, after `read`: a voice with one text part has it already.
    pub fn encode(&self, ids: &[u32], s: &mut Scratch) {
        if self.parts.reading {
            self.text_part(ids, 0, self.l.encoder, false, s);
        }
    }

    /// The output of the encoder at the tensor `encoder` for the token table `table` [count, CHANNELS]: to `s.reading`, with what
    /// the language model knows, or to `s.hidden`. The voice is the first one of the file.
    fn text_part(&self, ids: &[u32], table: usize, encoder: usize, reading: bool, s: &mut Scratch) {
        let l = &self.l;
        let t = &self.t;
        let count = ids.len();
        let x = take(&mut s.embed, count * CHANNELS);
        let voices = &t[l.voices][..CHANNELS];
        for (i, row) in x.as_chunks_mut::<CHANNELS>().0.iter_mut().enumerate() {
            let e = &t[table][ids[i] as usize * CHANNELS..(ids[i] as usize + 1) * CHANNELS];
            for c in 0..CHANNELS {
                row[c] = e[c] + voices[c];
            }
        }
        if let Some(layer) = l.text_states.filter(|_| reading) {
            meaning::add(&t[layer], &s.meaning, count, x, &mut s.stack);
        }
        let hidden = take(if reading { &mut s.reading } else { &mut s.hidden }, count * CHANNELS);
        stack(
            STACK,
            &t[encoder..encoder + stack_tensors(ENCODER_LAYERS)],
            ENCODER_LAYERS,
            x,
            count,
            hidden,
            &mut s.stack,
        );
    }

    /// The duration logit of each token, after `read`.
    pub fn logits<'s>(&self, ids: &[u32], s: &'s mut Scratch) -> &'s [f32] {
        let logits = take(&mut s.logits, ids.len());
        let states = if self.parts.reading { &s.reading } else { &s.hidden };
        self.lengths.noise_of_tokens(ids, logits);
        self.lengths.sample(
            &self.t[self.l.duration..self.l.duration + flow::TENSORS],
            &states[..ids.len() * CHANNELS],
            ids.len(),
            logits,
            &mut s.flow,
            &mut s.stack,
        );
        logits
    }

    /// The predicted frames of each token, after `read`:
    /// round((exp(clip(logit, 0, log 401)) - 1) / [`SPEED`]), ties to even, at least 1.
    pub fn durations<'s>(&self, ids: &[u32], s: &'s mut Scratch) -> &'s [u32] {
        self.logits(ids, s);
        let out = &mut s.duration_out[..ids.len()];
        for (slot, &x) in out.iter_mut().zip(&s.logits) {
            let value = ((exp(x.clamp(0.0, TOP_LOGIT)) - 1.0) / SPEED).round_ties_even();
            *slot = if value >= 1.0 { value as u32 } else { 1 };
        }
        out
    }

    /// The audio of a call after `encode`, for the given durations (their sum is `total`, at least 1).
    pub fn audio(&self, ids: &[u32], durations: &[u32], s: &mut Scratch) -> Vec<f32> {
        let l = &self.l;
        let t = &self.t;
        let total: usize = durations.iter().map(|&d| d as usize).sum();
        s.grow_rows(total, 3 * self.rate.bins());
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
            features[3 * i + 2] = libm::logf(1.0 + owned as f32) / 4.0;
        }
        // Frame transformer A, and that of the text part of the network of the pitch.
        if self.parts.reading {
            self.frames(
                l.reading_stack,
                &s.reading,
                owner,
                features,
                &mut s.frames,
                &mut s.pitch_states,
                &mut s.stack,
            );
        }
        self.frames(
            l.prosody,
            &s.hidden,
            owner,
            features,
            &mut s.frames,
            &mut s.prosody_hidden,
            &mut s.stack,
        );
        let states = if self.parts.reading { &s.pitch_states } else { &s.prosody_hidden };
        // The pitch, the voicing and the energy.
        let curves = self.pitch.curves;
        let prosody = take(&mut s.prosody, total * curves);
        self.pitch.noise_of_frames(ids, durations, prosody);
        self.pitch.sample(
            &t[l.curves..l.curves + flow::TENSORS],
            &states[..total * CHANNELS],
            total,
            prosody,
            &mut s.flow,
            &mut s.stack,
        );
        let prosody_hidden = &mut s.prosody_hidden[..total * CHANNELS];
        let vowels = &t[l.vowels];
        let condition = take(&mut s.condition, total * 3);
        let levels = take(&mut s.levels, total * (curves - CURVES));
        for (i, row) in prosody.chunks_exact(curves).enumerate() {
            // The network has 0 for unvoiced and 1 for voiced.
            let vowel = vowels[ids[owner[i] as usize] as usize] > 0.5;
            let voiced = if vowel || row[1] > 0.5 { 1.0 } else { 0.0 };
            condition[3 * i] = row[0].clamp(-2.0, 1.5);
            condition[3 * i + 1] = voiced;
            condition[3 * i + 2] = row[2].clamp(-4.5, 3.0);
            let bands = curves - CURVES;
            for (level, &sampled) in levels[i * bands..].iter_mut().zip(&row[CURVES..]) {
                *level = sampled * voiced;
            }
        }
        // Frame transformer B.
        linear(
            condition,
            total,
            3,
            &t[l.projection],
            Some(&t[l.projection + 1]),
            CHANNELS,
            prosody_hidden,
            true,
            &mut s.stack.gemm,
        );
        let acoustic = take(&mut s.acoustic, total * CHANNELS);
        stack(
            STACK,
            &t[l.acoustic..l.acoustic + stack_tensors(ACOUSTIC_LAYERS)],
            ACOUSTIC_LAYERS,
            prosody_hidden,
            total,
            acoustic,
            &mut s.stack,
        );
        self.head(total, s)
    }

    /// The output `y` of the frame transformer at the tensor `first`, for the token states `states`: each frame has the state of its
    /// token (`owner`) and its place in it (`features`).
    fn frames(
        &self,
        first: usize,
        states: &[f32],
        owner: &[u32],
        features: &[f32],
        x: &mut Vec<f32>,
        y: &mut Vec<f32>,
        work: &mut StackWork,
    ) {
        let (l, t, total) = (&self.l, &self.t, owner.len());
        let x = take(x, total * CHANNELS);
        let (weight, bias) = (&t[l.frame_voices + 1], &t[l.frame_voices + 2]);
        linear(features, total, 3, weight, Some(bias), CHANNELS, x, false, &mut work.gemm);
        let voices = &t[l.frame_voices][..CHANNELS];
        for (row, &token) in x.as_chunks_mut::<CHANNELS>().0.iter_mut().zip(owner) {
            let h = &states[token as usize * CHANNELS..][..CHANNELS];
            for c in 0..CHANNELS {
                row[c] = (h[c] + row[c]) + voices[c];
            }
        }
        let y = take(y, total * CHANNELS);
        let blocks = &t[first..first + stack_tensors(PROSODY_LAYERS)];
        stack(STACK, blocks, PROSODY_LAYERS, x, total, y, work);
    }

    fn head(&self, frames: usize, s: &mut Scratch) -> Vec<f32> {
        let first = self.l.after;
        let t = &self.t;
        const IN: usize = CHANNELS + 3;
        let bins = self.rate.bins();
        self.source(frames, s);
        let input = take(&mut s.head_input, frames * IN);
        for i in 0..frames {
            input[i * IN..i * IN + CHANNELS]
                .copy_from_slice(&s.acoustic[i * CHANNELS..(i + 1) * CHANNELS]);
            input[i * IN + CHANNELS..(i + 1) * IN].copy_from_slice(&s.condition[i * 3..i * 3 + 3]);
        }
        let x = take(&mut s.head_x, frames * HEAD);
        conv(
            input,
            frames,
            IN,
            &self.embed,
            &t[first + 1],
            HEAD,
            HEAD_KERNEL,
            x,
            &mut s.columns,
            &mut s.stack.gemm,
        );
        // The source features through source_in, added before norm_in (as ConvNeXtSourceHead.trunk).
        let last = first + 4 + self.head_blocks * HEAD_BLOCK;
        linear(
            &s.source_features[..frames * 3 * bins],
            frames,
            3 * bins,
            &t[last + 4],
            Some(&t[last + 5]),
            HEAD,
            x,
            true,
            &mut s.stack.gemm,
        );
        // The levels of the highs, through level_in: also before norm_in. It has no bias.
        let (levels, bands) = (&s.levels[..], self.parts.high_levels);
        if bands > 0 {
            let w = &t[last + 6];
            linear(levels, frames, bands, w, None, HEAD, x, true, &mut s.stack.gemm);
        }
        layer_norm(x, frames, HEAD, &t[first + 2], &t[first + 3]);
        let y = take(&mut s.head_y, frames * HEAD);
        let inner = take(&mut s.head_inner, frames * INNER);
        let update = take(&mut s.head_update, frames * HEAD);
        for b in 0..self.head_blocks {
            let w = &t[first + 4 + b * HEAD_BLOCK..first + 4 + (b + 1) * HEAD_BLOCK];
            depthwise::<HEAD_KERNEL, _>(x, frames, HEAD, &w[0], &w[1], y, &mut s.zeros);
            layer_norm(y, frames, HEAD, &w[2], &w[3]);
            linear(y, frames, HEAD, &w[4], Some(&w[5]), INNER, inner, false, &mut s.stack.gemm);
            gelu(inner);
            linear(
                inner,
                frames,
                INNER,
                &w[6],
                Some(&w[7]),
                HEAD,
                update,
                false,
                &mut s.stack.gemm,
            );
            for (xr, ur) in x.as_chunks_mut::<HEAD>().0.iter_mut().zip(update.as_chunks::<HEAD>().0)
            {
                for c in 0..HEAD {
                    xr[c] += w[8][c] * ur[c];
                }
            }
        }
        layer_norm(x, frames, HEAD, &t[last], &t[last + 1]);
        let out = take(&mut s.head_out, frames * 3 * bins);
        linear(
            x,
            frames,
            HEAD,
            &t[last + 2],
            Some(&t[last + 3]),
            3 * bins,
            out,
            false,
            &mut s.stack.gemm,
        );
        if self.parts.pops {
            // After the tensors of the source, and those of the levels.
            let (first, columns) = (last + if bands > 0 { 8 } else { 6 }, 2 * bins);
            let out = take(&mut s.pulses, frames * columns);
            let (weight, bias) = (&t[first], &t[first + 1]);
            linear(x, frames, HEAD, weight, Some(bias), columns, out, false, &mut s.stack.gemm);
        }
        // The straight way of the levels to the log magnitudes: level_out, with no bias.
        if bands > 0 {
            let add = take(&mut s.level_out, frames * bins);
            let w = &t[last + 7];
            linear(levels, frames, bands, w, None, bins, add, false, &mut s.stack.gemm);
            let rows = out.chunks_exact_mut(3 * bins);
            for (row, add) in rows.zip(add.chunks_exact(bins)) {
                for (magnitude, add) in row.iter_mut().zip(add) {
                    *magnitude += add;
                }
            }
        }
        self.combine(frames, s);
        self.istft(frames, s)
    }

    /// What the head says for each bin in a call of `audio` with this many frames: for each frame, the
    /// log magnitude, the phase and the log magnitude of the aperiodic part of each bin.
    #[cfg(any(test, feature = "test-support"))]
    pub(crate) fn trunk<'a>(&self, frames: usize, s: &'a Scratch) -> &'a [f32] {
        &s.head_out[..frames * 3 * self.rate.bins()]
    }

    /// The seeded harmonic source at F0, and its STFT features: the magnitude and the unit phasor of each bin (export.SourceGraph).
    fn source(&self, frames: usize, s: &mut Scratch) {
        let (fft, hop, bins) = (self.rate.fft(), self.rate.hop(), self.rate.bins());
        let samples = frames * hop;
        take(&mut s.source_wave, samples);
        // Pitch knots: log Hz of each frame, then the last held for the final hop.
        let mut knots = vec![0.0f64; frames + 1];
        for (t, knot) in knots.iter_mut().enumerate().take(frames) {
            let log_f0 = s.condition[3 * t];
            let hz = (PITCH_REF * exp(log_f0)).clamp(F0_MIN, F0_MAX);
            *knot = libm::log(hz.max(1.0) as f64);
        }
        knots[frames] = knots[frames - 1];
        let pulses = take(&mut s.pulse_wave, if self.parts.pops { samples } else { 0 });
        let wave = &mut s.source_wave[..samples];
        harmonics(self.rate, &self.seeded_phases[1..], &knots, &mut s.pitches, wave, pulses);
        // Forward STFT of the source, frame for frame with the inverse STFT.
        let pad = self.pad();
        let wave = &s.source_wave[..samples];
        let features = take(&mut s.source_features, frames * 3 * bins);
        let cost = self.forward.len();
        each_rows(
            features,
            3 * bins,
            1,
            cost,
            &mut s.frame,
            FrameWork::default,
            |work, first, rows| {
                let segment = take(&mut work.segment, fft);
                let spectrum = take(&mut work.spectrum, 2 * bins);
                for (t, features) in (first..).zip(rows.chunks_exact_mut(3 * bins)) {
                    for (n, &w) in self.window.iter().enumerate() {
                        let at = t * hop + n;
                        let sample =
                            if at < pad || at >= pad + samples { 0.0 } else { wave[at - pad] };
                        segment[n] = sample * w;
                    }
                    // Float64 matmul as the graph (export.SourceGraph): with the soft edge,
                    // the weak bins near its end have a phase that an FFT in float32 moves too far.
                    forward(&self.forward, segment, spectrum);
                    for k in 0..bins {
                        // From INPUT_BAND_FROM: no source (magnitude 0, phasor 1).
                        let (re, im) = if k < INPUT_BAND_FROM {
                            (spectrum[k], spectrum[bins + k])
                        } else {
                            (0.0, 0.0)
                        };
                        let magnitude = libm::sqrtf(re * re + im * im);
                        let (pr, pi) = if magnitude > 1e-7 {
                            (re / magnitude, im / magnitude)
                        } else {
                            (1.0, 0.0)
                        };
                        features[k] = (libm::logf(magnitude + 1e-4) + 4.0) / 5.0;
                        features[bins + k] = pr;
                        features[2 * bins + k] = pi;
                    }
                }
            },
        );
    }

    /// The samples before sample 0 in the first window: frame t covers the samples from t × hop - pad
    /// (model.time_noise_spectrum).
    fn pad(&self) -> usize {
        (self.rate.fft() - self.rate.hop()) / 2
    }

    /// The STFT of the noise in time over frame t of a call (model.time_noise_spectrum), into
    /// `work.noise` (its re parts, then its im parts): the samples from t × hop - pad times the
    /// window, through the fft, over [`SampleRate::noise_norm`]. Before sample 0 and after the end of the call the
    /// noise goes on, so frame t is the same for every length of call.
    fn time_noise_frame(&self, t: usize, work: &mut FrameWork) {
        let (fft, bins, norm) = (self.rate.fft(), self.rate.bins(), self.rate.noise_norm());
        let segment = take(&mut work.segment, fft);
        let first = (t * self.rate.hop()) as i64 - self.pad() as i64;
        for (n, (value, w)) in segment.iter_mut().zip(&self.window).enumerate() {
            *value = time_noise(first + n as i64) * w;
        }
        let spectrum = take(&mut work.spectrum, 2 * bins);
        self.plan.rfft(segment, spectrum, take(&mut work.fft_work, self.plan.work_size()));
        let noise = take(&mut work.noise, 2 * bins);
        for k in 0..bins {
            noise[k] = spectrum[2 * k] / norm;
            noise[bins + k] = spectrum[2 * k + 1] / norm;
        }
    }

    /// The STFT of the train of pulses over frame t `pulses` of a call, into `work.spectrum`: for each bin its re part,
    /// then its im part, over [`SampleRate::noise_norm`]. So the mean power of a bin is 1.
    fn pulse_frame(&self, t: usize, pulses: &[f32], work: &mut FrameWork) {
        let segment = take(&mut work.segment, self.rate.fft());
        let first = t * self.rate.hop();
        for (n, (value, w)) in segment.iter_mut().zip(&self.window).enumerate() {
            let at = (first + n).checked_sub(self.pad()).filter(|&at| at < pulses.len());
            *value = at.map_or(0.0, |at| pulses[at]) * w;
        }
        let spectrum = take(&mut work.spectrum, 2 * self.rate.bins());
        self.plan.rfft(segment, spectrum, take(&mut work.fft_work, self.plan.work_size()));
        let norm = self.rate.noise_norm();
        spectrum.iter_mut().for_each(|value| *value /= norm);
    }

    /// The trunk's mag/phase/aperiodic into a complex spectrum [frames, re|im].
    fn combine(&self, frames: usize, s: &mut Scratch) {
        let bins = self.rate.bins();
        let complex = take(&mut s.complex, frames * 2 * bins);
        let samples = if self.parts.pops { frames * self.rate.hop() } else { 0 };
        let pulse_wave = &s.pulse_wave[..samples];
        let (condition, head_out, features, shares) =
            (&s.condition, &s.head_out, &s.source_features, &s.pulses);
        let energies = condition[..3 * frames].iter().skip(2).step_by(3);
        let quiet = energies.copied().fold(f32::NEG_INFINITY, f32::max) - BREATH_BELOW;
        each_rows(
            complex,
            2 * bins,
            1,
            FRAME_COST,
            &mut s.frame,
            FrameWork::default,
            |work, first, rows| {
                for (t, complex) in (first..).zip(rows.chunks_exact_mut(2 * bins)) {
                    // The noise of frame t: its re parts, then its im parts.
                    self.time_noise_frame(t, work);
                    // The highs of a voiced frame are in part the train of pulses.
                    let pulses_from = if self.parts.pops && condition[3 * t + 1] >= 0.5 {
                        BAND_FROM
                    } else {
                        bins
                    };
                    if pulses_from < bins {
                        self.pulse_frame(t, pulse_wave, work);
                    }
                    let noise = &work.noise[..2 * bins];
                    let unvoiced = condition[3 * t + 1] < 0.5;
                    let noise_from = if !unvoiced {
                        bins
                    } else if condition[3 * t + 2] < quiet {
                        0
                    } else {
                        NOISE_FROM
                    };
                    for k in 0..bins {
                        let magnitude = exp(head_out[t * 3 * bins + k].min(6.0));
                        let aperiodic = exp(head_out[t * 3 * bins + 2 * bins + k].min(6.0));
                        if k >= noise_from {
                            let level = libm::sqrtf(magnitude * magnitude + aperiodic * aperiodic);
                            complex[k] = level * noise[k];
                            complex[bins + k] = level * noise[bins + k];
                            continue;
                        }
                        let phase = head_out[t * 3 * bins + bins + k];
                        let corr_re = magnitude * libm::cosf(phase);
                        let corr_im = magnitude * libm::sinf(phase);
                        // The unit phasor of the source. Above the output band, the head makes the phase itself.
                        let (pr, pi) = if k >= BAND_FROM {
                            (1.0, 0.0)
                        } else {
                            (
                                features[t * 3 * bins + bins + k],
                                features[t * 3 * bins + 2 * bins + k],
                            )
                        };
                        let (mut re, mut im) =
                            (corr_re * pr - corr_im * pi, corr_re * pi + corr_im * pr);
                        if k >= pulses_from {
                            let share = 1.0 / (1.0 + exp(-shares[t * 2 * bins + k]));
                            let turn = shares[t * 2 * bins + bins + k];
                            let (old, level) =
                                (libm::sqrtf(1.0 - share), magnitude * libm::sqrtf(share));
                            let (cos, sin) = (level * libm::cosf(turn), level * libm::sinf(turn));
                            let (pulse_re, pulse_im) =
                                (work.spectrum[2 * k], work.spectrum[2 * k + 1]);
                            re = re * old + (cos * pulse_re - sin * pulse_im);
                            im = im * old + (cos * pulse_im + sin * pulse_re);
                        }
                        complex[k] = re + aperiodic * noise[k];
                        complex[bins + k] = im + aperiodic * noise[bins + k];
                    }
                }
            },
        );
    }

    /// The inverse STFT of a complex spectrum [frames, re | im].
    fn istft(&self, frames: usize, s: &mut Scratch) -> Vec<f32> {
        let (fft, hop, bins) = (self.rate.fft(), self.rate.hop(), self.rate.bins());
        let (out, window) = (&s.complex[..frames * 2 * bins], &self.window);
        // The frames [frames, fft], times the window.
        let wave_frames = take(&mut s.wave_frames, frames * fft);
        match &self.basis {
            Some(basis) => {
                let mut sizes = [0usize; 16];
                let count = fill_blocks(2 * bins, DFT_BLOCK, &mut sizes);
                gemm(
                    out,
                    frames,
                    2 * bins,
                    basis,
                    fft,
                    &sizes[..count],
                    None,
                    false,
                    wave_frames,
                    &mut s.stack.gemm,
                );
            }
            None => {
                let work = &mut s.frame;
                each_rows(
                    wave_frames,
                    fft,
                    1,
                    FRAME_COST,
                    work,
                    FrameWork::default,
                    |work, first, rows| {
                        let fft_work = take(&mut work.fft_work, self.plan.work_size());
                        let spectrum = take(&mut work.spectrum, 2 * bins);
                        let out = &out[first * 2 * bins..];
                        for (row, frame) in
                            out.chunks_exact(2 * bins).zip(rows.chunks_exact_mut(fft))
                        {
                            for k in 0..bins {
                                spectrum[2 * k] = row[k];
                                spectrum[2 * k + 1] = row[bins + k];
                            }
                            self.plan.irfft(spectrum, frame, fft_work);
                        }
                    },
                );
            }
        }
        for frame in wave_frames.chunks_exact_mut(fft) {
            for (v, w) in frame.iter_mut().zip(window) {
                *v *= w;
            }
        }
        // Overlap-add as the graph: the PARTS hops of each frame, padded and added in order,
        // (q0 + q1) + …; the envelope the same from the squared window.
        let chunks = frames + PARTS - 1;
        let wave = take(&mut s.wave, chunks * hop);
        let envelope = take(&mut s.envelope, chunks * hop);
        for j in 0..chunks {
            for i in 0..hop {
                let part = |q: usize| -> (f32, f32) {
                    if j >= q && j - q < frames {
                        let w = window[q * hop + i];
                        (wave_frames[(j - q) * fft + q * hop + i], w * w)
                    } else {
                        (0.0, 0.0)
                    }
                };
                let mut sum = part(0);
                for q in 1..PARTS {
                    let p = part(q);
                    sum = (sum.0 + p.0, sum.1 + p.1);
                }
                wave[j * hop + i] = sum.0;
                envelope[j * hop + i] = sum.1;
            }
        }
        let pad = self.pad();
        (0..frames * hop).map(|i| wave[i + pad] / envelope[i + pad].max(1e-8)).collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const RATE: SampleRate = SampleRate::Khz24;
    const BINS: usize = 301;
    const BINS3: usize = 3 * BINS;

    /// aula-voice's `model.time_noise(-150, 1000)`: sample n and its float32 bits.
    #[test]
    fn the_noise_in_time_is_that_of_aula_voice() {
        for (n, bits) in [
            (-150, 0x3e16_eef6),
            (-1, 0xbe2a_23c8),
            (0, 0xbf8b_5f90),
            (1, 0xbf9b_43a2),
            (7, 0x3eeb_b469),
            (849, 0x3f46_1e91),
        ] {
            assert_eq!(time_noise(n).to_bits(), bits, "sample {n}");
        }
        // Zero mean and unit variance.
        let count = 200_000;
        let (mut sum, mut squares) = (0.0f64, 0.0f64);
        for n in 0..count {
            let v = time_noise(n) as f64;
            sum += v;
            squares += v * v;
        }
        let mean = sum / count as f64;
        assert!(mean.abs() < 0.01 && (squares / count as f64 - mean * mean - 1.0).abs() < 0.01);
    }

    /// The closed form of the pulses is the sum of their harmonics, also at the pulse and near it.
    #[test]
    fn a_pulse_is_the_sum_of_its_harmonics() {
        for harmonics in [1.0, 37.6, 451.2] {
            for x in [0.0, 1e-12, -1e-7, 1e-3, 1.0, -3.0, core::f64::consts::PI, 4.7] {
                let level = |k: f64| (harmonics - (k - 1.0)).clamp(0.0, 1.0) * (k * x).cos();
                let sum: f64 = (1..=452).map(|k| level(f64::from(k))).sum();
                let want = sum * (2.0 / harmonics).sqrt();
                let got = pulse(x + PULSE_PLACE, harmonics);
                assert!((got - want).abs() < 1e-9, "{harmonics} at {x}: {got}, the sum {want}");
            }
        }
    }

    /// A model with no head blocks and weights of 0.
    fn empty_model() -> Model {
        let table = crate::meaning::Table::default();
        let list = crate::weights::tensor_list(1, 1, 0, Parts::default(), RATE, table);
        let weights = crate::weights::Weights {
            vocab: 1,
            head_blocks: 0,
            settings: crate::config::Settings {
                rate: RATE,
                g2p: crate::G2p::AulaEn,
                eq: None,
                parts: Parts::default(),
            },
            vocabulary: None,
            tensors: list.iter().map(|(_, s)| vec![0.0; s.iter().product()]).collect(),
            list,
        };
        Model::new(weights)
    }

    fn time_noise_rows(frames: usize) -> Vec<Vec<f32>> {
        let model = empty_model();
        let mut work = FrameWork::default();
        (0..frames)
            .map(|t| {
                model.time_noise_frame(t, &mut work);
                work.noise[..2 * BINS].to_vec()
            })
            .collect()
    }

    /// aula-voice's `model.time_noise_spectrum` with the window of 600 (frame, bin, re, im).
    #[test]
    fn the_stft_of_the_noise_is_that_of_aula_voice() {
        let rows = time_noise_rows(8);
        for (t, k, re, im) in [
            (0, 0, -0.162_643_88, 0.0),
            (0, 1, -0.239_804_73, -1.263_452_4),
            (3, 64, 0.727_998_1, 0.237_385_99),
            (7, 300, -1.351_492_9, 0.0),
            (5, 150, -0.151_290_43, -0.414_292_28),
        ] {
            let (got_re, got_im) = (rows[t][k], rows[t][BINS + k]);
            assert!(
                (got_re - re).abs() < 2e-6 && (got_im - im).abs() < 2e-6,
                "frame {t} bin {k}: {got_re} {got_im}, aula-voice {re} {im}"
            );
        }
        // Each bin has a mean power of 1.
        let rows = time_noise_rows(400);
        let power: f64 = rows
            .iter()
            .flat_map(|row| {
                (0..BINS).map(move |k| (row[k] as f64).powi(2) + (row[BINS + k] as f64).powi(2))
            })
            .sum::<f64>()
            / (400 * BINS) as f64;
        assert!((power - 1.0).abs() < 0.02, "mean power {power}");
    }

    /// aula-voice's rules `Config.unvoiced_noise` and `Config.breath_noise`: the highs of the unvoiced
    /// frames, and all of the quiet ones, are the noise at the level of the harmonic and the aperiodic
    /// part together. Each other bin is that of a voiced frame.
    #[test]
    fn the_noise_rule_sets_only_the_bins_above_the_limit_of_the_frame() {
        const FRAMES: usize = 6;
        // The voicing and the energy of each frame. The loudest frame is not the first one.
        let frame: [(f32, f32); FRAMES] =
            [(0.0, -1.0), (1.0, 1.0), (0.0, 0.0), (0.0, -0.76), (0.0, -0.74), (1.0, -1.0)];
        let mut s = Scratch {
            head_out: (0..FRAMES * BINS3).map(|i| (i % 7) as f32 / 2.0 - 1.5).collect(),
            source_features: vec![0.6; FRAMES * BINS3],
            ..Scratch::default()
        };
        let mut spectrum = |frames: [(f32, f32); FRAMES]| {
            s.condition =
                frames.iter().flat_map(|&(voiced, energy)| [0.0, voiced, energy]).collect();
            empty_model().combine(FRAMES, &mut s);
            s.complex.clone()
        };
        let voiced = spectrum(frame.map(|(_, energy)| (1.0, energy)));
        let got = spectrum(frame);
        let noise = time_noise_rows(FRAMES);
        let (all, none, high) = (-1.0, f64::INFINITY, UNVOICED_NOISE);
        let limits = [all, none, high, all, high, none];
        for (t, row) in noise.iter().enumerate() {
            for (i, &value) in row.iter().enumerate() {
                let (at, k) = (t * 2 * BINS + i, i % BINS);
                if k as f64 * BIN_HZ <= limits[t] {
                    assert_eq!(got[at].to_bits(), voiced[at].to_bits(), "frame {t} bin {k}");
                    continue;
                }
                let log = |part: usize| s.head_out[t * BINS3 + part * BINS + k] as f64;
                let level = ((2.0 * log(0)).exp() + (2.0 * log(2)).exp()).sqrt();
                let want = level * value as f64;
                assert!((got[at] as f64 - want).abs() < 1e-5, "frame {t} bin {k}");
            }
        }
    }
}
