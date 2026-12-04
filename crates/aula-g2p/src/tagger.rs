//! The part-of-speech tagger of spaCy's `en_core_web_sm` 3.8.0 (the `tok2vec` and `tagger`
//! components), computed as thinc computes them:
//!
//! - six hash embeddings of each token (NORM, PREFIX, SUFFIX, SHAPE, SPACY, IS_SPACE): the
//!   attribute's string id goes through MurmurHash3 (x86, 128 bits) with the seeds 8 to 13, and
//!   the four 32-bit parts pick four rows of the table, which are summed;
//! - a maxout layer (3 pieces) with layer norm over the six embeddings;
//! - four residual layers, each a maxout with layer norm over the window of three tokens. The
//!   document has 4 rows of zeros at each end before these layers (thinc's `with_array(pad=4)`),
//!   so the first and last tokens see the padding rows as they change;
//! - a linear layer, and the tag with the highest score.
//!
//! The sums are in f64; the scores differ from numpy's float32 only in the last bits.

use crate::pyunicode;

/// The tag names, in the order of the tagger's outputs.
pub const LABELS: [&str; 50] = [
    "$", "''", ",", "-LRB-", "-RRB-", ".", ":", "ADD", "AFX", "CC", "CD", "DT", "EX", "FW", "HYPH",
    "IN", "JJ", "JJR", "JJS", "LS", "MD", "NFP", "NN", "NNP", "NNPS", "NNS", "PDT", "POS", "PRP",
    "PRP$", "RB", "RBR", "RBS", "RP", "SYM", "TO", "UH", "VB", "VBD", "VBG", "VBN", "VBP", "VBZ",
    "WDT", "WP", "WP$", "WRB", "XX", "_SP", "``",
];

const WIDTH: usize = 96;
const PIECES: usize = 3;
const ROWS: [usize; 6] = [5000, 1000, 2500, 2500, 50, 50];
const SEEDS: [u32; 6] = [8, 9, 10, 11, 12, 13];
const PAD: usize = 4;
const LAYERS: usize = 4;

/// The token attributes the tagger reads.
pub struct TagInput<'a> {
    /// The token's text.
    pub text: &'a str,
    /// spaCy's `norm_`.
    pub norm: &'a str,
    /// Whether whitespace follows the token.
    pub whitespace: bool,
}

#[inline]
fn u32_le(b: &[u8], i: usize) -> usize {
    let p = i * 4;
    u32::from_le_bytes([b[p], b[p + 1], b[p + 2], b[p + 3]]) as usize
}

struct BinSymbols<'a> {
    n: usize,
    offs: &'a [u8],
    buf: &'a [u8],
}

impl<'a> BinSymbols<'a> {
    fn from_bytes(b: &'a [u8]) -> Result<Self, String> {
        if b.len() < 4 {
            return Err("symbols bin: truncated header".into());
        }
        let n = u32_le(b, 0);
        let offs_end = 4 + (n + 1) * 4;
        if b.len() < offs_end {
            return Err("symbols bin: truncated offsets".into());
        }
        Ok(Self { n, offs: &b[4..offs_end], buf: &b[offs_end..] })
    }

    fn get(&self, text: &str) -> Option<u64> {
        let kb = text.as_bytes();
        let (mut lo, mut hi) = (0usize, self.n);
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let s = u32_le(self.offs, mid);
            let e = u32_le(self.offs, mid + 1);
            let k = &self.buf[s + 4..e];
            match k.cmp(kb) {
                std::cmp::Ordering::Less => lo = mid + 1,
                std::cmp::Ordering::Greater => hi = mid,
                std::cmp::Ordering::Equal => return Some(u32_le(&self.buf[s..], 0) as u64),
            }
        }
        None
    }
}

enum Symbols {
    Owned(std::collections::HashMap<String, u64>),
    Static(BinSymbols<'static>),
}

struct Maxout {
    /// (WIDTH, PIECES, inputs)
    w: Vec<f32>,
    b: Vec<f32>,
    gain: Vec<f32>,
    bias: Vec<f32>,
    inputs: usize,
}

/// The tagger's weights and spaCy's symbol table.
pub struct Tagger {
    embed: Vec<Vec<f32>>,
    reduce: Maxout,
    layers: Vec<Maxout>,
    out_w: Vec<f32>,
    out_b: Vec<f32>,
    symbols: Symbols,
}

struct Reader<'a> {
    bytes: &'a [u8],
    at: usize,
}

impl Reader<'_> {
    fn take(&mut self, count: usize) -> Result<Vec<f32>, String> {
        let end = self.at + count * 4;
        let slice = self.bytes.get(self.at..end).ok_or("tagger weights: the file is too short")?;
        self.at = end;
        Ok(slice.chunks_exact(4).map(|b| f32::from_le_bytes([b[0], b[1], b[2], b[3]])).collect())
    }
    fn maxout(&mut self, inputs: usize) -> Result<Maxout, String> {
        Ok(Maxout {
            w: self.take(WIDTH * PIECES * inputs)?,
            b: self.take(WIDTH * PIECES)?,
            gain: self.take(WIDTH)?,
            bias: self.take(WIDTH)?,
            inputs,
        })
    }
}

impl Tagger {
    /// The tagger from `tagger.bin` (little-endian float32 weights, `tools/export_tagger.py`) and
    /// `symbols.txt` (spaCy's symbol table, one string per line).
    pub fn new(weights: &[u8], symbols: &str) -> Result<Tagger, String> {
        let mut reader = Reader { bytes: weights, at: 0 };
        let embed =
            ROWS.iter().map(|&rows| reader.take(rows * WIDTH)).collect::<Result<Vec<_>, _>>()?;
        let reduce = reader.maxout(WIDTH * ROWS.len())?;
        let layers =
            (0..LAYERS).map(|_| reader.maxout(WIDTH * 3)).collect::<Result<Vec<_>, _>>()?;
        let out_w = reader.take(LABELS.len() * WIDTH)?;
        let out_b = reader.take(LABELS.len())?;
        if reader.at != weights.len() {
            return Err("tagger weights: the file is too long".into());
        }
        let symbols = symbols.lines().enumerate().map(|(i, s)| (s.to_string(), i as u64)).collect();
        Ok(Tagger { embed, reduce, layers, out_w, out_b, symbols: Symbols::Owned(symbols) })
    }

    /// The tagger from `tagger.bin` and a zero-copy prebuilt `symbols.bin`.
    pub fn from_static_symbols(
        weights: &[u8],
        symbols_bin: &'static [u8],
    ) -> Result<Tagger, String> {
        let mut reader = Reader { bytes: weights, at: 0 };
        let embed =
            ROWS.iter().map(|&rows| reader.take(rows * WIDTH)).collect::<Result<Vec<_>, _>>()?;
        let reduce = reader.maxout(WIDTH * ROWS.len())?;
        let layers =
            (0..LAYERS).map(|_| reader.maxout(WIDTH * 3)).collect::<Result<Vec<_>, _>>()?;
        let out_w = reader.take(LABELS.len() * WIDTH)?;
        let out_b = reader.take(LABELS.len())?;
        if reader.at != weights.len() {
            return Err("tagger weights: the file is too long".into());
        }
        let symbols = Symbols::Static(BinSymbols::from_bytes(symbols_bin)?);
        Ok(Tagger { embed, reduce, layers, out_w, out_b, symbols })
    }

    /// spaCy's id of a string: its symbol id, or its 64-bit MurmurHash2 (seed 1).
    pub fn string_id(&self, text: &str) -> u64 {
        let found = match &self.symbols {
            Symbols::Owned(map) => map.get(text).copied(),
            Symbols::Static(bin) => bin.get(text),
        };
        if let Some(id) = found {
            return id;
        }
        murmur64a(text.as_bytes(), 1)
    }

    /// The tag of each token of one document.
    pub fn tag(&self, tokens: &[TagInput]) -> Vec<&'static str> {
        if tokens.is_empty() {
            return Vec::new();
        }
        let n = tokens.len();
        let mut x = vec![0f32; (n + 2 * PAD) * WIDTH];
        let mut concat = vec![0f32; WIDTH * ROWS.len()];
        for (i, token) in tokens.iter().enumerate() {
            let features = self.features(token);
            for (column, &key) in features.iter().enumerate() {
                let rows = ROWS[column];
                let part = &mut concat[column * WIDTH..(column + 1) * WIDTH];
                part.fill(0.0);
                for h in murmur3_128_u64(key, SEEDS[column]) {
                    let row = (h as usize) % rows;
                    let values = &self.embed[column][row * WIDTH..(row + 1) * WIDTH];
                    for (p, v) in part.iter_mut().zip(values) {
                        *p += *v;
                    }
                }
            }
            let start = (PAD + i) * WIDTH;
            maxout_norm(&self.reduce, &concat, &mut x[start..start + WIDTH]);
        }
        let total = n + 2 * PAD;
        let mut window = vec![0f32; WIDTH * 3];
        let mut delta = vec![0f32; total * WIDTH];
        for layer in &self.layers {
            for i in 0..total {
                window.fill(0.0);
                if i > 0 {
                    window[..WIDTH].copy_from_slice(&x[(i - 1) * WIDTH..i * WIDTH]);
                }
                window[WIDTH..2 * WIDTH].copy_from_slice(&x[i * WIDTH..(i + 1) * WIDTH]);
                if i + 1 < total {
                    window[2 * WIDTH..].copy_from_slice(&x[(i + 1) * WIDTH..(i + 2) * WIDTH]);
                }
                maxout_norm(layer, &window, &mut delta[i * WIDTH..(i + 1) * WIDTH]);
            }
            for (a, d) in x.iter_mut().zip(&delta) {
                *a += *d;
            }
        }
        (0..n)
            .map(|i| {
                let row = &x[(PAD + i) * WIDTH..(PAD + i + 1) * WIDTH];
                let mut best = (f64::NEG_INFINITY, 0);
                for (label, weights) in self.out_w.chunks_exact(WIDTH).enumerate() {
                    let score = dot(weights, row) + f64::from(self.out_b[label]);
                    if score > best.0 {
                        best = (score, label);
                    }
                }
                LABELS[best.1]
            })
            .collect()
    }

    fn features(&self, token: &TagInput) -> [u64; 6] {
        let chars: Vec<char> = token.text.chars().collect();
        let prefix: String = chars.iter().take(1).collect();
        let suffix: String = chars[chars.len().saturating_sub(3)..].iter().collect();
        [
            self.string_id(token.norm),
            self.string_id(&prefix),
            self.string_id(&suffix),
            self.string_id(&word_shape(token.text)),
            u64::from(token.whitespace),
            u64::from(pyunicode::is_space(token.text)),
        ]
    }
}

fn dot(a: &[f32], b: &[f32]) -> f64 {
    a.iter().zip(b).map(|(x, y)| f64::from(*x) * f64::from(*y)).sum()
}

fn maxout_norm(layer: &Maxout, input: &[f32], out: &mut [f32]) {
    let mut best = [0f64; WIDTH];
    for (o, slot) in best.iter_mut().enumerate() {
        let mut top = f64::NEG_INFINITY;
        for p in 0..PIECES {
            let row = (o * PIECES + p) * layer.inputs;
            let value =
                dot(&layer.w[row..row + layer.inputs], input) + f64::from(layer.b[o * PIECES + p]);
            top = top.max(value);
        }
        *slot = top;
    }
    let mean = best.iter().sum::<f64>() / WIDTH as f64;
    let var = best.iter().map(|v| (v - mean) * (v - mean)).sum::<f64>() / WIDTH as f64 + 1e-8;
    let scale = 1.0 / var.sqrt();
    for o in 0..WIDTH {
        out[o] =
            ((best[o] - mean) * scale * f64::from(layer.gain[o]) + f64::from(layer.bias[o])) as f32;
    }
}

/// spaCy's `word_shape`: letters as `X`/`x`, digits as `d`, at most 4 of a kind in a row.
pub fn word_shape(text: &str) -> String {
    if text.chars().count() >= 100 {
        return "LONG".into();
    }
    let mut shape = String::new();
    let mut last: Option<char> = None;
    let mut seq = 0;
    for c in text.chars() {
        let shape_char = if pyunicode::char_is_alpha(c) {
            if pyunicode::char_is_upper(c) { 'X' } else { 'x' }
        } else if pyunicode::char_is_digit(c) {
            'd'
        } else {
            c
        };
        if Some(shape_char) == last {
            seq += 1;
        } else {
            seq = 0;
            last = Some(shape_char);
        }
        if seq < 4 {
            shape.push(shape_char);
        }
    }
    shape
}

/// MurmurHash64A, as spaCy's `hash_string` (seed 1).
pub fn murmur64a(data: &[u8], seed: u64) -> u64 {
    const M: u64 = 0xc6a4_a793_5bd1_e995;
    const R: u32 = 47;
    let mut h = seed ^ (data.len() as u64).wrapping_mul(M);
    let mut chunks = data.chunks_exact(8);
    for chunk in &mut chunks {
        let mut k = u64::from_le_bytes([
            chunk[0], chunk[1], chunk[2], chunk[3], chunk[4], chunk[5], chunk[6], chunk[7],
        ]);
        k = k.wrapping_mul(M);
        k ^= k >> R;
        k = k.wrapping_mul(M);
        h ^= k;
        h = h.wrapping_mul(M);
    }
    let tail = chunks.remainder();
    if !tail.is_empty() {
        for (i, &b) in tail.iter().enumerate().rev() {
            h ^= u64::from(b) << (8 * i);
        }
        h = h.wrapping_mul(M);
    }
    h ^= h >> R;
    h = h.wrapping_mul(M);
    h ^= h >> R;
    h
}

/// thinc's `MurmurHash3_x86_128_uint64`: four 32-bit hashes of one 64-bit key.
pub fn murmur3_128_u64(value: u64, seed: u32) -> [u32; 4] {
    fn fmix(mut k: u64) -> u64 {
        k ^= k >> 33;
        k = k.wrapping_mul(0xff51_afd7_ed55_8ccd);
        k ^= k >> 33;
        k = k.wrapping_mul(0xc4ce_b9fe_1a85_ec53);
        k ^= k >> 33;
        k
    }
    let mut h1 = value.wrapping_mul(0x87c3_7b91_1142_53d5);
    h1 = h1.rotate_left(31);
    h1 = h1.wrapping_mul(0x4cf5_ad43_2745_937f);
    h1 ^= u64::from(seed);
    h1 ^= 8;
    let mut h2 = u64::from(seed) ^ 8;
    h1 = h1.wrapping_add(h2);
    h2 = h2.wrapping_add(h1);
    h1 = fmix(h1);
    h2 = fmix(h2);
    h1 = h1.wrapping_add(h2);
    h2 = h2.wrapping_add(h1);
    [h1 as u32, (h1 >> 32) as u32, h2 as u32, (h2 >> 32) as u32]
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes() {
        assert_eq!(murmur64a(b"hello", 1), 5_983_625_672_228_268_878);
        assert_eq!(word_shape("Hello"), "Xxxxx");
        assert_eq!(word_shape("A."), "X.");
    }
}
