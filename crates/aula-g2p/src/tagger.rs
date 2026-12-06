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

struct Maxout {
    /// (WIDTH, PIECES, inputs)
    w: F32Slice,
    b: F32Slice,
    gain: F32Slice,
    bias: F32Slice,
    inputs: usize,
    /// `maxout_norm` of an all-zero input (padding rows on the first residual layer).
    zero_out: [f32; WIDTH],
    /// Weight matrix transposed to [inputs, WIDTH * PIECES] and packed for `aula_kernels::gemm`.
    packed: Vec<f32>,
}

/// The tagger's weights and spaCy's symbol table.
pub struct Tagger {
    /// Native float32 copy of `tagger.bin` (decoded once at load).
    weights: Vec<f32>,
    embed: Vec<F32Slice>,
    reduce: Maxout,
    layers: Vec<Maxout>,
    out_b: F32Slice,
    /// Tag score weights transposed to [WIDTH, LABELS] and packed for `aula_kernels::gemm`.
    packed_out: Vec<f32>,
    symbols: Symbols,
}

/// Transpose `[n, k]` (one output row per n) into `[k, n]`, then pack for `gemm`.
fn pack_from_nk(w_nk: &[f32], n: usize, k: usize) -> Vec<f32> {
    let mut kn = vec![0f32; k * n];
    for r in 0..n {
        for c in 0..k {
            kn[c * n + r] = w_nk[r * k + c];
        }
    }
    aula_kernels::pack(&kn, k, n)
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
            packed: Vec::new(),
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
        let pieces = WIDTH * PIECES;
        reduce.packed = pack_from_nk(
            reduce.w.slice(&weights, 0, pieces * reduce.inputs),
            pieces,
            reduce.inputs,
        );
        for layer in &mut layers {
            layer.packed = pack_from_nk(
                layer.w.slice(&weights, 0, pieces * layer.inputs),
                pieces,
                layer.inputs,
            );
        }
        let packed_out =
            pack_from_nk(out_w.slice(&weights, 0, LABELS.len() * WIDTH), LABELS.len(), WIDTH);
        Ok(Tagger { weights, embed, reduce, layers, out_b, packed_out, symbols })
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

    /// The tag of each token of one document.
    pub fn tag(&self, tokens: &[TagInput]) -> Vec<&'static str> {
        self.tag_documents(&[tokens]).pop().unwrap_or_default()
    }

    /// The tags of many independent documents in one matrix product on the shared `gemm`.
    /// Each document keeps its own pad, its own tags, and its own phoneme path. The result list
    /// has one tag list per document, in input order. An empty document yields an empty tag list.
    pub fn tag_documents(&self, documents: &[&[TagInput<'_>]]) -> Vec<Vec<&'static str>> {
        if documents.is_empty() {
            return Vec::new();
        }
        let w = self.weights.as_slice();
        let pieces = WIDTH * PIECES;
        let mut out: Vec<Vec<&'static str>> = documents
            .iter()
            .map(|doc| Vec::with_capacity(doc.len()))
            .collect();

        // Empty documents need no float work; they keep an empty tag list.
        let active: Vec<usize> =
            documents.iter().enumerate().filter(|(_, d)| !d.is_empty()).map(|(i, _)| i).collect();
        if active.is_empty() {
            return out;
        }

        // One working buffer per active document: padded length = n + 2 * PAD.
        let mut xs: Vec<Vec<f32>> = active
            .iter()
            .map(|&i| vec![0f32; (documents[i].len() + 2 * PAD) * WIDTH])
            .collect();

        // --- Reduce maxout: one gemm over every real token across documents. ---
        let token_rows: usize = active.iter().map(|&i| documents[i].len()).sum();
        let reduce_k = self.reduce.inputs;
        let mut reduce_x = vec![0f32; token_rows * reduce_k];
        let mut reduce_y = vec![0f32; token_rows * pieces];
        let mut row = 0usize;
        for &di in &active {
            for token in documents[di] {
                let features = self.features(token);
                let dest = &mut reduce_x[row * reduce_k..(row + 1) * reduce_k];
                for (column, &key) in features.iter().enumerate() {
                    let rows = ROWS[column];
                    let part = &mut dest[column * WIDTH..(column + 1) * WIDTH];
                    part.fill(0.0);
                    for h in murmur3_128_u64(key, SEEDS[column]) {
                        let erow = (h as usize) % rows;
                        let values = self.embed[column].slice(w, erow * WIDTH, WIDTH);
                        for (p, &v) in part.iter_mut().zip(values) {
                            *p += v;
                        }
                    }
                }
                row += 1;
            }
        }
        aula_kernels::gemm(
            &reduce_x,
            token_rows,
            reduce_k,
            &self.reduce.packed,
            pieces,
            &[reduce_k],
            Some(self.reduce.b.slice(w, 0, pieces)),
            false,
            &mut reduce_y,
        );
        row = 0;
        for (ai, &di) in active.iter().enumerate() {
            let n = documents[di].len();
            for i in 0..n {
                let pieces_row = &reduce_y[row * pieces..(row + 1) * pieces];
                let start = (PAD + i) * WIDTH;
                maxout_from_pieces(w, &self.reduce, pieces_row, &mut xs[ai][start..start + WIDTH]);
                row += 1;
            }
        }

        // --- Residual layers: layer 0 uses live windows; layers 1..3 use every padded row. ---
        for (layer_i, layer) in self.layers.iter().enumerate() {
            let layer_k = layer.inputs;
            // Count rows that enter the product.
            let mut gemm_rows = 0usize;
            for &di in &active {
                let n = documents[di].len();
                let total = n + 2 * PAD;
                if layer_i == 0 {
                    let first = PAD.saturating_sub(1);
                    let last = PAD + n;
                    gemm_rows += last.saturating_sub(first) + 1;
                } else {
                    gemm_rows += total;
                }
            }
            let mut layer_x = vec![0f32; gemm_rows * layer_k];
            let mut layer_y = vec![0f32; gemm_rows * pieces];
            let mut deltas: Vec<Vec<f32>> =
                active.iter().map(|&di| vec![0f32; (documents[di].len() + 2 * PAD) * WIDTH]).collect();

            row = 0;
            for (ai, &di) in active.iter().enumerate() {
                let n = documents[di].len();
                let total = n + 2 * PAD;
                let x = &xs[ai];
                let first = PAD.saturating_sub(1);
                let last = PAD + n;
                for i in 0..total {
                    if layer_i == 0 && (i < first || i > last) {
                        deltas[ai][i * WIDTH..(i + 1) * WIDTH].copy_from_slice(&layer.zero_out);
                        continue;
                    }
                    let win = &mut layer_x[row * layer_k..(row + 1) * layer_k];
                    if i > 0 {
                        win[..WIDTH].copy_from_slice(&x[(i - 1) * WIDTH..i * WIDTH]);
                    } else {
                        win[..WIDTH].fill(0.0);
                    }
                    win[WIDTH..2 * WIDTH].copy_from_slice(&x[i * WIDTH..(i + 1) * WIDTH]);
                    if i + 1 < total {
                        win[2 * WIDTH..].copy_from_slice(&x[(i + 1) * WIDTH..(i + 2) * WIDTH]);
                    } else {
                        win[2 * WIDTH..].fill(0.0);
                    }
                    row += 1;
                }
            }
            aula_kernels::gemm(
                &layer_x,
                gemm_rows,
                layer_k,
                &layer.packed,
                pieces,
                &[layer_k],
                Some(layer.b.slice(w, 0, pieces)),
                false,
                &mut layer_y,
            );
            row = 0;
            for (ai, &di) in active.iter().enumerate() {
                let n = documents[di].len();
                let total = n + 2 * PAD;
                let first = PAD.saturating_sub(1);
                let last = PAD + n;
                for i in 0..total {
                    if layer_i == 0 && (i < first || i > last) {
                        continue;
                    }
                    let pieces_row = &layer_y[row * pieces..(row + 1) * pieces];
                    maxout_from_pieces(
                        w,
                        layer,
                        pieces_row,
                        &mut deltas[ai][i * WIDTH..(i + 1) * WIDTH],
                    );
                    row += 1;
                }
                for (a, d) in xs[ai].iter_mut().zip(deltas[ai].iter()) {
                    *a += *d;
                }
            }
        }

        // --- Tag scores: one gemm over every real token. ---
        let mut score_x = vec![0f32; token_rows * WIDTH];
        let mut score_y = vec![0f32; token_rows * LABELS.len()];
        row = 0;
        for (ai, &di) in active.iter().enumerate() {
            let n = documents[di].len();
            for i in 0..n {
                let start = (PAD + i) * WIDTH;
                score_x[row * WIDTH..(row + 1) * WIDTH]
                    .copy_from_slice(&xs[ai][start..start + WIDTH]);
                row += 1;
            }
        }
        let out_bias: Vec<f32> = (0..LABELS.len()).map(|i| self.out_b.get(w, i)).collect();
        aula_kernels::gemm(
            &score_x,
            token_rows,
            WIDTH,
            &self.packed_out,
            LABELS.len(),
            &[WIDTH],
            Some(&out_bias),
            false,
            &mut score_y,
        );
        row = 0;
        for &di in &active {
            let n = documents[di].len();
            for _ in 0..n {
                let scores = &score_y[row * LABELS.len()..(row + 1) * LABELS.len()];
                let mut best = (f32::NEG_INFINITY, 0usize);
                for (label, &score) in scores.iter().enumerate() {
                    if score > best.0 {
                        best = (score, label);
                    }
                }
                out[di].push(LABELS[best.1]);
                row += 1;
            }
        }
        out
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
        [
            self.string_id(token.norm),
            prefix,
            self.string_id(suffix),
            self.string_id(&word_shape(token.text)),
            u64::from(token.whitespace),
            u64::from(pyunicode::is_space(token.text)),
        ]
    }
}

/// Max over the three pieces of one `gemm` output row, then the tagger layer norm.
fn maxout_from_pieces(w: &[f32], layer: &Maxout, pieces_row: &[f32], out: &mut [f32]) {
    let mut best = [0f32; WIDTH];
    for (o, slot) in best.iter_mut().enumerate() {
        let base = o * PIECES;
        let mut top = f32::NEG_INFINITY;
        for p in 0..PIECES {
            let value = pieces_row[base + p];
            if value > top {
                top = value;
            }
        }
        *slot = top;
    }
    layer_norm_into(w, layer, &best, out);
}

fn layer_norm_into(w: &[f32], layer: &Maxout, best: &[f32; WIDTH], out: &mut [f32]) {
    let mut mean = 0.0f32;
    for &v in best {
        mean += v;
    }
    mean /= WIDTH as f32;
    let mut var = 0.0f32;
    for &v in best {
        let d = v - mean;
        var += d * d;
    }
    var = var / WIDTH as f32 + 1e-8;
    let scale = 1.0 / var.sqrt();
    let gain = layer.gain.slice(w, 0, WIDTH);
    let lbias = layer.bias.slice(w, 0, WIDTH);
    for o in 0..WIDTH {
        out[o] = (best[o] - mean) * scale * gain[o] + lbias[o];
    }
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
    layer_norm_into(w, layer, &best, &mut out);
    layer.zero_out = out;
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

    /// Tags of 5000 gold words stay fixed (hash from the pre-speedup float64 build).
    #[test]
    fn gold_word_tags_match_baseline_hash() {
        let tagger = tagger();
        let words = gold_words(5000);
        assert_eq!(words.len(), 5000);
        let mut hash: u64 = 0;
        for w in &words {
            let tags = tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }]);
            assert_eq!(tags.len(), 1);
            for b in tags[0].bytes() {
                hash = hash.wrapping_mul(16_777_619).wrapping_add(u64::from(b));
            }
            hash = hash.wrapping_mul(16_777_619).wrapping_add(0xff);
        }
        assert_eq!(hash, 6_963_404_285_292_389_599);
    }

    /// A batch of documents yields the same tags as one `tag` call per document.
    #[test]
    fn tag_documents_match_one_tag_each() {
        let tagger = tagger();
        let words = gold_words(40);
        let docs: Vec<Vec<TagInput>> = vec![
            words[..1].iter().map(|w| TagInput { text: w, norm: w, whitespace: true }).collect(),
            words[..2].iter().map(|w| TagInput { text: w, norm: w, whitespace: true }).collect(),
            words[..3].iter().map(|w| TagInput { text: w, norm: w, whitespace: true }).collect(),
            words[..9].iter().map(|w| TagInput { text: w, norm: w, whitespace: true }).collect(),
            words[..40].iter().map(|w| TagInput { text: w, norm: w, whitespace: true }).collect(),
            Vec::new(),
        ];
        let refs: Vec<&[TagInput]> = docs.iter().map(|d| d.as_slice()).collect();
        let batched = tagger.tag_documents(&refs);
        for (doc, got) in docs.iter().zip(batched.iter()) {
            assert_eq!(got, &tagger.tag(doc));
        }
        // Many one-word documents in one call.
        let ones: Vec<[TagInput; 1]> = words
            .iter()
            .take(32)
            .map(|w| [TagInput { text: w, norm: w, whitespace: true }])
            .collect();
        let one_refs: Vec<&[TagInput]> = ones.iter().map(|d| d.as_slice()).collect();
        let many = tagger.tag_documents(&one_refs);
        for (doc, got) in ones.iter().zip(many.iter()) {
            assert_eq!(got, &tagger.tag(doc));
        }
    }

    /// Release timing of 2000 one-word documents (print for before/after in the PR).
    ///
    /// Before (float64 byte path): about 5.5–5.9 s for 2000 words on the cloud agent host.
    /// After (float32 native weights): under 4.5 s on the same host.
    #[test]
    fn tagger_timing_smoke() {
        let tagger = tagger();
        let words = gold_words(2000);
        for w in words.iter().take(20) {
            let _ = tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }]);
        }
        let start = std::time::Instant::now();
        for w in &words {
            let _ = tagger.tag(&[TagInput { text: w, norm: w, whitespace: true }]);
        }
        let ms = start.elapsed().as_secs_f64() * 1000.0;
        eprintln!("tagger_timing_smoke words={} time_ms={ms:.3}", words.len());
        // Loose bound so a slow CI host still passes; the example has the real before/after.
        assert!(ms < 60_000.0, "tagger too slow: {ms} ms");
    }
}
