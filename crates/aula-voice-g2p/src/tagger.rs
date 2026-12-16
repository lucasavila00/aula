//! The part-of-speech tagger of spaCy's `en_core_web_sm` 3.8.0 (the `tok2vec` and `tagger`
//! components) and of `pt_core_news_sm` 3.8.0 (the `tok2vec` and `morphologizer` components),
//! computed as thinc computes them. The two models have the same network:
//!
//! - six hash embeddings of each token (NORM, PREFIX, SUFFIX, SHAPE, SPACY, IS_SPACE): the
//!   attribute's string id goes through MurmurHash3 (x86, 128 bits) with the seeds 8 to 13, and
//!   the four 32-bit parts pick four rows of the table, which are summed;
//! - a maxout layer (3 pieces) with layer norm over the six embeddings;
//! - four residual layers, each a maxout with layer norm over the window of three tokens. The
//!   document has 4 rows of zeros at each end before these layers (thinc's `with_array(pad=4)`),
//!   so the first and last tokens see the padding rows as they change;
//! - a linear layer, and the label with the highest score. The labels and their number come from
//!   the labels file of the model (`tools/export_tagger.py`).
//!
//! The hot path uses float32 sums (thinc's numpy path). Tags and phonemes stay the same as the
//! earlier float64 build on the gold-word and misaki fixtures.

use std::alloc::Allocator;

use aula_kernels::{Arena, GemmScratch, SumOrder, blocks, gemm, layer_norm_two_pass, pack};

use crate::pyunicode;

/// The most tokens one work space holds. A longer input is an error.
pub const SCRATCH_TOKENS: usize = 4096;
/// The most documents one work space holds. A larger batch is an error.
pub const SCRATCH_DOCS: usize = 512;
/// The K block of a packed weight. This is the same length the duration model uses.
const PACKED_K: usize = 256;
/// The tagger uses the duration model's block-sum order. A test compares the tag strings
/// with the old four-sum dot. If a tag changes, this becomes [`SumOrder::Four`].
const ORDER: SumOrder = SumOrder::Block;

/// The tag of a label of the labels file: the value of its `POS` feature for a morphologizer
/// label (`Gender=Masc|Number=Sing|POS=NOUN` is `NOUN`), else the label (`NN`).
fn tag_of(label: &str) -> &str {
    label.split('|').find_map(|feature| feature.strip_prefix("POS=")).unwrap_or(label)
}

/// The tag of each output of the linear layer, from the labels file (one label on each line).
fn tags_of(labels: &'static str) -> Result<Vec<&'static str>, String> {
    let tags: Vec<&'static str> = labels.lines().map(tag_of).collect();
    if tags.is_empty() || tags.iter().any(|t| t.is_empty()) {
        return Err("tagger labels: the file has no labels, or an empty label".into());
    }
    Ok(tags)
}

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

/// Tags of one batch. Each document is a slice of `tags`, in input order.
pub struct DocTags<'a> {
    tags: &'a [&'static str],
    ends: &'a [usize],
}

impl<'a> DocTags<'a> {
    /// The number of documents.
    pub fn len(&self) -> usize {
        self.ends.len()
    }

    /// No documents.
    pub fn is_empty(&self) -> bool {
        self.ends.is_empty()
    }

    /// The tags of document `index`.
    pub fn get(&self, index: usize) -> &'a [&'static str] {
        let start = if index == 0 { 0 } else { self.ends[index - 1] };
        &self.tags[start..self.ends[index]]
    }
}

/// Work space for one tagger. Size it once. One `tag` or `tag_documents` call does not
/// allocate when the batch fits. A batch that does not fit is an error.
pub struct TaggerScratch {
    gemm: GemmScratch<Arena>,
    x: Vec<f32, Arena>,
    delta: Vec<f32, Arena>,
    /// Layer windows. The reduce rows and the score rows use this same buffer, before and after
    /// the layers. It is at least `(n + 8) * 288` floats, and also large enough for one reduce
    /// row of 576 floats per token.
    windows: Vec<f32, Arena>,
    product: Vec<f32, Arena>,
    tags: Vec<&'static str, Arena>,
    starts: Vec<usize, Arena>,
    ends: Vec<usize, Arena>,
    max_docs: usize,
    max_tokens: usize,
    padded: usize,
}

fn arena_f32(arena: &Arena, n: usize) -> Vec<f32, Arena> {
    let mut v = Vec::with_capacity_in(n, arena.clone());
    v.resize(n, 0.0);
    v
}

impl TaggerScratch {
    /// A work space of `tagger` for one document of at most `max_tokens` tokens.
    pub fn with_tokens(tagger: &Tagger, max_tokens: usize) -> Self {
        Self::with_limits(tagger, 1, max_tokens)
    }

    /// A work space of `tagger` for at most `max_docs` documents and `max_tokens` tokens in
    /// total. The bytes come from one block. A later call that does not fit is an error.
    pub fn with_limits(tagger: &Tagger, max_docs: usize, max_tokens: usize) -> Self {
        let max_docs = max_docs.max(1);
        let max_tokens = max_tokens.max(1);
        let padded = max_tokens + max_docs * 2 * PAD;
        // The product holds a maxout layer or the scores of the labels, the wider of the two.
        let wide = (WIDTH * PIECES).max(tagger.tags.len());
        let embed_k = WIDTH * ROWS.len();
        let strips = wide.div_ceil(aula_kernels::STRIP).max(1);
        // The layer window is (n + 8) * 288. A long document's reduce rows are wider than that,
        // so the one buffer is the larger of the two. The product is the layer size.
        let windows_len = (padded * WIDTH * 3).max(max_tokens * embed_k);
        let f32s = padded * WIDTH * 2 + windows_len + padded * wide;
        let gemm_v4 = strips * 4 * 4 * 2;
        let bytes = f32s * 4
            + gemm_v4 * std::mem::size_of::<aula_kernels::V4>()
            + 576 * 4 * 4
            + max_tokens * std::mem::size_of::<&str>()
            + max_docs * std::mem::size_of::<usize>() * 2
            + 16 * 1024;
        let arena = Arena::with_bytes(bytes);
        Self {
            gemm: GemmScratch::new_in(strips, 576, arena.clone()),
            x: arena_f32(&arena, padded * WIDTH),
            delta: arena_f32(&arena, padded * WIDTH),
            windows: arena_f32(&arena, windows_len),
            product: arena_f32(&arena, padded * wide),
            tags: Vec::with_capacity_in(max_tokens, arena.clone()),
            starts: Vec::with_capacity_in(max_docs, arena.clone()),
            ends: Vec::with_capacity_in(max_docs, arena),
            max_docs,
            max_tokens,
            padded,
        }
    }

    fn fit_batch(&self, n_docs: usize, n_tokens: usize, padded: usize, labels: usize) {
        let embed_k = WIDTH * ROWS.len();
        assert!(
            n_docs <= self.max_docs
                && n_tokens <= self.max_tokens
                && padded <= self.padded
                && self.windows.len() >= n_tokens * embed_k
                && self.windows.len() >= padded * WIDTH * 3
                && self.product.len() >= padded * WIDTH * PIECES
                && self.product.len() >= n_tokens * labels,
            "the tagger work space is too small for {n_docs} documents and {n_tokens} tokens"
        );
    }
}

/// The tagger's weights, its tags and spaCy's symbol table.
pub struct Tagger {
    /// The tag of each output of the linear layer.
    tags: Vec<&'static str>,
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
        n_labels: usize,
    ) -> Result<(Vec<F32Slice>, Maxout, Vec<Maxout>, F32Slice, F32Slice), String> {
        let mut reader = Reader { total_f32, at_f32: 0 };
        let embed =
            ROWS.iter().map(|&rows| reader.take(rows * WIDTH)).collect::<Result<Vec<_>, _>>()?;
        let reduce = reader.maxout(WIDTH * ROWS.len())?;
        let layers =
            (0..LAYERS).map(|_| reader.maxout(WIDTH * 3)).collect::<Result<Vec<_>, _>>()?;
        let out_w = reader.take(n_labels * WIDTH)?;
        let out_b = reader.take(n_labels)?;
        if reader.at_f32 != total_f32 {
            return Err("tagger weights: the file is too long".into());
        }
        Ok((embed, reduce, layers, out_w, out_b))
    }

    fn from_decoded(
        weights: Vec<f32>,
        symbols: Symbols,
        labels: &'static str,
    ) -> Result<Tagger, String> {
        let tags = tags_of(labels)?;
        let n_labels = tags.len();
        let (embed, mut reduce, mut layers, out_w, out_b) =
            Self::parse_layout(weights.len(), n_labels)?;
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
        let score_w = out_w.slice(&weights, 0, n_labels * WIDTH);
        let score_b = out_b.slice(&weights, 0, n_labels);
        let scores = Product::from_rows(score_w, score_b, n_labels, WIDTH);
        Ok(Tagger {
            tags,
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

    /// The tagger from its weights (little-endian float32, `tools/export_tagger.py`), `symbols.txt`
    /// (spaCy's symbol table, one string per line) and its labels file (one label per line).
    pub fn new(weights: &[u8], symbols: &str, labels: &'static str) -> Result<Tagger, String> {
        let symbols = symbols.lines().enumerate().map(|(i, s)| (s.to_string(), i as u64)).collect();
        Self::from_decoded(decode_weights(weights)?, Symbols::Owned(symbols), labels)
    }

    /// The tagger from static little-endian float32 bytes, a zero-copy prebuilt `symbols.bin`
    /// and its labels file. Weights are decoded to native floats once at load.
    pub fn from_static_symbols(
        weights: &'static [u8],
        symbols_bin: &'static [u8],
        labels: &'static str,
    ) -> Result<Tagger, String> {
        Self::from_decoded(
            decode_weights(weights)?,
            Symbols::Static(BinSymbols::from_bytes(symbols_bin)?),
            labels,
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
    /// A longer document is an error.
    pub fn tag<'a>(
        &'a self,
        tokens: &[TagInput],
        scratch: &'a mut TaggerScratch,
    ) -> &'a [&'static str] {
        if tokens.is_empty() {
            return &[];
        }
        let docs = [tokens];
        self.run(&docs, scratch);
        let n = scratch.ends[0];
        &scratch.tags[..n]
    }

    /// The tags of many independent documents, in one matrix product per layer.
    /// Each document keeps its own pad. The tags live in `scratch`.
    /// One call allocates nothing when `scratch` was sized for this batch.
    /// A larger batch is an error.
    pub fn tag_documents<'a>(
        &'a self,
        documents: &[&[TagInput<'_>]],
        scratch: &'a mut TaggerScratch,
    ) -> DocTags<'a> {
        self.run(documents, scratch);
        DocTags { tags: &scratch.tags, ends: &scratch.ends }
    }

    fn run(&self, documents: &[&[TagInput<'_>]], scratch: &mut TaggerScratch) {
        scratch.tags.clear();
        scratch.ends.clear();
        scratch.starts.clear();
        if documents.is_empty() {
            return;
        }
        let n_docs = documents.len();
        let n_tokens: usize = documents.iter().map(|d| d.len()).sum();
        let padded: usize =
            documents.iter().map(|d| if d.is_empty() { 0 } else { d.len() + 2 * PAD }).sum();
        scratch.fit_batch(n_docs, n_tokens, padded, self.tags.len());
        let w = self.weights.as_slice();
        let mut row = 0usize;
        for doc in documents {
            if doc.is_empty() {
                scratch.starts.push(usize::MAX);
                continue;
            }
            scratch.starts.push(row);
            let total = doc.len() + 2 * PAD;
            scratch.x[row * WIDTH..(row + total) * WIDTH].fill(0.0);
            row += total;
        }
        if n_tokens == 0 {
            scratch.ends.resize(n_docs, 0);
            return;
        }
        let embed_k = WIDTH * ROWS.len();
        let mut tok = 0usize;
        for doc in documents {
            for token in *doc {
                let dest = &mut scratch.windows[tok * embed_k..(tok + 1) * embed_k];
                self.embed_token(token, w, dest);
                tok += 1;
            }
        }
        let reduce_n = self.reduce.product.n;
        gemm_product(
            &self.reduce.product,
            &scratch.windows[..n_tokens * embed_k],
            n_tokens,
            &mut scratch.product[..n_tokens * reduce_n],
            &mut scratch.gemm,
        );
        tok = 0;
        for (di, doc) in documents.iter().enumerate() {
            if doc.is_empty() {
                continue;
            }
            let base = scratch.starts[di] + PAD;
            for i in 0..doc.len() {
                let src = &scratch.product[tok * reduce_n..(tok + 1) * reduce_n];
                let at = (base + i) * WIDTH;
                maxout_row(w, &self.reduce, src, &mut scratch.x[at..at + WIDTH]);
                tok += 1;
            }
        }
        for (layer_i, layer) in self.layers.iter().enumerate() {
            let window_k = layer.inputs;
            let wide = layer.product.n;
            let mut grow = 0usize;
            for (di, doc) in documents.iter().enumerate() {
                if doc.is_empty() {
                    continue;
                }
                let n = doc.len();
                let total = n + 2 * PAD;
                let base = scratch.starts[di];
                let (from, count) = if layer_i == 0 {
                    let first = PAD.saturating_sub(1);
                    let last = PAD + n;
                    (first, last + 1 - first)
                } else {
                    (0, total)
                };
                if layer_i == 0 {
                    for i in 0..from {
                        let at = (base + i) * WIDTH;
                        scratch.delta[at..at + WIDTH].copy_from_slice(&layer.zero_out);
                    }
                    for i in (from + count)..total {
                        let at = (base + i) * WIDTH;
                        scratch.delta[at..at + WIDTH].copy_from_slice(&layer.zero_out);
                    }
                }
                let x_from = base * WIDTH;
                let win_from = grow * window_k;
                fill_windows(
                    &scratch.x[x_from..x_from + total * WIDTH],
                    total,
                    from,
                    count,
                    &mut scratch.windows[win_from..win_from + count * window_k],
                );
                grow += count;
            }
            gemm_product(
                &layer.product,
                &scratch.windows[..grow * window_k],
                grow,
                &mut scratch.product[..grow * wide],
                &mut scratch.gemm,
            );
            let mut src_row = 0usize;
            for (di, doc) in documents.iter().enumerate() {
                if doc.is_empty() {
                    continue;
                }
                let n = doc.len();
                let total = n + 2 * PAD;
                let base = scratch.starts[di];
                let (from, count) = if layer_i == 0 {
                    let first = PAD.saturating_sub(1);
                    let last = PAD + n;
                    (first, last + 1 - first)
                } else {
                    (0, total)
                };
                for i in 0..count {
                    let src = &scratch.product[src_row * wide..(src_row + 1) * wide];
                    let at = (base + from + i) * WIDTH;
                    maxout_row(w, layer, src, &mut scratch.delta[at..at + WIDTH]);
                    src_row += 1;
                }
                for i in 0..total * WIDTH {
                    scratch.x[base * WIDTH + i] += scratch.delta[base * WIDTH + i];
                }
            }
        }
        tok = 0;
        for (di, doc) in documents.iter().enumerate() {
            if doc.is_empty() {
                continue;
            }
            let base = scratch.starts[di] + PAD;
            for i in 0..doc.len() {
                let at = (base + i) * WIDTH;
                let to = tok * WIDTH;
                for c in 0..WIDTH {
                    scratch.windows[to + c] = scratch.x[at + c];
                }
                tok += 1;
            }
        }
        let score_n = self.scores.n;
        gemm_product(
            &self.scores,
            &scratch.windows[..n_tokens * WIDTH],
            n_tokens,
            &mut scratch.product[..n_tokens * score_n],
            &mut scratch.gemm,
        );
        tok = 0;
        for doc in documents {
            for _ in 0..doc.len() {
                let row = &scratch.product[tok * score_n..(tok + 1) * score_n];
                let mut best = 0usize;
                let mut top = f32::NEG_INFINITY;
                for (label, &score) in row.iter().enumerate() {
                    if score > top {
                        top = score;
                        best = label;
                    }
                }
                scratch.tags.push(self.tags[best]);
                tok += 1;
            }
            scratch.ends.push(scratch.tags.len());
        }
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

fn gemm_product<A: Allocator>(
    product: &Product,
    input: &[f32],
    rows: usize,
    y: &mut [f32],
    scratch: &mut GemmScratch<A>,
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

fn maxout_row(w: &[f32], layer: &Maxout, pieces_row: &[f32], out: &mut [f32]) {
    let mut best = [0.0f32; WIDTH];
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
    let gain = layer.gain.slice(w, 0, WIDTH);
    let bias = layer.bias.slice(w, 0, WIDTH);
    layer_norm_two_pass(&best, gain, bias, out);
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
    let (chunks, tail) = data.as_chunks::<8>();
    for chunk in chunks {
        let mut k = u64::from_le_bytes(*chunk);
        k = k.wrapping_mul(M);
        k ^= k >> R;
        k = k.wrapping_mul(M);
        h ^= k;
        h = h.wrapping_mul(M);
    }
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
        Tagger::new(
            include_bytes!("../data/tagger.bin"),
            include_str!("../data/symbols.txt"),
            include_str!("../data/labels_en.txt"),
        )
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
        let mut scratch = TaggerScratch::with_tokens(&tagger, 8);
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

    /// A batch of documents yields the same tags as one `tag` call per document.
    #[test]
    fn tag_documents_match_one_tag_each() {
        let tagger = tagger();
        let words = gold_words(40);
        let mut scratch = TaggerScratch::with_limits(&tagger, 8, 64);
        let docs: Vec<Vec<TagInput>> = vec![
            words[..1].iter().map(|w| one(w)).collect(),
            words[..2].iter().map(|w| one(w)).collect(),
            words[..3].iter().map(|w| one(w)).collect(),
            words[..9].iter().map(|w| one(w)).collect(),
            words[..40].iter().map(|w| one(w)).collect(),
            Vec::new(),
        ];
        let refs: Vec<&[TagInput]> = docs.iter().map(|d| d.as_slice()).collect();
        let batched = tagger.tag_documents(&refs, &mut scratch);
        let got: Vec<Vec<&str>> = (0..batched.len()).map(|i| batched.get(i).to_vec()).collect();
        for (doc, want) in docs.iter().zip(got) {
            assert_eq!(want, tagger.tag(doc, &mut scratch));
        }
        let ones: Vec<[TagInput; 1]> = words.iter().take(32).map(|w| [one(w)]).collect();
        let one_refs: Vec<&[TagInput]> = ones.iter().map(|d| d.as_slice()).collect();
        let mut wide = TaggerScratch::with_limits(&tagger, 32, 32);
        let many = tagger.tag_documents(&one_refs, &mut wide);
        let got: Vec<Vec<&str>> = (0..many.len()).map(|i| many.get(i).to_vec()).collect();
        for (doc, want) in ones.iter().zip(got) {
            assert_eq!(want, tagger.tag(doc, &mut wide));
        }
    }

    /// Tag strings, not only the hash: every gold word, and documents of length 2, 3, 9, and 40.
    /// The scalar path is the old four-sum dot.
    #[test]
    fn gemm_tags_match_four_sum_dot() {
        let tagger = tagger();
        let words = gold_words(5000);
        let mut scratch = TaggerScratch::with_tokens(&tagger, 64);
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
            for label in 0..tagger.tags.len() {
                let weights = tagger.out_w.slice(w, label * WIDTH, WIDTH);
                let score = dot(weights, row) + tagger.out_b.get(w, label);
                if score > best.0 {
                    best = (score, label);
                }
            }
            tags.push(tagger.tags[best.1]);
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
        let mut scratch = TaggerScratch::with_tokens(&tagger, 8);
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
