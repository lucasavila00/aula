//! spaCy's tokenizer (spaCy 3.8, with the data of `pt_core_news_sm` 3.8.0 or `es_core_news_sm` 3.8.0), as `nlp.tokenizer(text)` runs it.
//!
//! The steps of `spacy/tokenizer.pyx`:
//!
//! 1. Split the text at whitespace. A single `' '` after a token is that token's trailing space;
//!    other whitespace runs are tokens.
//! 2. Each piece is a special case (a rule of the tokenizer exceptions), or it loses its prefixes
//!    and suffixes one by one (`_split_affixes`), and the rest is a special case, a URL, or is split
//!    at its infixes.
//! 3. Special cases that span more than one token (for example `:)` after the split of `(:)`) are
//!    found again in the token sequence and replace their tokens (`_apply_special_cases`).
//!
//! The data (`data/spacy_<code>.json`, written by `tools/export_spacy.py`) has the patterns in
//! Python's syntax: `build.rs` converts what Python's `re` and fancy-regex read differently
//! (`$`, `\S`, `\w`) into the binary table (`spacy_<code>.bin`). A token's norm is the special
//! case's norm, or the `lexeme_norm` table's, or `BASE_NORMS`', or Python's `str.lower()`.

use std::borrow::Cow;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use fancy_regex::Regex;

use crate::pyunicode;

/// One token, as spaCy gives it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    /// `token.text`.
    pub text: String,
    /// `bool(token.whitespace_)`: one space follows the token.
    pub whitespace: bool,
    /// `token.norm_`.
    pub norm: String,
}

/// A token while the text is split: its text, its trailing space and the norm of its special case.
#[derive(Debug, Clone)]
struct Piece {
    text: String,
    spacy: bool,
    norm: Option<String>,
}

impl Piece {
    fn plain(text: &str) -> Piece {
        Piece { text: text.to_string(), spacy: false, norm: None }
    }
}

#[inline]
fn u32_le(b: &[u8], i: usize) -> usize {
    let p = i * 4;
    u32::from_le_bytes([b[p], b[p + 1], b[p + 2], b[p + 3]]) as usize
}

#[inline]
fn u64_le(b: &[u8], i: usize) -> u64 {
    let p = i * 8;
    u64::from_le_bytes([b[p], b[p + 1], b[p + 2], b[p + 3], b[p + 4], b[p + 5], b[p + 6], b[p + 7]])
}

struct BinTable<'a> {
    n: usize,
    offs: &'a [u8],
    buf: &'a [u8],
}

impl<'a> BinTable<'a> {
    fn parse(b: &'a [u8], pos: &mut usize) -> Result<Self, String> {
        let n = u32_le(&b[*pos..], 0);
        *pos += 4;
        let offs_len = (n + 1) * 4;
        let offs = &b[*pos..*pos + offs_len];
        *pos += offs_len;
        let buf_len = u32_le(&b[*pos..], 0);
        *pos += 4;
        let buf = &b[*pos..*pos + buf_len];
        *pos += buf_len;
        Ok(Self { n, offs, buf })
    }

    fn find_record(&self, key: &str) -> Option<&'a [u8]> {
        let kb = key.as_bytes();
        let (mut lo, mut hi) = (0usize, self.n);
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let start = u32_le(self.offs, mid);
            let klen = self.buf[start] as usize;
            let k = &self.buf[start + 1..start + 1 + klen];
            match k.cmp(kb) {
                std::cmp::Ordering::Less => lo = mid + 1,
                std::cmp::Ordering::Greater => hi = mid,
                std::cmp::Ordering::Equal => {
                    let end = u32_le(self.offs, mid + 1);
                    return Some(&self.buf[start + 1 + klen..end]);
                }
            }
        }
        None
    }
}

struct BinNorms<'a> {
    n: usize,
    hashes: &'a [u8],
    offs: &'a [u8],
    arena: &'a [u8],
}

impl<'a> BinNorms<'a> {
    fn parse(b: &'a [u8], pos: &mut usize) -> Result<Self, String> {
        let n = u32_le(&b[*pos..], 0);
        *pos += 4;
        let hashes = &b[*pos..*pos + n * 8];
        *pos += n * 8;
        let offs = &b[*pos..*pos + (n + 1) * 4];
        *pos += (n + 1) * 4;
        let arena_len = u32_le(&b[*pos..], 0);
        *pos += 4;
        let arena = &b[*pos..*pos + arena_len];
        *pos += arena_len;
        Ok(Self { n, hashes, offs, arena })
    }

    fn get(&self, h: u64) -> Option<&'a str> {
        let (mut lo, mut hi) = (0usize, self.n);
        while lo < hi {
            let mid = (lo + hi) >> 1;
            let cur = u64_le(self.hashes, mid);
            match cur.cmp(&h) {
                std::cmp::Ordering::Less => lo = mid + 1,
                std::cmp::Ordering::Greater => hi = mid,
                std::cmp::Ordering::Equal => {
                    let s = u32_le(self.offs, mid);
                    let e = u32_le(self.offs, mid + 1);
                    return std::str::from_utf8(&self.arena[s..e]).ok();
                }
            }
        }
        None
    }
}

struct BinTables<'a> {
    norms: BinNorms<'a>,
    base_norms: BinTable<'a>,
    rules: BinTable<'a>,
    patterns: BinTable<'a>,
}

/// One of the four patterns, compiled on its first use.
///
/// Compiling the patterns at construction is the last large startup cost: the converted
/// patterns are tens of kilobytes because Python's `\S` and `\w` are expanded to explicit
/// classes over Unicode, and compiling them costs milliseconds. The tokenizer is usually
/// constructed before it tokenizes (a wasm worker statics `G2p` before any caption runs), so
/// the compile moves to the first token instead of the construction. The pattern text is
/// already valid (it comes from `build.rs` or `tools/export_spacy.py`), so a compile failure
/// is unreachable data corruption.
struct LazyPattern {
    name: &'static str,
    src: Cow<'static, str>,
    compiled: OnceLock<Regex>,
}

impl LazyPattern {
    fn new(name: &'static str, src: Cow<'static, str>) -> LazyPattern {
        LazyPattern { name, src, compiled: OnceLock::new() }
    }

    fn get(&self) -> &Regex {
        self.compiled.get_or_init(|| {
            Regex::new(&self.src).unwrap_or_else(|e| panic!("spaCy pattern `{}`: {e}", self.name))
        })
    }

    fn find(&self, text: &str) -> Option<(usize, usize)> {
        self.get().find(text).ok().flatten().map(|m| (m.start(), m.end()))
    }

    fn find_iter(&self, text: &str) -> Vec<(usize, usize)> {
        self.get().find_iter(text).filter_map(Result::ok).map(|m| (m.start(), m.end())).collect()
    }
}

/// spaCy's English tokenizer.
pub struct Tokenizer {
    prefix: LazyPattern,
    suffix: LazyPattern,
    infix: LazyPattern,
    url: LazyPattern,
    tables: BinTables<'static>,
}

/// spaCy's string hash: MurmurHash64A of the UTF-8 bytes, seed 1.
pub fn hash_string(text: &str) -> u64 {
    const M: u64 = 0xc6a4_a793_5bd1_e995;
    const R: u32 = 47;
    let data = text.as_bytes();
    let mut h: u64 = 1 ^ (data.len() as u64).wrapping_mul(M);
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

impl Tokenizer {
    /// The tokenizer from a prebuilt binary table (`build.rs`).
    pub fn from_bin(b: &'static [u8]) -> Result<Tokenizer, String> {
        let mut pos = 0usize;
        let mut take_str = || -> Result<&'static str, String> {
            let len = u32_le(&b[pos..], 0);
            pos += 4;
            let s =
                std::str::from_utf8(&b[pos..pos + len]).map_err(|e| format!("spacy bin: {e}"))?;
            pos += len;
            Ok(s)
        };
        let prefix = LazyPattern::new("prefix", Cow::Borrowed(take_str()?));
        let suffix = LazyPattern::new("suffix", Cow::Borrowed(take_str()?));
        let infix = LazyPattern::new("infix", Cow::Borrowed(take_str()?));
        let url = LazyPattern::new("url", Cow::Borrowed(take_str()?));
        let norms = BinNorms::parse(b, &mut pos)?;
        let base_norms = BinTable::parse(b, &mut pos)?;
        let rules = BinTable::parse(b, &mut pos)?;
        let patterns = BinTable::parse(b, &mut pos)?;
        Ok(Tokenizer {
            prefix,
            suffix,
            infix,
            url,
            tables: BinTables { norms, base_norms, rules, patterns },
        })
    }

    /// The tokens of `text`, as `nlp.tokenizer(text)` makes them.
    pub fn tokenize(&self, text: &str) -> Vec<Token> {
        let pieces = self.apply_special_cases(self.tokenize_affixes(text, true));
        pieces
            .into_iter()
            .map(|piece| {
                let norm = piece.norm.unwrap_or_else(|| self.norm(&piece.text));
                Token { text: piece.text, whitespace: piece.spacy, norm }
            })
            .collect()
    }

    /// The norm of a lexeme: the `lexeme_norm` table, else `BASE_NORMS`, else `str.lower()`.
    fn norm(&self, text: &str) -> String {
        let h = hash_string(text);
        let t = &self.tables;
        if let Some(norm) = t.norms.get(h) {
            return norm.to_string();
        }
        match t.base_norms.find_record(text).and_then(|r| std::str::from_utf8(r).ok()) {
            Some(norm) => norm.to_string(),
            None => pyunicode::lower(text),
        }
    }

    fn find_prefix(&self, text: &str) -> usize {
        self.prefix.find(text).map_or(0, |(start, end)| end - start)
    }

    fn find_suffix(&self, text: &str) -> usize {
        self.suffix.find(text).map_or(0, |(start, end)| end - start)
    }

    fn find_infix(&self, text: &str) -> Vec<(usize, usize)> {
        self.infix.find_iter(text)
    }

    fn url_match(&self, text: &str) -> bool {
        // `re.match`: the pattern starts with `^`.
        self.url.find(text).is_some_and(|(start, _)| start == 0)
    }

    fn has_rule(&self, text: &str) -> bool {
        self.tables.rules.find_record(text).is_some()
    }

    fn push_rule(&self, text: &str, out: &mut Vec<Piece>) -> bool {
        let Some(rec) = self.tables.rules.find_record(text) else { return false };
        let ntoks = rec[0] as usize;
        let mut p = 1;
        for _ in 0..ntoks {
            let olen = rec[p] as usize;
            let orth = std::str::from_utf8(&rec[p + 1..p + 1 + olen]).unwrap().to_string();
            p += 1 + olen;
            let nlen = rec[p] as usize;
            p += 1;
            let norm = if nlen == 0 {
                None
            } else {
                let s = std::str::from_utf8(&rec[p..p + nlen - 1]).unwrap().to_string();
                p += nlen - 1;
                Some(s)
            };
            out.push(Piece { text: orth, spacy: false, norm });
        }
        true
    }

    /// `_tokenize_affixes`: the text split at whitespace, each piece split by `tokenize_span`.
    fn tokenize_affixes(&self, text: &str, special: bool) -> Vec<Piece> {
        let mut out: Vec<Piece> = Vec::new();
        let Some(first) = text.chars().next() else { return out };
        let mut in_ws = pyunicode::char_is_space(first);
        let mut start = 0;
        for (i, c) in text.char_indices() {
            if pyunicode::char_is_space(c) != in_ws {
                if start < i {
                    self.tokenize_span(&text[start..i], special, &mut out);
                }
                if c == ' ' {
                    if let Some(last) = out.last_mut() {
                        last.spacy = true;
                    }
                    start = i + 1;
                } else {
                    start = i;
                }
                in_ws = !in_ws;
            }
        }
        if start < text.len() {
            self.tokenize_span(&text[start..], special, &mut out);
            if let Some(last) = out.last_mut() {
                last.spacy = text.ends_with(' ') && !in_ws;
            }
        }
        out
    }

    /// `_tokenize` of one piece between whitespace: `_split_affixes` and `_attach_tokens`.
    fn tokenize_span(&self, span: &str, special: bool, out: &mut Vec<Piece>) {
        if special && self.push_rule(span, out) {
            return;
        }
        let mut prefixes: Vec<&str> = Vec::new();
        let mut suffixes: Vec<&str> = Vec::new();
        let mut string = span;
        let mut last_size = usize::MAX;
        while !string.is_empty() && string.len() != last_size {
            if special && self.has_rule(string) {
                break;
            }
            last_size = string.len();
            let pre_len = self.find_prefix(string);
            let mut minus_pre = string;
            if pre_len != 0 {
                minus_pre = &string[pre_len..];
                if !minus_pre.is_empty() && special && self.has_rule(minus_pre) {
                    prefixes.push(&string[..pre_len]);
                    string = minus_pre;
                    break;
                }
            }
            let suf_len = self.find_suffix(&string[pre_len..]);
            let mut minus_suf = string;
            if suf_len != 0 {
                minus_suf = &string[..string.len() - suf_len];
                if !minus_suf.is_empty() && special && self.has_rule(minus_suf) {
                    suffixes.push(&string[string.len() - suf_len..]);
                    string = minus_suf;
                    break;
                }
            }
            if pre_len != 0 && suf_len != 0 && pre_len + suf_len <= string.len() {
                prefixes.push(&string[..pre_len]);
                suffixes.push(&string[string.len() - suf_len..]);
                string = &string[pre_len..string.len() - suf_len];
            } else if pre_len != 0 {
                prefixes.push(&string[..pre_len]);
                string = minus_pre;
            } else if suf_len != 0 {
                suffixes.push(&string[string.len() - suf_len..]);
                string = minus_suf;
            }
        }
        out.extend(prefixes.iter().map(|p| Piece::plain(p)));
        if !string.is_empty() && !(special && self.push_rule(string, out)) {
            self.split_infixes(string, out);
        }
        out.extend(suffixes.iter().rev().map(|s| Piece::plain(s)));
    }

    /// The rest of `_attach_tokens`: a URL is one token, else the text is split at its infixes
    /// (an infix at the start does not split).
    fn split_infixes(&self, string: &str, out: &mut Vec<Piece>) {
        let matches = if self.url_match(string) { Vec::new() } else { self.find_infix(string) };
        let mut start = 0;
        for (infix_start, infix_end) in matches {
            if infix_start == 0 {
                continue;
            }
            if infix_start != start {
                out.push(Piece::plain(&string[start..infix_start]));
            }
            if infix_start != infix_end {
                out.push(Piece::plain(&string[infix_start..infix_end]));
            }
            start = infix_end;
        }
        if start < string.len() {
            out.push(Piece::plain(&string[start..]));
        }
    }

    /// `_apply_special_cases`: the special cases found again in the token sequence.
    fn apply_special_cases(&self, pieces: Vec<Piece>) -> Vec<Piece> {
        // PhraseMatcher: every (start, end) whose texts equal a pattern.
        let mut matches: Vec<(usize, usize)> = Vec::new();
        for start in 0..pieces.len() {
            let Some(rec) = self.tables.patterns.find_record(&pieces[start].text) else {
                continue;
            };
            let npats = rec[0] as usize;
            let mut p = 1;
            for _ in 0..npats {
                let plen = rec[p] as usize;
                p += 1;
                let end = start + plen;
                let mut matched = end <= pieces.len();
                for idx in 0..plen {
                    let tlen = rec[p] as usize;
                    let tok = &rec[p + 1..p + 1 + tlen];
                    p += 1 + tlen;
                    if matched && tok != pieces[start + idx].text.as_bytes() {
                        matched = false;
                    }
                }
                if matched {
                    matches.push((start, end));
                }
            }
        }
        if matches.is_empty() {
            return pieces;
        }
        // `_filter_special_spans`: longest first, then the first start; a span is kept when its
        // first and last tokens are not in a span already seen.
        matches.sort_by(|a, b| (b.1 - b.0).cmp(&(a.1 - a.0)).then(a.0.cmp(&b.0)));
        let mut seen: HashSet<usize> = HashSet::new();
        let mut filtered: Vec<(usize, usize)> = Vec::new();
        for (start, end) in matches {
            if !seen.contains(&start) && !seen.contains(&(end - 1)) {
                filtered.push((start, end));
            }
            seen.extend(start..end);
        }
        filtered.sort_by_key(|&(start, _)| start);
        // Spans that start at the same token: the last one wins (a dict by start).
        let mut by_start: HashMap<usize, usize> = HashMap::new();
        for (start, end) in filtered {
            by_start.insert(start, end);
        }
        let mut out = Vec::with_capacity(pieces.len());
        let mut i = 0;
        while i < pieces.len() {
            let Some(&end) = by_start.get(&i) else {
                out.push(pieces[i].clone());
                i += 1;
                continue;
            };
            let mut text = String::new();
            for (k, piece) in pieces[i..end].iter().enumerate() {
                text.push_str(&piece.text);
                if piece.spacy && k + 1 < end - i {
                    text.push(' ');
                }
            }
            if !self.has_rule(&text) {
                out.extend(pieces[i..end].iter().cloned());
            } else {
                let before = out.len();
                self.push_rule(&text, &mut out);
                let _ = before;
                let spacy = pieces[end - 1].spacy;
                if let Some(last) = out.last_mut() {
                    last.spacy = spacy;
                }
            }
            i = end;
        }
        out
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hashes_as_spacy() {
        assert_eq!(hash_string("hello"), 5983625672228268878);
    }
}
