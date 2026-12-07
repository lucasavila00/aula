//! The weight file (format "AVW1", written by aula-narration's avw.ts):
//!
//! ```text
//! "AVW1"  u32 header length (little endian)  JSON header  zero bytes to a multiple of 16
//! tensor 0 (f32 or f16, little endian)  zero bytes to a multiple of 16
//! tensor 1 ...
//! ```
//!
//! The header is `{"kind": "student", "config": {"vocab", "voices", "channels", "head_blocks"},
//! "student_config": {...}, "tensors": [[name, shape, dtype], ...]}`. `student_config` is that of
//! the model's config.json: the engine checks it against its constants (config.rs). Each tensor
//! has the `dtype` `"f32"` or `"f16"` (a file may mix both). The tensors must be those of the model, in order, with the shapes that the config
//! gives. Layouts: linear [in, out], convolution [kernel, in, out], depthwise convolution
//! [kernel, channels]. Values are stored as written and converted to float32 for the math.

use crate::Error;
use crate::config;
use crate::json::{self, Value};

/// The kind in the header of a weight file: the aula-voice student (a ConvNeXt head and an
/// inverse STFT, 300 samples a frame).
pub const KIND: &str = "student";

/// The channels of the body.
pub const CHANNELS: usize = 192;
pub(crate) const FEEDFORWARD: usize = 640;
/// The kernel of the depthwise convolution of a transformer block.
pub(crate) const KERNEL: usize = 7;
pub(crate) const ENCODER_LAYERS: usize = 4;
pub(crate) const PROSODY_LAYERS: usize = 2;
pub(crate) const ACOUSTIC_LAYERS: usize = 5;
pub(crate) const PREDICTOR: usize = 128;
/// The channels of the head's ConvNeXt trunk, its inner channels and its kernel.
pub(crate) const HEAD: usize = 256;
pub(crate) const HEAD_INNER: usize = 768;
pub(crate) const HEAD_KERNEL: usize = 7;
/// Three values for each bin of the head's window: log magnitude, phase, aperiodic log magnitude.
const BINS3: usize = 3 * (crate::model::FFT / 2 + 1);
const MAX_HEAD_BLOCKS: usize = 64;
const MAX_VOCAB: usize = 1 << 16;
const MAX_VOICES: usize = 1 << 12;

/// The tensors of a weight file, as float32.
pub struct Weights {
    pub vocab: usize,
    pub voices: usize,
    pub head_blocks: usize,
    pub tensors: Vec<Vec<f32>>,
}

/// The names and shapes of the tensors of a model, in the order of the weight file.
pub fn tensor_list(vocab: usize, voices: usize, head_blocks: usize) -> Vec<(String, Vec<usize>)> {
    let c = CHANNELS;
    let mut list: Vec<(String, Vec<usize>)> = Vec::new();
    let mut add = |name: String, shape: &[usize]| list.push((name, shape.to_vec()));
    let stack = |add: &mut dyn FnMut(String, &[usize]), prefix: &str, layers: usize| {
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
            add(format!("{p}.depthwise.weight"), &[KERNEL, c]);
            add(format!("{p}.depthwise.bias"), &[c]);
            add(format!("{p}.expand.weight"), &[c, FEEDFORWARD]);
            add(format!("{p}.expand.bias"), &[FEEDFORWARD]);
            add(format!("{p}.project.weight"), &[FEEDFORWARD, c]);
            add(format!("{p}.project.bias"), &[c]);
        }
        add(format!("{prefix}.norm.weight"), &[c]);
        add(format!("{prefix}.norm.bias"), &[c]);
    };
    let s = |x: &str| x.to_string();
    add(s("model.tokens.weight"), &[vocab, c]);
    add(s("model.voices.weight"), &[voices, c]);
    stack(&mut add, "model.encoder", ENCODER_LAYERS);
    let p = PREDICTOR;
    for (name, shape) in [
        ("conv1.weight", vec![3, c, p]),
        ("conv1.bias", vec![p]),
        ("norm1.weight", vec![p]),
        ("norm1.bias", vec![p]),
        ("conv2.weight", vec![3, p, p]),
        ("conv2.bias", vec![p]),
        ("norm2.weight", vec![p]),
        ("norm2.bias", vec![p]),
        ("out.weight", vec![p, 1]),
        ("out.bias", vec![1]),
    ] {
        add(format!("model.duration.{name}"), &shape);
    }
    add(s("model.frame_voices.weight"), &[voices, c]);
    add(s("model.frame_position.weight"), &[3, c]);
    add(s("model.frame_position.bias"), &[c]);
    stack(&mut add, "model.prosody_stack", PROSODY_LAYERS);
    add(s("model.prosody_head.weight"), &[c, 3]);
    add(s("model.prosody_head.bias"), &[3]);
    add(s("model.prosody_projection.weight"), &[3, c]);
    add(s("model.prosody_projection.bias"), &[c]);
    stack(&mut add, "model.acoustic_stack", ACOUSTIC_LAYERS);
    add(s("model.head.embed.weight"), &[HEAD_KERNEL, c + 3, HEAD]);
    add(s("model.head.embed.bias"), &[HEAD]);
    add(s("model.head.norm_in.weight"), &[HEAD]);
    add(s("model.head.norm_in.bias"), &[HEAD]);
    for b in 0..head_blocks {
        let p = format!("model.head.blocks.{b}");
        add(format!("{p}.depthwise.weight"), &[HEAD_KERNEL, HEAD]);
        add(format!("{p}.depthwise.bias"), &[HEAD]);
        add(format!("{p}.norm.weight"), &[HEAD]);
        add(format!("{p}.norm.bias"), &[HEAD]);
        add(format!("{p}.expand.weight"), &[HEAD, HEAD_INNER]);
        add(format!("{p}.expand.bias"), &[HEAD_INNER]);
        add(format!("{p}.project.weight"), &[HEAD_INNER, HEAD]);
        add(format!("{p}.project.bias"), &[HEAD]);
        add(format!("{p}.gamma"), &[HEAD]);
    }
    add(s("model.head.norm_out.weight"), &[HEAD]);
    add(s("model.head.norm_out.bias"), &[HEAD]);
    add(s("model.head.out.weight"), &[HEAD, BINS3]);
    add(s("model.head.out.bias"), &[BINS3]);
    // The source input of the head convnext-src: 3 × bins → head channels.
    add(s("model.head.source_in.weight"), &[BINS3, HEAD]);
    add(s("model.head.source_in.bias"), &[HEAD]);
    add(s("vowel_tokens"), &[vocab]);
    list
}

fn bad(message: impl Into<String>) -> Error {
    Error::new(format!("bad weight file: {}", message.into()))
}

/// fp16 bits to a float (bit-exact: every finite fp16 value is an exact float32).
fn half(bits: u16) -> f32 {
    let sign = (u32::from(bits) & 0x8000) << 16;
    let exponent = (bits >> 10) & 0x1f;
    let fraction = u32::from(bits & 0x3ff);
    let bits32 = match exponent {
        0 if fraction == 0 => sign,
        0 => {
            // Subnormal: rewrite as a normal float32.
            let mut e: i32 = 127 - 15 + 1;
            let mut f = fraction;
            while f & 0x400 == 0 {
                f <<= 1;
                e -= 1;
            }
            sign | ((e as u32) << 23) | ((f & 0x3ff) << 13)
        }
        31 => sign | 0x7f80_0000 | (fraction << 13),
        _ => sign | ((u32::from(exponent) - 15 + 127) << 23) | (fraction << 13),
    };
    f32::from_bits(bits32)
}

impl Weights {
    /// Reads and checks a weight file.
    pub fn read(file: &[u8]) -> Result<Weights, Error> {
        if file.len() < 4 || &file[..4] != b"AVW1" {
            return Err(Error::new("not an engine weight file (it does not start with \"AVW1\")"));
        }
        let length =
            file.get(4..8).ok_or_else(|| bad("the file is truncated in the header length"))?;
        let length = u32::from_le_bytes([length[0], length[1], length[2], length[3]]) as usize;
        let text = file.get(8..8 + length).ok_or_else(|| {
            bad(format!(
                "the header length is {length} bytes, but the file is truncated after {} bytes",
                file.len()
            ))
        })?;
        let header =
            json::parse(text).map_err(|e| bad(format!("the header is not valid JSON: {e}")))?;
        match header.get("kind").and_then(Value::as_str) {
            Some(KIND) => {}
            other => return Err(bad(format!("the header's kind is {other:?}, not \"{KIND}\""))),
        }
        let config = header.get("config").ok_or_else(|| bad("the header has no config"))?;
        let count = |key: &str, limit: usize| -> Result<usize, Error> {
            match config.get(key).and_then(Value::as_count) {
                Some(n) if (1..=limit).contains(&n) => Ok(n),
                _ => {
                    Err(bad(format!("the config's {key} must be a whole number from 1 to {limit}")))
                }
            }
        };
        let vocab = count("vocab", MAX_VOCAB)?;
        let voices = count("voices", MAX_VOICES)?;
        let channels = count("channels", 1 << 16)?;
        if channels != CHANNELS {
            return Err(bad(format!(
                "the config's channels is {channels}; the engine needs {CHANNELS}"
            )));
        }
        let head_blocks = count("head_blocks", MAX_HEAD_BLOCKS)?;
        let settings = header.get("student_config").ok_or_else(|| {
            bad("the header has no student_config (the settings of the model's config.json)")
        })?;
        config::check(settings, vocab, head_blocks)?;
        let listed = header
            .get("tensors")
            .and_then(Value::as_array)
            .ok_or_else(|| bad("the header has no tensor list"))?;
        let expected = tensor_list(vocab, voices, head_blocks);
        if listed.len() != expected.len() {
            return Err(bad(format!("{} tensors; the model has {}", listed.len(), expected.len())));
        }
        let mut dtypes = Vec::with_capacity(expected.len());
        for (item, (name, shape)) in listed.iter().zip(&expected) {
            let pair = item.as_array().unwrap_or(&[]);
            let got_name = pair.first().and_then(Value::as_str);
            if got_name != Some(name.as_str()) {
                return Err(bad(format!("the tensor {got_name:?} is in the place of \"{name}\"")));
            }
            let got_shape: Option<Vec<usize>> = pair
                .get(1)
                .and_then(Value::as_array)
                .map(|dims| dims.iter().map(|d| d.as_count().unwrap_or(usize::MAX)).collect());
            if got_shape.as_ref() != Some(shape) {
                return Err(bad(format!(
                    "the shape of \"{name}\" is {got_shape:?}; the config gives {shape:?}"
                )));
            }
            let dtype = match pair.get(2).and_then(Value::as_str) {
                Some("f32") => 4usize,
                Some("f16") => 2,
                other => {
                    return Err(bad(format!(
                        "the dtype of \"{name}\" is {other:?}, not \"f32\" or \"f16\""
                    )));
                }
            };
            dtypes.push(dtype);
        }
        let mut at = (8 + length).div_ceil(16) * 16;
        let mut tensors = Vec::with_capacity(expected.len());
        for ((name, shape), bytes_per) in expected.iter().zip(dtypes) {
            let n: usize = shape.iter().product();
            let bytes = file.get(at..at + n * bytes_per).ok_or_else(|| {
                bad(format!(
                    "the file is truncated in the tensor \"{name}\" ({} bytes)",
                    file.len()
                ))
            })?;
            let values: Vec<f32> = if bytes_per == 4 {
                aula_kernels::decode_f32_le(bytes).map_err(bad)?
            } else {
                bytes.as_chunks::<2>().0.iter().map(|b| half(u16::from_le_bytes(*b))).collect()
            };
            if values.iter().any(|v| !v.is_finite()) {
                return Err(bad(format!("the tensor \"{name}\" has a value that is not finite")));
            }
            tensors.push(values);
            at += (n * bytes_per).div_ceil(16) * 16;
        }
        if at != file.len() {
            return Err(bad(format!(
                "the size is {} bytes; the header gives {at} bytes",
                file.len()
            )));
        }
        Ok(Weights { vocab, voices, head_blocks, tensors })
    }
}

/// `student_config` of a model that fits the engine, for tests: that of aula-voice v0.2.10's
/// config.json.
#[doc(hidden)]
pub const STUDENT_CONFIG: &str = r#"{"acoustic_layers": 5, "aperiodic_bias": -3.0,
    "aperiodic_cap": 0.0, "cep_anti": 16, "cep_causal": 80, "channels": 192, "dropout": 0.1,
    "duration_labels": "own-sound", "encoder_layers": 4, "energy_mean": -4.0, "energy_scale": 2.0,
    "f0_max": 600.0, "f0_min": 50.0, "feedforward": 640, "harmonic_gain_bias": -2.5,
    "harmonic_limit": 0.1042, "head": "convnext-src", "head_blocks": 8, "head_channels": 256,
    "head_fft": 600, "head_inner": 768, "head_kernel": 7, "heads": 4, "hop": 300, "kernel": 7,
    "max_frames": 6000, "max_tokens": 512, "n_fft": 1200, "n_mels": 80, "noise_cep": 32,
    "noise_hop": 75, "pitch_reference_hz": 200.0, "predictor_channels": 128, "prosody_layers": 2,
    "sample_rate": 24000, "source_aperiodic": true, "source_phase": "seeded",
    "speakers": ["bf_emma"], "src_features": "phase", "synth_hop": 150, "vocab_size": 178,
    "voiced_vowels": false}"#;

/// A weight file of deterministic values, for tests, with [`STUDENT_CONFIG`]. `edit` changes one
/// declared name or shape before the header is written. The tensor bytes stay those of the unedited
/// list.
#[doc(hidden)]
pub fn synthetic_weight_file(edit: impl Fn(&mut String, &mut Vec<usize>)) -> Vec<u8> {
    synthetic_weight_file_with(STUDENT_CONFIG, edit)
}

/// [`synthetic_weight_file`] with the `student_config` JSON `settings` in its header.
#[doc(hidden)]
pub fn synthetic_weight_file_with(
    settings: &str,
    edit: impl Fn(&mut String, &mut Vec<usize>),
) -> Vec<u8> {
    let (vocab, voices) = (178, 2);
    let mut s: u32 = 2;
    let mut next = move || {
        s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        s as f64 / 4_294_967_296.0 - 0.5
    };
    let tensors = tensor_list(vocab, voices, 8);
    let mut declared = tensors.clone();
    for (name, shape) in &mut declared {
        edit(name, shape);
    }
    let list: Vec<String> =
        declared.iter().map(|(n, s)| format!("[\"{n}\",{s:?},\"f32\"]").replace(' ', "")).collect();
    let header = format!(
        "{{\"kind\":\"{KIND}\",\"config\":{{\"vocab\":{vocab},\"voices\":{voices},\"channels\":192,\"head_blocks\":8}},\"student_config\":{settings},\"tensors\":[{}]}}",
        list.join(",")
    );
    let mut file = b"AVW1".to_vec();
    file.extend((header.len() as u32).to_le_bytes());
    file.extend(header.as_bytes());
    file.resize(file.len().div_ceil(16) * 16, 0);
    for (name, shape) in &tensors {
        let size: usize = shape.iter().product();
        let norm =
            ["norm.weight", "norm1.weight", "norm2.weight", "norm_in.weight", "norm_out.weight"]
                .iter()
                .any(|n| name.ends_with(n));
        for j in 0..size {
            let v = if name.ends_with("_tokens") {
                (j % 2) as f32
            } else if norm {
                1.0
            } else {
                (0.2 * next()) as f32
            };
            let v = if name == "model.duration.out.bias" { 5f64.ln() as f32 } else { v };
            file.extend(v.to_le_bytes());
        }
        file.resize(file.len().div_ceil(16) * 16, 0);
    }
    file
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn half_floats() {
        assert_eq!(half(0x3c00), 1.0);
        assert_eq!(half(0xc000), -2.0);
        assert_eq!(half(0x0001), f32::from_bits(0x3380_0000));
        assert_eq!(half(0x7bff), 65504.0);
        assert!(half(0x7c01).is_nan());
    }
}
