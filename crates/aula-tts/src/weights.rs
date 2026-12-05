//! The weight file (format "AVW2", written by aula-narration's avw.ts):
//!
//! ```text
//! "AVW2"  u32 header length (little endian)  JSON header  zero bytes to a multiple of 16
//! tensor 0 (f32 or f16, little endian)  zero bytes to a multiple of 16
//! tensor 1 ...
//! ```
//!
//! The header is `{"kind": "student", "config": {"vocab", "voices", "channels", "head_blocks"},
//! "tensors": [[name, shape, dtype, layout], ...]}` with `dtype` `"f32"` or `"f16"` and `layout`
//! `"plain"`, `"packed"` or `"im2col"`. Linear weights that the engine multiplies are stored already
//! MLAS-packed (`packed`); the three convolutions are stored in im2col+packed order (`im2col`).
//! Each tensor starts on a 16-byte boundary. Packed and im2col tensors are always f32. Plain f32
//! tensors are copied once into the final buffer (the workspace forbids `unsafe`, so the engine
//! does not transmute the file bytes); f16 is decoded to float32. `Model::new` does not re-lay
//! the weights out.

use crate::Error;
use crate::json::{self, Value};
use crate::kernels::{im2col_len, packed_len};

/// The kind in the header of a weight file: the aula-voice student (a ConvNeXt head and an
/// inverse STFT, 300 samples a frame).
pub const KIND: &str = "student";

/// The magic of the current weight file.
pub const MAGIC: &[u8; 4] = b"AVW2";

/// The channels of the body.
pub const CHANNELS: usize = 192;
const FEEDFORWARD: usize = 640;
const PREDICTOR: usize = 128;
const HEAD: usize = 256;
const HEAD_INNER: usize = 768;
/// Three values for each of 601 bins: log magnitude, phase, aperiodic log magnitude.
const BINS3: usize = 1803;
const MAX_HEAD_BLOCKS: usize = 64;
const MAX_VOCAB: usize = 1 << 16;
const MAX_VOICES: usize = 1 << 12;

/// How a tensor is stored in the file.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Layout {
    /// Row-major values: `product(shape)` elements.
    Plain,
    /// MLAS `pack` of a linear weight whose logical shape is `[k, n]`.
    Packed,
    /// `im2col_weight` of a convolution whose logical shape is `[kernel, cin, cout]`.
    Im2col,
}

/// The tensors of a weight file, as float32 in the engine's run layout (already packed / im2col
/// where needed).
pub struct Weights {
    /// Token ids are below this.
    pub vocab: usize,
    /// Voice ids are below this.
    pub voices: usize,
    /// How many ConvNeXt blocks the head has.
    pub head_blocks: usize,
    tensors: Vec<Vec<f32>>,
}

impl Weights {
    /// The floats of tensor `i`.
    pub fn get(&self, i: usize) -> &[f32] {
        &self.tensors[i]
    }

    /// Borrowed views of `count` tensors from `start`.
    pub fn refs(&self, start: usize, count: usize) -> Vec<&[f32]> {
        self.tensors[start..start + count].iter().map(Vec::as_slice).collect()
    }

    /// Bytes held by the decoded tensors.
    pub fn memory_bytes(&self) -> usize {
        4 * self.tensors.iter().map(Vec::capacity).sum::<usize>()
    }
}

/// The names and logical shapes of the tensors of a model, in the order of the weight file.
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
            add(format!("{p}.depthwise.weight"), &[7, c]);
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
    stack(&mut add, "model.encoder", 4);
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
    stack(&mut add, "model.prosody_stack", 2);
    add(s("model.prosody_head.weight"), &[c, 3]);
    add(s("model.prosody_head.bias"), &[3]);
    add(s("model.prosody_projection.weight"), &[3, c]);
    add(s("model.prosody_projection.bias"), &[c]);
    stack(&mut add, "model.acoustic_stack", 5);
    add(s("model.head.embed.weight"), &[7, c + 3, HEAD]);
    add(s("model.head.embed.bias"), &[HEAD]);
    add(s("model.head.norm_in.weight"), &[HEAD]);
    add(s("model.head.norm_in.bias"), &[HEAD]);
    for b in 0..head_blocks {
        let p = format!("model.head.blocks.{b}");
        add(format!("{p}.depthwise.weight"), &[7, HEAD]);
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

/// The storage layout the engine expects for a tensor name with the given logical shape.
pub fn expected_layout(name: &str, shape: &[usize]) -> Layout {
    let _ = shape;
    if is_linear_packed(name) {
        Layout::Packed
    } else if is_im2col(name) {
        Layout::Im2col
    } else {
        Layout::Plain
    }
}

/// Linear weights that `Model::new` used to pack for `gemm`.
pub fn is_linear_packed(name: &str) -> bool {
    const SUFFIXES: &[&str] = &[
        "qkv.weight",
        "attention.out.weight",
        "expand.weight",
        "project.weight",
        "duration.out.weight",
        "frame_position.weight",
        "prosody_head.weight",
        "prosody_projection.weight",
        "head.out.weight",
        "source_in.weight",
    ];
    SUFFIXES.iter().any(|suffix| name.ends_with(suffix))
}

/// Convolution weights that `Model::new` used to lay out with `im2col_weight`.
pub fn is_im2col(name: &str) -> bool {
    name.ends_with("duration.conv1.weight")
        || name.ends_with("duration.conv2.weight")
        || name.ends_with("head.embed.weight")
}

/// How many f32 values a tensor occupies in the file for its layout.
pub fn stored_floats(layout: Layout, shape: &[usize]) -> Result<usize, Error> {
    match layout {
        Layout::Plain => Ok(shape.iter().product()),
        Layout::Packed => {
            if shape.len() != 2 {
                return Err(bad(format!("a packed tensor needs shape [k, n], got {shape:?}")));
            }
            Ok(packed_len(shape[0], shape[1]))
        }
        Layout::Im2col => {
            if shape.len() != 3 {
                return Err(bad(format!(
                    "an im2col tensor needs shape [kernel, cin, cout], got {shape:?}"
                )));
            }
            Ok(im2col_len(shape[0], shape[1], shape[2]))
        }
    }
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

fn parse_layout(value: Option<&Value>) -> Result<Layout, Error> {
    match value.and_then(Value::as_str) {
        Some("plain") => Ok(Layout::Plain),
        Some("packed") => Ok(Layout::Packed),
        Some("im2col") => Ok(Layout::Im2col),
        other => Err(bad(format!(
            "the layout is {other:?}, not \"plain\", \"packed\" or \"im2col\""
        ))),
    }
}

impl Weights {
    /// Reads and checks a weight file. `file` may be dropped after this returns: every tensor is
    /// copied into an owned buffer in the final (packed / im2col) layout.
    pub fn read(file: &[u8]) -> Result<Weights, Error> {
        if file.len() < 4 {
            return Err(Error::new("not an engine weight file (it is truncated before the magic)"));
        }
        if &file[..4] == b"AVW1" {
            return Err(Error::new(
                "weight file format \"AVW1\" is no longer supported; re-make aula-voice.avw \
                 (delete ~/.cache/aula/models/aula-voice/aula-voice.avw and run a command that narrates)",
            ));
        }
        if &file[..4] != MAGIC {
            return Err(Error::new(
                "not an engine weight file (it does not start with \"AVW2\")",
            ));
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
        let listed = header
            .get("tensors")
            .and_then(Value::as_array)
            .ok_or_else(|| bad("the header has no tensor list"))?;
        let expected = tensor_list(vocab, voices, head_blocks);
        if listed.len() != expected.len() {
            return Err(bad(format!("{} tensors; the model has {}", listed.len(), expected.len())));
        }
        let mut metas = Vec::with_capacity(expected.len());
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
            let layout = parse_layout(pair.get(3))?;
            let want = expected_layout(name, shape);
            if layout != want {
                return Err(bad(format!(
                    "the layout of \"{name}\" is {layout:?}; the engine needs {want:?}"
                )));
            }
            if layout != Layout::Plain && dtype != 4 {
                return Err(bad(format!(
                    "the tensor \"{name}\" is {layout:?} and must be \"f32\", not f16"
                )));
            }
            let floats = stored_floats(layout, shape)?;
            metas.push((name.clone(), dtype, floats));
        }
        let mut at = (8 + length).div_ceil(16) * 16;
        let mut tensors = Vec::with_capacity(metas.len());
        for (name, bytes_per, floats) in &metas {
            let bytes_len = floats * bytes_per;
            let bytes = file.get(at..at + bytes_len).ok_or_else(|| {
                bad(format!(
                    "the file is truncated in the tensor \"{name}\" ({} bytes)",
                    file.len()
                ))
            })?;
            if !at.is_multiple_of(16) {
                return Err(bad(format!("the tensor \"{name}\" is not aligned to 16 bytes")));
            }
            let values: Vec<f32> = if *bytes_per == 4 {
                bytes
                    .chunks_exact(4)
                    .map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]]))
                    .collect()
            } else {
                bytes.chunks_exact(2).map(|b| half(u16::from_le_bytes([b[0], b[1]]))).collect()
            };
            if values.iter().any(|v| !v.is_finite()) {
                return Err(bad(format!("the tensor \"{name}\" has a value that is not finite")));
            }
            tensors.push(values);
            at += bytes_len.div_ceil(16) * 16;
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

    #[test]
    fn avw1_is_refused() {
        let Err(err) = Weights::read(b"AVW1....") else {
            panic!("AVW1 must be refused");
        };
        assert!(err.message().contains("AVW1"), "{}", err.message());
        assert!(err.message().contains("no longer supported"), "{}", err.message());
    }
}
