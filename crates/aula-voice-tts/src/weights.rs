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
//! the model's config.json: the engine checks it against its constants (config.rs), and reads the equalizer of the
//! voice from it (eq.rs). A model that knows the meaning of the words (meaning.rs) also has `"vocabulary"`: the pieces of words
//! of its language model, one on each line. The tensors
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

use crate::EngineError;
use crate::config::{self, Parts, Settings};
use crate::flow;
use crate::meaning::{self, Table, Vocabulary};
use crate::rate::SampleRate;
use aula_diagnostic::count;
use aula_kernels::safetensors;
pub use aula_kernels::transformer::CHANNELS;
use aula_kernels::transformer::Shape;
use serde_json::Value;

/// The kind in the header of a weight file: the aula-voice student (a ConvNeXt head and an
/// inverse STFT).
pub const KIND: &str = "student";

pub(crate) const FEEDFORWARD: usize = 640;
/// The kernel of the depthwise convolution of a transformer block.
pub(crate) const KERNEL: usize = 7;
/// The blocks of the transformer stacks.
pub(crate) const STACK: Shape = Shape { feedforward: FEEDFORWARD, kernel: KERNEL };
pub(crate) const ENCODER_LAYERS: usize = 4;
pub(crate) const PROSODY_LAYERS: usize = 2;
pub(crate) const ACOUSTIC_LAYERS: usize = 5;
/// The channels of the head's ConvNeXt trunk, its inner channels and its kernel.
pub(crate) const HEAD: usize = 256;
pub(crate) const HEAD_INNER: usize = 768;
pub(crate) const HEAD_KERNEL: usize = 7;
/// The tensor whose inputs are the levels of the highs of a frame.
pub(crate) const LEVEL_IN: &str = "model.head.level_in.weight";
/// The names of the tensors where a part of the model starts.
pub(crate) const VOWELS: &str = "vowel_tokens";
pub(crate) const READING: &str = "model.reading_tokens.weight";
pub(crate) const TEXT_STATES: &str = "model.text_states.weight";
/// The ends of the names of the tables of a model: each row is that of a token, of a voice or of a place. A file has them as
/// they are, and each other matrix in the layout of the kernels.
const TABLES: [&str; 3] = ["tokens.weight", "voices.weight", "places.weight"];
/// The table of the pieces of the language model.
const TEXT_TABLE: &str = "model.text_model.tokens.weight";
/// The key of the vocabulary of the language model, in the header of a weight file and in that of model.safetensors.
const VOCABULARY: &str = "vocabulary";
const MAX_HEAD_BLOCKS: usize = 64;
const MAX_VOCAB: usize = 1 << 16;
const MAX_VOICES: usize = 1 << 12;

/// The tensors of a weight file, as float32.
pub struct Weights {
    pub vocab: usize,
    pub head_blocks: usize,
    /// The settings that are not constants of the engine.
    pub(crate) settings: Settings,
    /// That of the language model, for a voice that has one.
    pub(crate) vocabulary: Option<Vocabulary>,
    /// The names and the shapes of `tensors`.
    pub(crate) list: Vec<(String, Vec<usize>)>,
    pub tensors: Vec<Vec<f32>>,
}

/// The names and shapes of the tensors of a model, in the order of the weight file. `table` is that of its language model, if
/// it has one.
pub(crate) fn tensor_list(
    vocab: usize,
    voices: usize,
    head_blocks: usize,
    parts: Parts,
    rate: SampleRate,
    table: Table,
) -> Vec<(String, Vec<usize>)> {
    // Three values for each bin of the head's window: log magnitude, phase, aperiodic log magnitude.
    let (c, levels, bins) = (CHANNELS, parts.high_levels, rate.bins());
    let mut list: Vec<(String, Vec<usize>)> = Vec::new();
    let mut add = |name: String, shape: &[usize]| list.push((name, shape.to_vec()));
    let s = |x: &str| x.to_string();
    add(s("model.tokens.weight"), &[vocab, c]);
    add(s("model.voices.weight"), &[voices, c]);
    STACK.tensors("model.encoder", ENCODER_LAYERS, &mut add);
    flow::tensors("model.duration_flow", 1, &mut add);
    add(s("model.frame_voices.weight"), &[voices, c]);
    add(s("model.frame_position.weight"), &[3, c]);
    add(s("model.frame_position.bias"), &[c]);
    STACK.tensors("model.prosody_stack", PROSODY_LAYERS, &mut add);
    flow::tensors("model.prosody_flow", flow::CURVES + levels, &mut add);
    add(s("model.prosody_projection.weight"), &[3, c]);
    add(s("model.prosody_projection.bias"), &[c]);
    STACK.tensors("model.acoustic_stack", ACOUSTIC_LAYERS, &mut add);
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
    add(s("model.head.out.weight"), &[HEAD, 3 * bins]);
    add(s("model.head.out.bias"), &[3 * bins]);
    // The source input of the head convnext-src: 3 × bins → head channels.
    add(s("model.head.source_in.weight"), &[3 * bins, HEAD]);
    add(s("model.head.source_in.bias"), &[HEAD]);
    if levels > 0 {
        // From the levels of the highs to the input of the blocks, and to the log magnitude of each bin.
        add(s(LEVEL_IN), &[levels, HEAD]);
        add(s("model.head.level_out.weight"), &[levels, bins]);
    }
    if parts.pops {
        // For each bin, the share of the pulses in the power, and their phase.
        add(s("model.head.pop_out.weight"), &[HEAD, 2 * bins]);
        add(s("model.head.pop_out.bias"), &[2 * bins]);
    }
    add(s(VOWELS), &[vocab]);
    if parts.reading {
        add(s(READING), &[vocab, c]);
        STACK.tensors("model.reading_encoder", ENCODER_LAYERS, &mut add);
        STACK.tensors("model.reading_stack", PROSODY_LAYERS, &mut add);
    }
    if parts.meaning {
        add(s(TEXT_STATES), &[meaning::STATES, c]);
        meaning::tensors("model.text_model", table, &mut add);
    }
    list
}

fn bad(message: impl Into<String>) -> EngineError {
    EngineError::new(format!("bad weight file: {}", message.into()))
}

impl Weights {
    /// Reads and checks a weight file.
    pub fn read(file: &[u8]) -> Result<Weights, EngineError> {
        if file.len() < 4 || &file[..4] != b"AVW2" {
            return Err(EngineError::new(
                "not an engine weight file (it does not start with \"AVW2\")",
            ));
        }
        let length =
            file.get(4..8).ok_or_else(|| bad("the file is truncated in the header length"))?;
        let length = u32::from_le_bytes([length[0], length[1], length[2], length[3]]) as usize;
        let text = file.get(8..8 + length).ok_or_else(|| {
            bad(format!(
                "the header length is {} bytes, but the file is truncated after {} bytes",
                count(length),
                count(file.len())
            ))
        })?;
        let header: Value = serde_json::from_slice(text)
            .map_err(|e| bad(format!("the header is not valid JSON: {e}")))?;
        match header.get("kind").and_then(Value::as_str) {
            Some(KIND) => {}
            other => return Err(bad(format!("the header's kind is {other:?}, not \"{KIND}\""))),
        }
        let config = header.get("config").ok_or_else(|| bad("the header has no config"))?;
        let number = |key: &str, limit: usize| -> Result<usize, EngineError> {
            match config.get(key).and_then(safetensors::count) {
                Some(n) if (1..=limit).contains(&n) => Ok(n),
                _ => Err(bad(format!(
                    "the config's {key} must be a whole number from 1 to {}",
                    count(limit)
                ))),
            }
        };
        let vocab = number("vocab", MAX_VOCAB)?;
        let voices = number("voices", MAX_VOICES)?;
        let channels = number("channels", 1 << 16)?;
        if channels != CHANNELS {
            return Err(bad(format!(
                "the config's channels is {channels}; the engine needs {CHANNELS}"
            )));
        }
        let head_blocks = number("head_blocks", MAX_HEAD_BLOCKS)?;
        let settings = header.get("student_config").ok_or_else(|| {
            bad("the header has no student_config (the settings of the model's config.json)")
        })?;
        let listed = header
            .get("tensors")
            .and_then(Value::as_array)
            .ok_or_else(|| bad("the header has no tensor list"))?;
        let size = |name: &str, axis: usize| {
            let item = listed.iter().find(|item| item[0] == name);
            item.and_then(|item| safetensors::count(&item[1][axis])).unwrap_or(0)
        };
        let levels = size(LEVEL_IN, 0);
        let settings = config::check(settings, vocab, head_blocks, levels)?;
        let vocabulary = match header.get(VOCABULARY).and_then(Value::as_str) {
            Some(pieces) if settings.parts.meaning => Some(Vocabulary::new(pieces)?),
            None if settings.parts.meaning => return Err(bad("the header has no vocabulary")),
            _ => None,
        };
        let table = Table {
            pieces: vocabulary.as_ref().map_or(0, Vocabulary::len),
            width: size(TEXT_TABLE, 1).max(1),
        };
        let expected =
            tensor_list(vocab, voices, head_blocks, settings.parts, settings.rate, table);
        if listed.len() != expected.len() {
            return Err(bad(format!("{} tensors; the model has {}", listed.len(), expected.len())));
        }
        let mut dtypes = Vec::with_capacity(expected.len());
        for (item, (name, shape)) in listed.iter().zip(&expected) {
            let pair = item.as_array().map_or(&[][..], Vec::as_slice);
            let got_name = pair.first().and_then(Value::as_str);
            if got_name != Some(name.as_str()) {
                return Err(bad(format!("the tensor {got_name:?} is in the place of \"{name}\"")));
            }
            let got_shape: Option<Vec<usize>> = pair.get(1).and_then(Value::as_array).map(|dims| {
                dims.iter().map(|d| safetensors::count(d).unwrap_or(usize::MAX)).collect()
            });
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
                    count(file.len())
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
                "the size is {} bytes; the header gives {} bytes",
                count(file.len()),
                count(at)
            )));
        }
        Ok(Weights { vocab, head_blocks, settings, vocabulary, list: expected, tensors })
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
fn decode(dtype: Dtype, bytes: &[u8], channels: usize) -> Result<Vec<f32>, EngineError> {
    Ok(match dtype {
        Dtype::F32 => aula_kernels::decode_f32_le(bytes).map_err(bad)?,
        Dtype::F16 => aula_kernels::decode_f16_le(bytes),
        Dtype::I8 => {
            let (scales, codes) = bytes.split_at(channels * 4);
            let scales = aula_kernels::decode_f32_le(scales).map_err(bad)?;
            aula_kernels::decode_i8(codes, &scales)
        }
    })
}

/// The engine's weight file of the student, all tensors `"f32"`, from the raw files of its
/// release: `model` (a
/// safetensors file: the student's state dict by its PyTorch names, each tensor F32, with the `vocabulary` of its language
/// model in the metadata) and `config`
/// (its `config.json`, format "aula-voice-raw" 1: the student's settings, `student_config`, and
/// the facts of the token table, `tokens`, with the vowel ids). The file gives the same bytes on
/// every machine: the callers pin its SHA-256. The tensors go in the order of the engine's tensor list, in
/// the engine's layouts; the vowel table, a buffer of the model and not a parameter, comes from
/// `config`. The header has `student_config` with no spaces, and the keys in the order of the alphabet.
pub fn weight_file(model: &[u8], config: &[u8]) -> Result<Vec<u8>, EngineError> {
    let raw = |m: String| EngineError::new(m);
    let config: Value =
        serde_json::from_slice(config).map_err(|e| raw(format!("config.json is not JSON: {e}")))?;
    if config.get("format").and_then(Value::as_str) != Some("aula-voice-raw")
        || config.get("format_version").and_then(safetensors::count) != Some(1)
    {
        return Err(raw("config.json is not of the format \"aula-voice-raw\" 1".into()));
    }
    let settings = config
        .get("student_config")
        .filter(|s| s.is_object())
        .ok_or_else(|| raw("config.json has no student_config object".into()))?;
    let setting = |key: &str| settings.get(key).and_then(safetensors::count);
    let vowel_ids: Vec<usize> = match config.get("tokens").and_then(|t| t.get("vowel_ids")) {
        Some(Value::Array(ids)) => ids
            .iter()
            .map(|id| {
                safetensors::count(id).ok_or_else(|| {
                    raw(format!("config.json's tokens.vowel_ids has {id}, not a token id"))
                })
            })
            .collect::<Result<_, _>>()?,
        _ => return Err(raw("config.json has no tokens.vowel_ids".into())),
    };
    let safetensors::SafetensorsFile { metadata, tensors } =
        safetensors::read(model).map_err(|m| raw(format!("model.safetensors {m}")))?;
    if let Some(t) = tensors.iter().find(|t| t.dtype != safetensors::Dtype::F32) {
        return Err(raw(format!("the tensor \"{}\" is not F32", t.name)));
    }
    let shape_of = |name: &str| tensors.iter().find(|t| t.name == name).map(|t| &t.shape);
    let (Some(tokens), Some(voices)) = (shape_of("tokens.weight"), shape_of("voices.weight"))
    else {
        return Err(raw("model.safetensors has no tokens.weight or voices.weight".into()));
    };
    let at = |shape: &[usize], i: usize| shape.get(i).copied().unwrap_or(0);
    let (vocab, channels, voices) = (at(tokens, 0), at(tokens, 1), at(voices, 0));
    let mut blocks: Vec<&str> = tensors
        .iter()
        .filter_map(|t| t.name.strip_prefix("head.blocks."))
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
    let rate = SampleRate::of(settings)?;
    // PyTorch has the inputs of a linear layer after its outputs.
    let levels = shape_of("head.level_in.weight").map_or(0, |shape| at(shape, 1));
    let parts = Parts::of(settings, levels)?;
    let pieces = metadata.get(VOCABULARY).and_then(Value::as_str).filter(|_| parts.meaning);
    let table = Table {
        pieces: pieces.map_or(0, |pieces| pieces.lines().count()),
        width: shape_of("text_model.tokens.weight").map_or(1, |shape| at(shape, 1)),
    };
    let list = tensor_list(vocab, voices, head_blocks, parts, rate, table);
    let names: Vec<&str> =
        list.iter().map(|(name, _)| name.strip_prefix("model.").unwrap_or(name)).collect();
    let unused: Vec<&str> =
        tensors.iter().map(|t| t.name.as_str()).filter(|n| !names.contains(n)).collect();
    if !unused.is_empty() {
        return Err(raw(format!(
            "model.safetensors has tensors that the student does not use: {}",
            unused.join(", ")
        )));
    }
    let mut laid: Vec<(&str, Vec<usize>, Vec<u8>)> = Vec::with_capacity(list.len());
    for ((name, _), raw_name) in list.iter().zip(&names) {
        if name == VOWELS {
            let mut vowels = vec![0u8; vocab * 4];
            for &id in &vowel_ids {
                vowels[id * 4..id * 4 + 4].copy_from_slice(&1f32.to_le_bytes());
            }
            laid.push((name, vec![vocab], vowels));
            continue;
        }
        let tensor = tensors
            .iter()
            .find(|t| t.name == *raw_name)
            .ok_or_else(|| raw(format!("model.safetensors has no tensor \"{raw_name}\"")))?;
        let (shape, bytes) = if TABLES.iter().any(|table| name.ends_with(table)) {
            (tensor.shape.clone(), tensor.bytes.to_vec())
        } else {
            tensor.engine_layout()
        };
        laid.push((name, shape, bytes));
    }
    let entries: Vec<String> = laid
        .iter()
        .map(|(name, shape, _)| {
            let dims: Vec<String> = shape.iter().map(usize::to_string).collect();
            format!("[\"{name}\", [{}], \"f32\"]", dims.join(", "))
        })
        .collect();
    let student = json_text(settings);
    let pieces = pieces
        .map(|pieces| format!(", \"{VOCABULARY}\": {}", Value::from(pieces)))
        .unwrap_or_default();
    let header = format!(
        "{{\"kind\": \"{KIND}\", \"config\": {{\"vocab\": {vocab}, \"voices\": {voices}, \"channels\": {channels}, \"head_blocks\": {head_blocks}}}, \"student_config\": {student}{pieces}, \"tensors\": [{}]}}",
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

/// `value` as JSON: no spaces, the keys in the order of the alphabet, and 600 for 600.0. The hash of a released voice has
/// these bytes, so they never change.
fn json_text(value: &Value) -> String {
    match value {
        Value::Null | Value::Bool(_) | Value::String(_) => value.to_string(),
        Value::Number(n) => n.as_f64().map_or_else(|| n.to_string(), |n| n.to_string()),
        Value::Array(items) => {
            let items: Vec<_> = items.iter().map(json_text).collect();
            format!("[{}]", items.join(","))
        }
        Value::Object(fields) => {
            let field = |(key, item): (&String, &Value)| {
                format!("{}:{}", Value::from(key.as_str()), json_text(item))
            };
            let fields: Vec<_> = fields.iter().map(field).collect();
            format!("{{{}}}", fields.join(","))
        }
    }
}

/// `student_config` of a model that fits the engine, for tests.
#[cfg(any(test, feature = "test-support"))]
#[doc(hidden)]
pub(crate) const STUDENT_CONFIG: &str = r#"{"acoustic_layers": 5, "aperiodic_bias": -3.0,
    "breath_noise": true, "channels": 192, "context": false, "dropout": 0.1,
    "duration_labels": "own-sound", "durations": "flow", "encoder_layers": 4, "energy_mean": -4.0, "energy_scale": 2.0, "f0_max": 600.0, "f0_min": 50.0,
    "feedforward": 640, "g2p": "aula-en", "harmonic_limit": 0.1042, "head": "convnext-src", "head_blocks": 8,
    "head_channels": 256, "head_fft": 600, "head_inner": 768, "head_kernel": 7, "heads": 4,
    "hop": 300, "kernel": 7, "max_frames": 6000, "max_tokens": 512, "n_fft": 1200, "n_mels": 80,
    "pitch_reference_hz": 200.0, "predictor_channels": 128, "prosody": "flow", "prosody_layers": 2,
    "sample_rate": 24000, "source_aperiodic": true, "source_fade": 1.0, "source_phase": "seeded",
    "speakers": ["UK_George"], "unvoiced_noise": 4000.0, "vocab_size": 178,
    "voiced_vowels": false}"#;

/// The vocabulary of the language model of [`synthetic_weight_file_with`].
#[cfg(any(test, feature = "test-support"))]
const SYNTHETIC_VOCABULARY: &str = "[UNK]\n[CLS]\n[SEP]\n.\n-\n'\nthe\ncat\n##s\nun\n##able\ncafe";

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
pub(crate) fn synthetic_weight_file_with(
    settings: &str,
    edit: impl Fn(&mut String, &mut Vec<usize>),
) -> Vec<u8> {
    synthetic_weight_file_of(settings, 128, edit)
}

/// [`synthetic_weight_file_with`] and a language model whose table has rows of `width` numbers.
#[cfg(any(test, feature = "test-support"))]
pub(crate) fn synthetic_weight_file_of(
    settings: &str,
    width: usize,
    edit: impl Fn(&mut String, &mut Vec<usize>),
) -> Vec<u8> {
    let (vocab, voices) = (178, 2);
    let mut s: u32 = 2;
    let mut next = move || {
        s = s.wrapping_mul(1_664_525).wrapping_add(1_013_904_223);
        s as f64 / 4_294_967_296.0 - 0.5
    };
    let settings_json: Value = serde_json::from_str(settings).unwrap();
    let rate = SampleRate::of(&settings_json).unwrap();
    let levels = match rate {
        SampleRate::Khz24 => 35,
        SampleRate::Khz48 => 43,
    };
    let parts = Parts::of(&settings_json, levels).unwrap();
    let table = Table { pieces: SYNTHETIC_VOCABULARY.lines().count(), width };
    let tensors = tensor_list(vocab, voices, 8, parts, rate, table);
    let mut declared = tensors.clone();
    for (name, shape) in &mut declared {
        edit(name, shape);
    }
    let list: Vec<String> =
        declared.iter().map(|(n, s)| format!("[\"{n}\",{s:?},\"f32\"]").replace(' ', "")).collect();
    let header = format!(
        "{{\"kind\":\"{KIND}\",\"config\":{{\"vocab\":{vocab},\"voices\":{voices},\"channels\":192,\"head_blocks\":8}},\"student_config\":{settings},\"vocabulary\":{},\"tensors\":[{}]}}",
        Value::from(SYNTHETIC_VOCABULARY),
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
            let v = if name == "model.duration_flow.mean" {
                5f64.ln() as f32
            } else if name == "model.duration_flow.scale" {
                8.0
            } else if name == "model.text_model.scale" {
                1.0
            } else {
                v
            };
            file.extend(v.to_le_bytes());
        }
        file.resize(file.len().div_ceil(16) * 16, 0);
    }
    file
}
