//! The weight file (format "AVW2"):
//!
//! ```text
//! "AVW2"  u32 header length (little endian)  JSON header  zero bytes to a multiple of 16
//! tensor 0  zero bytes to a multiple of 16
//! tensor 1 ...
//! ```
//!
//! The header is `{"kind": "student", "config": {"vocab", "voices", "channels", "head_blocks"},
//! "student_config": {...}, "tensors": [[name, shape, dtype], ...]}`. `student_config` is that of
//! the model's config.json: the engine checks it against its constants (config.rs). The tensors
//! must be those of the model, in order, with the shapes that the config gives. Layouts: linear
//! [in, out], convolution [kernel, in, out], depthwise convolution [kernel, channels]. The
//! `dtype` of a tensor gives its bytes, all little endian:
//!
//! - `"f32"`: the values.
//! - `"f16"`: the values as IEEE 754 half floats.
//! - `"i8"`: one `f32` scale for each output channel (the last axis), then one signed byte for
//!   each value. A value is its byte × the scale of its channel.
//!
//! The reader decodes each tensor to `f32` at load. [`weight_file`] writes a file with all
//! tensors `"f32"`; the quantized files of aula-voice come from its own writer.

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
    /// The highs of the unvoiced frames are noise only (`model::UNVOICED_NOISE`).
    pub unvoiced_noise: bool,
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

impl Weights {
    /// Reads and checks a weight file.
    pub fn read(file: &[u8]) -> Result<Weights, Error> {
        if file.len() < 4 || &file[..4] != b"AVW2" {
            return Err(Error::new("not an engine weight file (it does not start with \"AVW2\")"));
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
        let unvoiced_noise = config::check(settings, vocab, head_blocks)?;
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
                Some("f32") => Dtype::F32,
                Some("f16") => Dtype::F16,
                Some("i8") => Dtype::I8,
                other => {
                    return Err(bad(format!(
                        "the dtype of \"{name}\" is {other:?}, not \"f32\", \"f16\" or \"i8\""
                    )));
                }
            };
            dtypes.push(dtype);
        }
        let mut at = (8 + length).div_ceil(16) * 16;
        let mut tensors = Vec::with_capacity(expected.len());
        for ((name, shape), dtype) in expected.iter().zip(dtypes) {
            let n: usize = shape.iter().product();
            let channels = shape.last().copied().unwrap_or(1);
            let size = match dtype {
                Dtype::F32 => n * 4,
                Dtype::F16 => n * 2,
                Dtype::I8 => channels * 4 + n,
            };
            let bytes = file.get(at..at + size).ok_or_else(|| {
                bad(format!(
                    "the file is truncated in the tensor \"{name}\" ({} bytes)",
                    file.len()
                ))
            })?;
            let values = decode(dtype, bytes, channels)?;
            if values.iter().any(|v| !v.is_finite()) {
                return Err(bad(format!("the tensor \"{name}\" has a value that is not finite")));
            }
            tensors.push(values);
            at += size.div_ceil(16) * 16;
        }
        if at != file.len() {
            return Err(bad(format!(
                "the size is {} bytes; the header gives {at} bytes",
                file.len()
            )));
        }
        Ok(Weights { vocab, voices, head_blocks, unvoiced_noise, tensors })
    }
}

/// The storage of a tensor in a weight file.
#[derive(Clone, Copy)]
enum Dtype {
    F32,
    F16,
    I8,
}

/// The `f32` values of the `bytes` of a tensor of `dtype` with `channels` output channels. The
/// length of `bytes` is that of the tensor.
fn decode(dtype: Dtype, bytes: &[u8], channels: usize) -> Result<Vec<f32>, Error> {
    Ok(match dtype {
        Dtype::F32 => aula_kernels::decode_f32_le(bytes).map_err(bad)?,
        Dtype::F16 => {
            bytes.as_chunks::<2>().0.iter().map(|b| f16_to_f32(u16::from_le_bytes(*b))).collect()
        }
        Dtype::I8 => {
            let (scales, codes) = bytes.split_at(channels * 4);
            let scales = aula_kernels::decode_f32_le(scales).map_err(bad)?;
            codes.iter().enumerate().map(|(i, &c)| c as i8 as f32 * scales[i % channels]).collect()
        }
    })
}

/// The `f32` of the IEEE 754 half float `h` (exact: each half float is an `f32`).
pub(crate) fn f16_to_f32(h: u16) -> f32 {
    let sign = u32::from(h >> 15) << 31;
    let exponent = u32::from((h >> 10) & 0x1f);
    let mantissa = u32::from(h & 0x3ff);
    let bits = match exponent {
        0 if mantissa == 0 => sign,
        // A subnormal: mantissa × 2^-24, exact in f32.
        0 => {
            let magnitude = mantissa as f32 * f32::from_bits(0x3380_0000);
            return if sign == 0 { magnitude } else { -magnitude };
        }
        0x1f => sign | 0x7f80_0000 | (mantissa << 13),
        _ => sign | ((exponent + 112) << 23) | (mantissa << 13),
    };
    f32::from_bits(bits)
}

/// The engine's weight file of the student, all tensors `"f32"`, from the raw files of its
/// release: `model` (a
/// safetensors file: the student's state dict by its PyTorch names, each tensor F32) and `config`
/// (its `config.json`, format "aula-voice-raw" 1: the student's settings, `student_config`, and
/// the facts of the token table, `tokens`, with the vowel ids). The file gives the same bytes on
/// every machine: the callers pin its SHA-256. The tensors go in the order of the engine's tensor list, in
/// the engine's layouts; the vowel table, a buffer of the model and not a parameter, comes from
/// `config`. The header keeps `student_config` as JavaScript's `JSON.stringify` writes it.
pub fn weight_file(model: &[u8], config: &[u8]) -> Result<Vec<u8>, Error> {
    let raw = |m: String| Error::new(m);
    let config = json::parse(config).map_err(|e| raw(format!("config.json is not JSON: {e}")))?;
    if config.get("format").and_then(Value::as_str) != Some("aula-voice-raw")
        || config.get("format_version").and_then(Value::as_count) != Some(1)
    {
        return Err(raw("config.json is not of the format \"aula-voice-raw\" 1".into()));
    }
    let settings = config
        .get("student_config")
        .filter(|s| matches!(s, Value::Object(_)))
        .ok_or_else(|| raw("config.json has no student_config object".into()))?;
    let setting = |key: &str| settings.get(key).and_then(Value::as_count);
    let vowel_ids: Vec<usize> = match config.get("tokens").and_then(|t| t.get("vowel_ids")) {
        Some(Value::Array(ids)) => ids
            .iter()
            .map(|id| {
                id.as_count().ok_or_else(|| {
                    raw(format!("config.json's tokens.vowel_ids has {id}, not a token id"))
                })
            })
            .collect::<Result<_, _>>()?,
        _ => return Err(raw("config.json has no tokens.vowel_ids".into())),
    };
    let tensors = safetensors(model)?;
    let shape_of = |name: &str| tensors.iter().find(|t| t.0 == name).map(|t| &t.1);
    let (Some(tokens), Some(voices)) = (shape_of("tokens.weight"), shape_of("voices.weight"))
    else {
        return Err(raw("model.safetensors has no tokens.weight or voices.weight".into()));
    };
    let at = |shape: &[usize], i: usize| shape.get(i).copied().unwrap_or(0);
    let (vocab, channels, voices) = (at(tokens, 0), at(tokens, 1), at(voices, 0));
    let mut blocks: Vec<&str> = tensors
        .iter()
        .filter_map(|t| t.0.strip_prefix("head.blocks."))
        .filter_map(|rest| rest.split('.').next())
        .collect();
    blocks.sort_unstable();
    blocks.dedup();
    let head_blocks = blocks.len();
    if setting("vocab_size") != Some(vocab) || setting("head_blocks") != Some(head_blocks) {
        return Err(raw(
            "config.json does not match the tensors of model.safetensors (vocab_size, head_blocks)"
                .into(),
        ));
    }
    if vowel_ids.iter().any(|&id| id >= vocab) {
        return Err(raw(format!("config.json's tokens.vowel_ids must be token ids below {vocab}")));
    }
    let list = tensor_list(vocab, voices, head_blocks);
    let names: Vec<&str> =
        list.iter().map(|(name, _)| name.strip_prefix("model.").unwrap_or(name)).collect();
    let unused: Vec<&str> =
        tensors.iter().map(|t| t.0.as_str()).filter(|n| !names.contains(n)).collect();
    if !unused.is_empty() {
        return Err(raw(format!(
            "model.safetensors has tensors that the student does not use: {}",
            unused.join(", ")
        )));
    }
    let mut laid: Vec<(&str, Vec<usize>, Vec<u8>)> = Vec::with_capacity(list.len());
    for ((name, _), raw_name) in list.iter().zip(&names) {
        if name == "vowel_tokens" {
            let mut vowels = vec![0u8; vocab * 4];
            for &id in &vowel_ids {
                vowels[id * 4..id * 4 + 4].copy_from_slice(&1f32.to_le_bytes());
            }
            laid.push((name, vec![vocab], vowels));
            continue;
        }
        let (_, shape, bytes) = tensors
            .iter()
            .find(|t| t.0 == *raw_name)
            .ok_or_else(|| raw(format!("model.safetensors has no tensor \"{raw_name}\"")))?;
        let (shape, bytes) = engine_layout(raw_name, shape, bytes);
        laid.push((name, shape, bytes));
    }
    let entries: Vec<String> = laid
        .iter()
        .map(|(name, shape, _)| {
            let dims: Vec<String> = shape.iter().map(usize::to_string).collect();
            format!("[\"{name}\", [{}], \"f32\"]", dims.join(", "))
        })
        .collect();
    let mut student = String::new();
    js_json(settings, &mut student);
    let header = format!(
        "{{\"kind\": \"{KIND}\", \"config\": {{\"vocab\": {vocab}, \"voices\": {voices}, \"channels\": {channels}, \"head_blocks\": {head_blocks}}}, \"student_config\": {student}, \"tensors\": [{}]}}",
        entries.join(", ")
    );
    let pad = |n: usize| n.div_ceil(16) * 16;
    let size = laid.iter().map(|t| pad(t.2.len())).sum::<usize>() + pad(8 + header.len());
    let mut file = Vec::with_capacity(size);
    file.extend_from_slice(b"AVW2");
    file.extend_from_slice(&(header.len() as u32).to_le_bytes());
    file.extend_from_slice(header.as_bytes());
    file.resize(pad(file.len()), 0);
    for (_, _, bytes) in &laid {
        file.extend_from_slice(bytes);
        file.resize(pad(file.len()), 0);
    }
    Ok(file)
}

/// The F32 tensors of a safetensors file, in the order of its header: name, shape, bytes.
fn safetensors(file: &[u8]) -> Result<Vec<(String, Vec<usize>, Vec<u8>)>, Error> {
    let fail = |m: String| Error::new(format!("model.safetensors {m}"));
    let length = file.get(..8).ok_or_else(|| fail("is truncated in its header length".into()))?;
    let length = u64::from_le_bytes(length.try_into().unwrap_or([0; 8])) as usize;
    let text = file
        .get(8..8usize.saturating_add(length))
        .ok_or_else(|| fail("is truncated in its header".into()))?;
    let header =
        json::parse(text).map_err(|e| fail(format!("has a header that is not JSON: {e}")))?;
    let Value::Object(entries) = header else {
        return Err(fail("has a header that is not an object".into()));
    };
    let data = &file[8 + length..];
    let mut out = Vec::with_capacity(entries.len());
    for (name, entry) in entries {
        if name == "__metadata__" {
            continue;
        }
        let bad = || Error::new(format!("the tensor \"{name}\" is not valid"));
        let counts = |v: Option<&Value>| -> Option<Vec<usize>> {
            v?.as_array()?.iter().map(Value::as_count).collect()
        };
        let dtype = entry.get("dtype").and_then(Value::as_str).ok_or_else(bad)?;
        let shape = counts(entry.get("shape")).ok_or_else(bad)?;
        let offsets = counts(entry.get("data_offsets")).filter(|o| o.len() == 2).ok_or_else(bad)?;
        if dtype != "F32" {
            return Err(Error::new(format!("the tensor \"{name}\" is not F32")));
        }
        let (start, end) = (offsets[0], offsets[1]);
        let count: usize = shape.iter().product();
        if end < start || end - start != count * 4 || end > data.len() {
            return Err(Error::new(format!(
                "the data offsets of \"{name}\" do not fit its shape or the file"
            )));
        }
        out.push((name, shape, data[start..end].to_vec()));
    }
    Ok(out)
}

/// The tensor `name` (shape `shape`, float32 `bytes`) in the engine's layout: a linear weight
/// [out, in] becomes [in, out], a convolution [out, in, kernel] becomes [kernel, in, out], and a
/// depthwise convolution [channels, 1, kernel] becomes [kernel, channels]. Embeddings and vectors
/// stay. The values move as bytes.
fn engine_layout(name: &str, shape: &[usize], bytes: &[u8]) -> (Vec<usize>, Vec<u8>) {
    let mut out = vec![0u8; bytes.len()];
    let mut put = |to: usize, from: usize| {
        out[to * 4..to * 4 + 4].copy_from_slice(&bytes[from * 4..from * 4 + 4])
    };
    let embedding = name.ends_with("tokens.weight") || name.ends_with("voices.weight");
    match *shape {
        [a, 1, c] if name.contains("depthwise") => {
            for ch in 0..a {
                for k in 0..c {
                    put(k * a + ch, ch * c + k);
                }
            }
            (vec![c, a], out)
        }
        [a, b, c] => {
            for o in 0..a {
                for i in 0..b {
                    for k in 0..c {
                        put((k * b + i) * a + o, (o * b + i) * c + k);
                    }
                }
            }
            (vec![c, b, a], out)
        }
        [a, b] if !embedding => {
            for o in 0..a {
                for i in 0..b {
                    put(i * a + o, o * b + i);
                }
            }
            (vec![b, a], out)
        }
        _ => (shape.to_vec(), bytes.to_vec()),
    }
}

/// `value` as JavaScript's `JSON.stringify` writes it: no spaces, the keys in their order.
fn js_json(value: &Value, out: &mut String) {
    match value {
        Value::Null => out.push_str("null"),
        Value::Bool(b) => out.push_str(if *b { "true" } else { "false" }),
        Value::Number(_, n) => out.push_str(&js_number(*n)),
        Value::String(s) => js_string(s, out),
        Value::Array(items) => {
            out.push('[');
            for (i, item) in items.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                js_json(item, out);
            }
            out.push(']');
        }
        Value::Object(fields) => {
            out.push('{');
            for (i, (key, item)) in fields.iter().enumerate() {
                if i > 0 {
                    out.push(',');
                }
                js_string(key, out);
                out.push(':');
                js_json(item, out);
            }
            out.push('}');
        }
    }
}

/// A number as JavaScript prints it: the shortest digits that read back, with an exponent below
/// 1e-6 and from 1e21.
fn js_number(n: f64) -> String {
    if n == 0.0 {
        return "0".into();
    }
    if (1e-6..1e21).contains(&n.abs()) {
        return format!("{n}");
    }
    let e = format!("{n:e}");
    match e.split_once('e') {
        Some((m, x)) if !x.starts_with('-') => format!("{m}e+{x}"),
        _ => e,
    }
}

/// A string as JSON, with the escapes of `JSON.stringify`.
fn js_string(s: &str, out: &mut String) {
    out.push('"');
    for c in s.chars() {
        match c {
            '"' => out.push_str("\\\""),
            '\\' => out.push_str("\\\\"),
            '\u{8}' => out.push_str("\\b"),
            '\u{c}' => out.push_str("\\f"),
            '\n' => out.push_str("\\n"),
            '\r' => out.push_str("\\r"),
            '\t' => out.push_str("\\t"),
            c if (c as u32) < 0x20 => out.push_str(&format!("\\u{:04x}", c as u32)),
            c => out.push(c),
        }
    }
    out.push('"');
}

/// `student_config` of a model that fits the engine, for tests: that of aula-voice v0.0.1-george's
/// config.json.
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub const STUDENT_CONFIG: &str = r#"{"acoustic_layers": 5, "aperiodic_bias": -3.0,
    "channels": 192, "context": false, "dropout": 0.1, "duration_labels": "own-sound",
    "encoder_layers": 4, "energy_mean": -4.0, "energy_scale": 2.0, "f0_max": 600.0, "f0_min": 50.0,
    "feedforward": 640, "harmonic_limit": 0.1042, "head": "convnext-src", "head_blocks": 8,
    "head_channels": 256, "head_fft": 600, "head_inner": 768, "head_kernel": 7, "heads": 4,
    "hop": 300, "kernel": 7, "max_frames": 6000, "max_tokens": 512, "n_fft": 1200, "n_mels": 80,
    "pitch_reference_hz": 200.0, "predictor_channels": 128, "prosody_layers": 2,
    "sample_rate": 24000, "source_aperiodic": true, "source_fade": 1.0, "source_phase": "seeded",
    "speakers": ["UK_George"], "vocab_size": 178, "voiced_vowels": false}"#;

/// A weight file of deterministic values, for tests, with [`STUDENT_CONFIG`]. `edit` changes one
/// declared name or shape before the header is written. The tensor bytes stay those of the unedited
/// list.
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub fn synthetic_weight_file(edit: impl Fn(&mut String, &mut Vec<usize>)) -> Vec<u8> {
    synthetic_weight_file_with(STUDENT_CONFIG, edit)
}

/// [`synthetic_weight_file`] with the `student_config` JSON `settings` in its header.
#[cfg(any(test, feature = "test-support"))]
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
    let mut file = b"AVW2".to_vec();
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
