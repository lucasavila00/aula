//! The reader of a safetensors file (F32, F16, I8 and U8), and the layout of its tensors in the kernels.

use serde_json::{Map, Value};

/// The end of the name of the scales of an I8 tensor: `x.weight.scale` (F32) has one value for each output
/// channel of `x.weight`.
pub const SCALE: &str = ".scale";

/// The type of the values of a tensor.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Dtype {
    /// Float32.
    F32,
    /// IEEE 754 half floats.
    F16,
    /// int8 codes. Their scales are another tensor ([`SCALE`]).
    I8,
    /// Bytes.
    U8,
}

impl Dtype {
    /// The bytes of a value.
    fn size(self) -> usize {
        match self {
            Dtype::F32 => 4,
            Dtype::F16 => 2,
            Dtype::I8 | Dtype::U8 => 1,
        }
    }
}

/// A tensor of a file: its values are little-endian bytes in the layout of PyTorch.
pub struct Tensor<'a> {
    /// Its name.
    pub name: String,
    /// Its sizes.
    pub shape: Vec<usize>,
    /// The type of its values.
    pub dtype: Dtype,
    /// Its values.
    pub bytes: &'a [u8],
}

/// A file: the texts of its `__metadata__`, and its tensors in the order of their names.
pub struct File<'a> {
    /// The keys and the values of `__metadata__`.
    pub metadata: Map<String, Value>,
    /// The tensors.
    pub tensors: Vec<Tensor<'a>>,
}

/// The number of `value`, if it is a whole number of at most 32 bits.
pub fn count(value: &Value) -> Option<usize> {
    u32::try_from(value.as_u64()?).ok().map(|n| n as usize)
}

/// Reads and checks a safetensors file. The error is what is wrong, with no subject.
pub fn read(file: &[u8]) -> Result<File<'_>, String> {
    let length = file.get(..8).ok_or("is truncated in its header length")?;
    let length = u64::from_le_bytes(length.try_into().unwrap_or([0; 8])) as usize;
    let text = file.get(8..8usize.saturating_add(length)).ok_or("is truncated in its header")?;
    let header =
        serde_json::from_slice(text).map_err(|e| format!("has a header that is not JSON: {e}"))?;
    let Value::Object(entries) = header else {
        return Err("has a header that is not an object".into());
    };
    let data = &file[8 + length..];
    let mut metadata = Map::new();
    let mut tensors = Vec::with_capacity(entries.len());
    for (name, entry) in entries {
        if name == "__metadata__" {
            if let Value::Object(fields) = entry {
                metadata = fields;
            }
            continue;
        }
        let bad = || format!("has a tensor \"{name}\" that is not valid");
        let counts = |v: Option<&Value>| -> Option<Vec<usize>> {
            v?.as_array()?.iter().map(count).collect()
        };
        let dtype = match entry.get("dtype").and_then(Value::as_str).ok_or_else(bad)? {
            "F32" => Dtype::F32,
            "F16" => Dtype::F16,
            "I8" => Dtype::I8,
            "U8" => Dtype::U8,
            other => return Err(format!("has a tensor \"{name}\" of the type {other}")),
        };
        let shape = counts(entry.get("shape")).ok_or_else(bad)?;
        let offsets = counts(entry.get("data_offsets")).filter(|o| o.len() == 2).ok_or_else(bad)?;
        let (start, end) = (offsets[0], offsets[1]);
        let values: usize = shape.iter().product();
        if end < start || end - start != values * dtype.size() || end > data.len() {
            return Err(format!(
                "has data offsets of \"{name}\" that do not fit its shape or the file"
            ));
        }
        tensors.push(Tensor { name, shape, dtype, bytes: &data[start..end] });
    }
    Ok(File { metadata, tensors })
}

impl Tensor<'_> {
    /// The shape and the bytes of the tensor in the layout of the kernels: a linear weight
    /// [out, in] becomes [in, out], a convolution [out, in, kernel] becomes [kernel, in, out], and a
    /// depthwise convolution [channels, 1, kernel] becomes [kernel, channels]. Embeddings and
    /// vectors stay. The values move as bytes.
    pub fn engine_layout(&self) -> (Vec<usize>, Vec<u8>) {
        let (name, shape, bytes) = (&self.name, &self.shape, self.bytes);
        let size = self.dtype.size();
        let mut out = vec![0u8; bytes.len()];
        let mut put = |to: usize, from: usize| {
            out[to * size..(to + 1) * size].copy_from_slice(&bytes[from * size..(from + 1) * size])
        };
        let embedding = ["tokens.weight", "voices.weight", "places.weight"]
            .iter()
            .any(|table| name.ends_with(table));
        match shape[..] {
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
}
