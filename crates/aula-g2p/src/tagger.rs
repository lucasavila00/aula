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
//! The hot path uses float32 sums (thinc's numpy path). Tags and phonemes stay the same as the
//! earlier float64 build on the gold-word and misaki fixtures.

use aula_kernels::{GemmScratch, SumOrder, blocks, gemm, layer_norm_two_pass, pack};

use crate::pyunicode;

/// The longest document the work space holds with no further allocation.
pub const SCRATCH_TOKENS: usize = 4096;
/// The K block of a packed weight. This is the same length the duration model uses.
const PACKED_K: usize = 256;
/// The tagger uses the duration model's block-sum order. A test compares the tag strings
/// with the old four-sum dot. If a tag changes, this becomes [`SumOrder::Four`].
const ORDER: SumOrder = SumOrder::Block;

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

/// A prebuilt spaCy symbol table: symbols sorted lexicographically, each with its id (`symbols.bin`).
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

#[derive(Clone, Copy)]
struct F32Slice {
    offset: usize,
}

impl F32Slice {
    #[cfg(test)]
    #[inline]
    fn get(self, w: &[f32], i: usize) -> f32 {
        w[self.offset + i]
    }

    #[inline]
    fn slice(self, w: &[f32], start: usize, len: usize) -> &[f32] {
        &w[self.offset + start..self.offset + start + len]
    }
}

/// Little-endian float32 bytes to native floats, once at load.
/// The shared load is `aula_kernels::decode_f32_le`. Do not copy that loop back into this file.
fn decode_weights(bytes: &[u8]) -> Result<Vec<f32>, String> {
    aula_kernels::decode_f32_le(bytes)
        .map_err(|_| "tagger weights: byte length is not a multiple of 4".to_string())
}

/// One packed product: weight [k, n] in strips of 8, plus the bias.
struct Product {
    w: Vec<f32>,
    bias: Vec<f32>,
    k: usize,
    n: usize,
    blocks: Vec<usize>,
}

impl Product {
    fn empty() -> Self {
        Self { w: Vec::new(), bias: Vec::new(), k: 0, n: 0, blocks: Vec::new() }
    }

    /// `weight` is [n, k] (one row per output). This stores [k, n], packed once.
    fn from_rows(weight: &[f32], bias: &[f32], n: usize, k: usize) -> Self {
        let mut raw = vec![0.0f32; k * n];
        for o in 0..n {
            for kk in 0..k {
                raw[kk * n + o] = weight[o * k + kk];
            }
        }
        Self { w: pack(&raw, k, n), bias: bias.to_vec(), k, n, blocks: blocks(k, PACKED_K) }
    }
}

struct Maxout {
    /// (WIDTH, PIECES, inputs)
    w: F32Slice,
    b: F32Slice,
    gain: F32Slice,
    bias: F32Slice,
    inputs: usize,
    /// `maxout_norm` of an all-zero input (padding rows on the first residual layer).
    zero_out: [f32; WIDTH],
    product: Product,
}

/// Work space for one tagger. Size it once. One `tag` call does not allocate when the
/// document is at most `max_tokens` long.
pub struct TaggerScratch {
    gemm: GemmScratch,
    x: Vec<f32>,
    delta: Vec<f32>,
    reduce_in: Vec<f32>,
    windows: Vec<f32>,
    product: Vec<f32>,
    tags: Vec<&'static str>,
}

impl TaggerScratch {
    /// A work space for documents of at most `max_tokens` tokens.
    pub fn with_tokens(max_tokens: usize) -> Self {
        let total = max_tokens + 2 * PAD;
        let wide = WIDTH * PIECES;
        Self {
            gemm: GemmScratch::new(wide.div_ceil(aula_kernels::STRIP), 576),
            x: vec![0.0; total * WIDTH],
            delta: vec![0.0; total * WIDTH],
            reduce_in: vec![0.0; max_tokens * WIDTH * ROWS.len()],
            windows: vec![0.0; total * WIDTH * 3],
            product: vec![0.0; total * wide],
            tags: Vec::with_capacity(max_tokens),
        }
    }

    fn fit(&mut self, n: usize) {
        let total = n + 2 * PAD;
        let wide = WIDTH * PIECES;
        if self.x.len() < total * WIDTH {
            self.x.resize(total * WIDTH, 0.0);
            self.delta.resize(total * WIDTH, 0.0);
            self.windows.resize(total * WIDTH * 3, 0.0);
            self.product.resize(total * wide, 0.0);
            self.reduce_in.resize(n * WIDTH * ROWS.len(), 0.0);
        }
        if self.reduce_in.len() < n * WIDTH * ROWS.len() {
            self.reduce_in.resize(n * WIDTH * ROWS.len(), 0.0);
        }
        if self.tags.capacity() < n {
            self.tags.reserve(n);
        }
    }
}

/// The tagger's weights and spaCy's symbol table.
pub struct Tagger {
    /// Native float32 copy of `tagger.bin` (decoded once at load).
    weights: Vec<f32>,
    embed: Vec<F32Slice>,
    reduce: Maxout,
    layers: Vec<Maxout>,
    #[cfg(test)]
    out_w: F32Slice,
    #[cfg(test)]
    out_b: F32Slice,
    scores: Product,
    symbols: Symbols,
}

struct Reader {
    total_f32: usize,
    at_f32: usize,
}

impl Reader {
    fn take(&mut self, count: usize) -> Result<F32Slice, String> {
        let end = self.at_f32 + count;
        if end > self.total_f32 {
            return Err("tagger weights: the file is too short".into());
        }
        let slice = F32Slice { offset: self.at_f32 };
        self.at_f32 = end;
        Ok(slice)
    }
    fn maxout(&mut self, inputs: usize) -> Result<Maxout, String> {
        Ok(Maxout {
            w: self.take(WIDTH * PIECES * inputs)?,
            b: self.take(WIDTH * PIECES)?,
            gain: self.take(WIDTH)?,
            bias: self.take(WIDTH)?,
            inputs,
            zero_out: [0.0; WIDTH],
            product: Product::empty(),
        })
    }
}

impl Tagger {
    fn parse_layout(
        total_f32: usize,
    ) -> Result<(Vec<F32Slice>, Maxout, Vec<Maxout>, F32Slice, F32Slice), String> {
        let mut reader = Reader { total_f32, at_f32: 0 };
        let embed =
            ROWS.iter().map(|&rows| reader.take(rows * WIDTH)).collect::<Result<Vec<_>, _>>()?;
        let reduce = reader.maxout(WIDTH * ROWS.len())?;
        let layers =
            (0..LAYERS).map(|_| reader.maxout(WIDTH * 3)).collect::<Result<Vec<_>, _>>()?;
        let out_w = reader.take(LABELS.len() * WIDTH)?;
        let out_b = reader.take(LABELS.len())?;
        if reader.at_f32 != total_f32 {
            return Err("tagger weights: the file is too long".into());
        }
        Ok((embed, reduce, layers, out_w, out_b))
    }

    fn from_decoded(weights: Vec<f32>, symbols: Symbols) -> Result<Tagger, String> {
        let (embed, mut reduce, mut layers, out_w, out_b) = Self::parse_layout(weights.len())?;
        let zeros = [0f32; WIDTH * 6];
        let reduce_inputs = reduce.inputs;
        fill_zero_out(&weights, &mut reduce, &zeros[..reduce_inputs]);
        let win0 = [0f32; WIDTH * 3];
        for layer in &mut layers {
            fill_zero_out(&weights, layer, &win0);
        }
        pack_maxout(&weights, &mut reduce);
        for layer in &mut layers {
            pack_maxout(&weights, layer);
        }
        let score_w = out_w.slice(&weights, 0, LABELS.len() * WIDTH);
        let score_b = out_b.slice(&weights, 0, LABELS.len());
        let scores = Product::from_rows(score_w, score_b, LABELS.len(), WIDTH);
        Ok(Tagger {
            weights,
            embed,
            reduce,
            layers,
            #[cfg(test)]
            out_w,
            #[cfg(test)]
            out_b,
            scores,
            symbols,
        })
    }

    /// The tagger from `tagger.bin` (little-endian float32 weights, `tools/export_tagger.py`) and
    /// `symbols.txt` (spaCy's symbol table, one string per line).
    pub fn new(weights: &[u8], symbols: &str) -> Result<Tagger, String> {
        let symbols = symbols.lines().enumerate().map(|(i, s)| (s.to_string(), i as u64)).collect();
        Self::from_decoded(decode_weights(weights)?, Symbols::Owned(symbols))
    }

    /// The tagger from static little-endian float32 bytes (`tagger.bin`) and a zero-copy prebuilt
    /// `symbols.bin`. Weights are decoded to native floats once at load.
    pub fn from_static_symbols(
        weights: &'static [u8],
        symbols_bin: &'static [u8],
    ) -> Result<Tagger, String> {
        Self::from_decoded(
            decode_weights(weights)?,
            Symbols::Static(BinSymbols::from_bytes(symbols_bin)?),
        )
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

    /// The tag of each token of one document. The tags live in `scratch`.
    /// One call allocates nothing when `scratch` was sized for this document.
    pub fn tag<'a>(
        &'a self,
        tokens: &[TagInput],
        scratch: &'a mut TaggerScratch,
    ) -> &'a [&'static str] {
        if tokens.is_empty() {
            return &[];
        }
        let n = tokens.len();
        scratch.fit(n);
        let w = self.weights.as_slice();
        let total = n + 2 * PAD;
        let embed_k = WIDTH * ROWS.len();
        scratch.x[..total * WIDTH].fill(0.0);
        for (i, token) in tokens.iter().enumerate() {
            let row = &mut scratch.reduce_in[i * embed_k..(i + 1) * embed_k];
            self.embed_token(token, w, row);
        }
        let reduce_n = self.reduce.product.n;
        gemm_product(
            &self.reduce.product,
            &scratch.reduce_in[..n * embed_k],
            n,
            &mut scratch.product[..n * reduce_n],
            &mut scratch.gemm,
        );
        norm_maxout(
            w,
            &self.reduce,
            &scratch.product[..n * reduce_n],
            n,
            &mut scratch.x[PAD * WIDTH..(PAD + n) * WIDTH],
        );
        for (layer_i, layer) in self.layers.iter().enumerate() {
            let (from, count) = if layer_i == 0 {
                let first = PAD.saturating_sub(1);
                let last = PAD + n;
                for i in 0..first {
                    scratch.delta[i * WIDTH..(i + 1) * WIDTH].copy_from_slice(&layer.zero_out);
                }
                for i in (last + 1)..total {
                    scratch.delta[i * WIDTH..(i + 1) * WIDTH].copy_from_slice(&layer.zero_out);
                }
                (first, last + 1 - first)
            } else {
                (0, total)
            };
            let window_k = layer.inputs;
            fill_windows(
                &scratch.x[..total * WIDTH],
                total,
                from,
                count,
                &mut scratch.windows[..count * window_k],
            );
            let wide = layer.product.n;
            gemm_product(
                &layer.product,
                &scratch.windows[..count * window_k],
                count,
                &mut scratch.product[..count * wide],
                &mut scratch.gemm,
            );
            norm_maxout(
                w,
                layer,
                &scratch.product[..count * wide],
                count,
                &mut scratch.delta[from * WIDTH..(from + count) * WIDTH],
            );
            let floats = total * WIDTH;
            for (a, d) in scratch.x[..floats].iter_mut().zip(scratch.delta[..floats].iter()) {
                *a += *d;
            }
        }
        let score_n = self.scores.n;
        gemm_product(
            &self.scores,
            &scratch.x[PAD * WIDTH..(PAD + n) * WIDTH],
            n,
            &mut scratch.product[..n * score_n],
            &mut scratch.gemm,
        );
        scratch.tags.clear();
        for i in 0..n {
            let row = &scratch.product[i * score_n..(i + 1) * score_n];
            let mut best = 0usize;
            let mut top = f32::NEG_INFINITY;
            for (label, &score) in row.iter().enumerate() {
                if score > top {
                    top = score;
                    best = label;
                }
            }
            scratch.tags.push(LABELS[best]);
        }
        &scratch.tags
    }

    fn embed_token(&self, token: &TagInput, w: &[f32], row: &mut [f32]) {
        let features = self.features(token);
        for (column, &key) in features.iter().enumerate() {
            let rows = ROWS[column];
            let part = &mut row[column * WIDTH..(column + 1) * WIDTH];
            part.fill(0.0);
            for h in murmur3_128_u64(key, SEEDS[column]) {
                let at = (h as usize) % rows;
                let values = self.embed[column].slice(w, at * WIDTH, WIDTH);
                for (p, &v) in part.iter_mut().zip(values) {
                    *p += v;
                }
            }
        }
    }

    fn features(&self, token: &TagInput) -> [u64; 6] {
        let mut pref = [0u8; 4];
        let prefix = match token.text.chars().next() {
            Some(c) => {
                let s = c.encode_utf8(&mut pref);
                self.string_id(s)
            }
            None => self.string_id(""),
        };
        let mut suf = [0u8; 12];
        let mut suf_len = 0usize;
        let mut chars = [0u32; 3];
        let mut n_chars = 0usize;
        for c in token.text.chars() {
            if n_chars < 3 {
                chars[n_chars] = c as u32;
                n_chars += 1;
            } else {
                chars[0] = chars[1];
                chars[1] = chars[2];
                chars[2] = c as u32;
            }
        }
        for &code in chars[..n_chars].iter() {
            let c = char::from_u32(code).unwrap();
            suf_len += c.encode_utf8(&mut suf[suf_len..]).len();
        }
        let suffix = std::str::from_utf8(&suf[..suf_len]).unwrap();
        let mut shape_buf = [0u8; 400];
        let shape = shape_of(token.text, &mut shape_buf);
        [
            self.string_id(token.norm),
            prefix,
            self.string_id(suffix),
            self.string_id(shape),
            u64::from(token.whitespace),
            u64::from(pyunicode::is_space(token.text)),
        ]
    }
}

fn gemm_product(
    product: &Product,
    input: &[f32],
    rows: usize,
    y: &mut [f32],
    scratch: &mut GemmScratch,
) {
    gemm(
        input,
        rows,
        product.k,
        &product.w,
        product.n,
        &product.blocks,
        Some(&product.bias),
        false,
        y,
        ORDER,
        scratch,
    );
}

fn norm_maxout(w: &[f32], layer: &Maxout, product: &[f32], rows: usize, out: &mut [f32]) {
    let gain = layer.gain.slice(w, 0, WIDTH);
    let bias = layer.bias.slice(w, 0, WIDTH);
    let wide = layer.product.n;
    for r in 0..rows {
        let src = &product[r * wide..(r + 1) * wide];
        let mut best = [0.0f32; WIDTH];
        for (o, slot) in best.iter_mut().enumerate() {
            let base = o * PIECES;
            let mut top = f32::NEG_INFINITY;
            for p in 0..PIECES {
                let value = src[base + p];
                if value > top {
                    top = value;
                }
            }
            *slot = top;
        }
        layer_norm_two_pass(&best, gain, bias, &mut out[r * WIDTH..(r + 1) * WIDTH]);
    }
}

/// Windows of three rows, starting at `from`, into `windows` [count, WIDTH * 3].
fn fill_windows(x: &[f32], total: usize, from: usize, count: usize, windows: &mut [f32]) {
    let k = WIDTH * 3;
    for i in 0..count {
        let at = from + i;
        let window = &mut windows[i * k..(i + 1) * k];
        if at > 0 {
            window[..WIDTH].copy_from_slice(&x[(at - 1) * WIDTH..at * WIDTH]);
        } else {
            window[..WIDTH].fill(0.0);
        }
        window[WIDTH..2 * WIDTH].copy_from_slice(&x[at * WIDTH..(at + 1) * WIDTH]);
        if at + 1 < total {
            window[2 * WIDTH..].copy_from_slice(&x[(at + 1) * WIDTH..(at + 2) * WIDTH]);
        } else {
            window[2 * WIDTH..].fill(0.0);
        }
    }
}

fn pack_maxout(w: &[f32], layer: &mut Maxout) {
    let n = WIDTH * PIECES;
    let weight = layer.w.slice(w, 0, n * layer.inputs);
    let bias = layer.b.slice(w, 0, n);
    layer.product = Product::from_rows(weight, bias, n, layer.inputs);
}

/// spaCy's `word_shape` written into `buf`. The result borrows `buf`, or the static `"LONG"`.
fn shape_of<'a>(text: &str, buf: &'a mut [u8; 400]) -> &'a str {
    if text.chars().count() >= 100 {
        return "LONG";
    }
    let mut len = 0usize;
    let mut last: Option<char> = None;
    let mut seq = 0usize;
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
            len += shape_char.encode_utf8(&mut buf[len..]).len();
        }
    }
    std::str::from_utf8(&buf[..len]).unwrap()
}

fn fill_zero_out(w: &[f32], layer: &mut Maxout, zero_input: &[f32]) {
    debug_assert_eq!(zero_input.len(), layer.inputs);
    debug_assert!(zero_input.iter().all(|&x| x == 0.0));
    let mut best = [0f32; WIDTH];
    let bias = layer.b.slice(w, 0, WIDTH * PIECES);
    for (o, slot) in best.iter_mut().enumerate() {
        let base = o * PIECES;
        let mut top = f32::NEG_INFINITY;
        for p in 0..PIECES {
            // Zero input: the dot is 0, so only the piece bias remains.
            let value = bias[base + p];
            if value > top {
                top = value;
            }
        }
        *slot = top;
    }
    let mut out = [0f32; WIDTH];
    let gain = layer.gain.slice(w, 0, WIDTH);
    let lbias = layer.bias.slice(w, 0, WIDTH);
    layer_norm_two_pass(&best, gain, lbias, &mut out);
    layer.zero_out = out;
}

/// spaCy's `word_shape`: letters as `X`/`x`, digits as `d`, at most 4 of a kind in a row.
pub fn word_shape(text: &str) -> String {
    let mut buf = [0u8; 400];
    shape_of(text, &mut buf).to_string()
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

    fn gold_words(limit: usize) -> Vec<&'static str> {
        include_str!("../data/gb_gold.json")
            .lines()
            .filter_map(|line| {
                let line = line.trim().trim_end_matches(',');
                line.strip_prefix('"').and_then(|rest| rest.split('"').next())
            })
            .filter(|w| !w.is_empty() && w.chars().all(|c| c.is_ascii_alphabetic()))
            .take(limit)
            .collect()
    }

    fn tagger() -> Tagger {
        Tagger::new(include_bytes!("../data/tagger.bin"), include_str!("../data/symbols.txt"))
            .unwrap()
    }

    fn one(text: &str) -> TagInput<'_> {
        TagInput { text, norm: text, whitespace: true }
    }

    /// Tags of 5000 gold words stay fixed (hash from the pre-speedup float64 build).
    #[test]
    fn gold_word_tags_match_baseline_hash() {
        let tagger = tagger();
        let words = gold_words(5000);
        assert_eq!(words.len(), 5000);
        let mut scratch = TaggerScratch::with_tokens(8);
        let mut hash: u64 = 0;
        for w in &words {
            let tags = tagger.tag(&[one(w)], &mut scratch);
            assert_eq!(tags.len(), 1);
            for b in tags[0].bytes() {
                hash = hash.wrapping_mul(16_777_619).wrapping_add(u64::from(b));
            }
            hash = hash.wrapping_mul(16_777_619).wrapping_add(0xff);
        }
        assert_eq!(hash, 6_963_404_285_292_389_599);
    }

    /// Tag strings, not only the hash: every gold word, and documents of length 2, 3, 9, and 40.
    /// The scalar path is the old four-sum dot.
    #[test]
    fn gemm_tags_match_four_sum_dot() {
        let tagger = tagger();
        let words = gold_words(5000);
        let mut scratch = TaggerScratch::with_tokens(64);
        for w in &words {
            let got = tagger.tag(&[one(w)], &mut scratch).to_vec();
            let old = scalar_tags(&tagger, &[one(w)]);
            assert_eq!(got, old, "{w}");
        }
        for n in [2usize, 3, 9, 40] {
            let doc: Vec<TagInput> = words.iter().take(n).map(|w| one(w)).collect();
            let got = tagger.tag(&doc, &mut scratch).to_vec();
            let old = scalar_tags(&tagger, &doc);
            assert_eq!(got, old, "length {n}");
        }
    }

    /// The old four-sum dot, kept so the packed product can be checked tag by tag.
    fn scalar_tags(tagger: &Tagger, tokens: &[TagInput]) -> Vec<&'static str> {
        fn dot(a: &[f32], b: &[f32]) -> f32 {
            let mut s = [0.0f32; 4];
            let mut i = 0;
            while i + 4 <= a.len() {
                s[0] += a[i] * b[i];
                s[1] += a[i + 1] * b[i + 1];
                s[2] += a[i + 2] * b[i + 2];
                s[3] += a[i + 3] * b[i + 3];
                i += 4;
            }
            let mut sum = (s[0] + s[1]) + (s[2] + s[3]);
            while i < a.len() {
                sum += a[i] * b[i];
                i += 1;
            }
            sum
        }
        fn maxout(w: &[f32], layer: &Maxout, input: &[f32], out: &mut [f32]) {
            let inputs = layer.inputs;
            let weight = layer.w.slice(w, 0, WIDTH * PIECES * inputs);
            let bias = layer.b.slice(w, 0, WIDTH * PIECES);
            let mut best = [0.0f32; WIDTH];
            for (o, slot) in best.iter_mut().enumerate() {
                let base = o * PIECES;
                let mut top = f32::NEG_INFINITY;
                for p in 0..PIECES {
                    let row = (base + p) * inputs;
                    let value = dot(&weight[row..row + inputs], input) + bias[base + p];
                    if value > top {
                        top = value;
                    }
                }
                *slot = top;
            }
            let gain = layer.gain.slice(w, 0, WIDTH);
            let lbias = layer.bias.slice(w, 0, WIDTH);
            layer_norm_two_pass(&best, gain, lbias, out);
        }
        let w = tagger.weights.as_slice();
        let n = tokens.len();
        let total = n + 2 * PAD;
        let mut x = vec![0.0f32; total * WIDTH];
        let mut concat = [0.0f32; WIDTH * 6];
        for (i, token) in tokens.iter().enumerate() {
            tagger.embed_token(token, w, &mut concat);
            maxout(w, &tagger.reduce, &concat, &mut x[(PAD + i) * WIDTH..(PAD + i + 1) * WIDTH]);
        }
        let mut window = [0.0f32; WIDTH * 3];
        let mut delta = vec![0.0f32; total * WIDTH];
        for (layer_i, layer) in tagger.layers.iter().enumerate() {
            for i in 0..total {
                if layer_i == 0 {
                    let first = PAD.saturating_sub(1);
                    let last = PAD + n;
                    if i < first || i > last {
                        delta[i * WIDTH..(i + 1) * WIDTH].copy_from_slice(&layer.zero_out);
                        continue;
                    }
                }
                if i > 0 {
                    window[..WIDTH].copy_from_slice(&x[(i - 1) * WIDTH..i * WIDTH]);
                } else {
                    window[..WIDTH].fill(0.0);
                }
                window[WIDTH..2 * WIDTH].copy_from_slice(&x[i * WIDTH..(i + 1) * WIDTH]);
                if i + 1 < total {
                    window[2 * WIDTH..].copy_from_slice(&x[(i + 1) * WIDTH..(i + 2) * WIDTH]);
                } else {
                    window[2 * WIDTH..].fill(0.0);
                }
                maxout(w, layer, &window, &mut delta[i * WIDTH..(i + 1) * WIDTH]);
            }
            for (a, d) in x.iter_mut().zip(delta.iter()) {
                *a += *d;
            }
        }
        let mut tags = Vec::with_capacity(n);
        for i in 0..n {
            let row = &x[(PAD + i) * WIDTH..(PAD + i + 1) * WIDTH];
            let mut best = (f32::NEG_INFINITY, 0usize);
            for label in 0..LABELS.len() {
                let weights = tagger.out_w.slice(w, label * WIDTH, WIDTH);
                let score = dot(weights, row) + tagger.out_b.get(w, label);
                if score > best.0 {
                    best = (score, label);
                }
            }
            tags.push(LABELS[best.1]);
        }
        tags
    }

    /// Release timing of 2000 one-word documents (print for before/after in the PR).
    ///
    /// Before (float64 byte path): about 5.5–5.9 s for 2000 words on the cloud agent host.
    /// After (float32 native weights): under 4.5 s on the same host.
    #[test]
    fn tagger_timing_smoke() {
        let tagger = tagger();
        let words = gold_words(2000);
        let mut scratch = TaggerScratch::with_tokens(8);
        for w in words.iter().take(20) {
            let _ = tagger.tag(&[one(w)], &mut scratch);
        }
        let start = std::time::Instant::now();
        for w in &words {
            let _ = tagger.tag(&[one(w)], &mut scratch);
        }
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        eprintln!("tagger_timing_smoke words={} time_ms={ms:.3}", words.len());
        // Loose bound so a slow CI host still passes; the example has the real before/after.
        assert!(ms < 60_000.0, "tagger too slow: {ms} ms");
    }
}
