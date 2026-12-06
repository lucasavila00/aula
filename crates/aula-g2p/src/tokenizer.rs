//! spaCy's English tokenizer (`en_core_web_sm` 3.8.0, spaCy 3.8), as `nlp.tokenizer(text)` runs it.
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
//! The data (`data/spacy_en.json`, written by `tools/export_spacy.py`) has the patterns in
//! Python's syntax: [`Tokenizer::from_json`] converts what Python's `re` and fancy-regex read
//! differently (`$`, `\S`, `\w`). A token's norm is the special case's norm, or the
//! `lexeme_norm` table's, or `BASE_NORMS`', or Python's `str.lower()`.

use std::borrow::Cow;
use std::cell::RefCell;
use std::collections::{HashMap, HashSet};
use std::sync::OnceLock;

use compact_str::CompactString;
use fancy_regex::Regex;
use serde_json::Value;

use crate::pyunicode;

/// One token, as spaCy gives it.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Token {
    /// `token.text`.
    pub text: CompactString,
    /// `bool(token.whitespace_)`: one space follows the token.
    pub whitespace: bool,
    /// `token.norm_`.
    pub norm: CompactString,
}

/// A token while the text is split: its text, its trailing space and the norm of its special case.
#[derive(Debug, Clone)]
struct Piece {
    text: CompactString,
    spacy: bool,
    norm: Option<CompactString>,
}

impl Piece {
    fn plain(text: &str) -> Piece {
        Piece { text: CompactString::new(text), spacy: false, norm: None }
    }
}

/// A short owned string, or a `'static` table hit with no heap copy.
#[inline]
fn static_str(s: &'static str) -> CompactString {
    CompactString::const_new(s)
}

/// spaCy's `str.lower()`, without a heap string when `text` is already ASCII lowercase.
#[inline]
fn lower_compact(text: &str) -> CompactString {
    if text.is_ascii() && text.bytes().all(|b| !b.is_ascii_uppercase()) {
        return CompactString::new(text);
    }
    CompactString::from(pyunicode::lower(text))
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

struct OwnedTables {
    /// Special cases: each token's text and norm.
    rules: HashMap<String, Vec<(String, Option<String>)>>,
    /// The special cases that the second pass looks for, as token texts (without special cases),
    /// by their first token.
    patterns: HashMap<String, Vec<Vec<String>>>,
    /// `lexeme_norm`: MurmurHash64A of the text -> norm.
    norms: HashMap<u64, String>,
    /// `BASE_NORMS`: text -> norm, read after `norms`.
    base_norms: HashMap<String, String>,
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

enum TokTables {
    Owned(OwnedTables),
    Static(BinTables<'static>),
}

/// spaCy's English tokenizer.
pub struct Tokenizer {
    prefix: LazyPattern,
    suffix: LazyPattern,
    infix: LazyPattern,
    url: LazyPattern,
    tables: TokTables,
    /// Cleared and reused on each [`Tokenizer::tokenize`] call.
    pieces: RefCell<Vec<Piece>>,
    /// Second buffer for [`Tokenizer::apply_special_cases`] when a span matches.
    special: RefCell<Vec<Piece>>,
}

/// spaCy's string hash: MurmurHash64A of the UTF-8 bytes, seed 1.
pub fn hash_string(text: &str) -> u64 {
    const M: u64 = 0xc6a4_a793_5bd1_e995;
    const R: u32 = 47;
    let data = text.as_bytes();
    let mut h: u64 = 1 ^ (data.len() as u64).wrapping_mul(M);
    let mut chunks = data.chunks_exact(8);
    for chunk in &mut chunks {
        let mut bytes = [0u8; 8];
        bytes.copy_from_slice(chunk);
        let mut k = u64::from_le_bytes(bytes);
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

/// A character class of the characters (up to `limit`) for which `keep` is true, as ranges.
fn class_of(keep: impl Fn(char) -> bool, limit: u32, negate: bool) -> String {
    let mut out = String::from(if negate { "[^" } else { "[" });
    let mut start: Option<u32> = None;
    let flush = |out: &mut String, from: u32, to: u32| {
        out.push_str(&format!("\\x{{{from:X}}}"));
        if to > from {
            out.push_str(&format!("-\\x{{{to:X}}}"));
        }
    };
    for code in 0..=limit {
        let inside = char::from_u32(code).is_some_and(&keep);
        match (inside, start) {
            (true, None) => start = Some(code),
            (false, Some(from)) => {
                flush(&mut out, from, code - 1);
                start = None;
            }
            _ => {}
        }
    }
    if let Some(from) = start {
        flush(&mut out, from, limit);
    }
    out.push(']');
    out
}

/// Python's `\S` class: everything outside `pyunicode`'s whitespace, up to `0xFFFF`.
/// Built once: scanning every code point costs milliseconds a construction.
fn not_space_class() -> &'static str {
    static NOT_SPACE: OnceLock<String> = OnceLock::new();
    NOT_SPACE.get_or_init(|| class_of(pyunicode::char_is_space, 0xFFFF, true))
}

/// Python's `\w` class: `_`, letters, digits and numerics, up to `0x10FFFF`. Built once.
fn word_class() -> &'static str {
    static WORD: OnceLock<String> = OnceLock::new();
    WORD.get_or_init(|| {
        class_of(
            |c| {
                c == '_'
                    || pyunicode::char_is_alpha(c)
                    || pyunicode::char_is_digit(c)
                    || c.is_numeric()
            },
            0x10_FFFF,
            false,
        )
    })
}

/// A Python `re` pattern (flag UNICODE only) in fancy-regex's syntax. Python's `$` (no MULTILINE)
/// is the end of the text or the place before a final newline; `\S` and `\w` are Python's
/// `str.isspace` and `str.isalnum` (and `_`), which differ from Rust's on a few characters.
fn convert(pattern: &str, not_space: &str, word: &str) -> String {
    let mut out = String::with_capacity(pattern.len() + 64);
    let mut chars = pattern.chars().peekable();
    let mut in_class = false;
    while let Some(c) = chars.next() {
        match c {
            '\\' => {
                let Some(next) = chars.next() else {
                    out.push('\\');
                    break;
                };
                match next {
                    'S' if !in_class => out.push_str(not_space),
                    'w' if in_class => out.push_str(&word[1..word.len() - 1]),
                    'w' => out.push_str(word),
                    _ => {
                        out.push('\\');
                        out.push(next);
                    }
                }
            }
            '[' if !in_class => {
                in_class = true;
                out.push('[');
                if chars.peek() == Some(&'^') {
                    out.push('^');
                    chars.next();
                }
                if chars.peek() == Some(&']') {
                    out.push_str("\\]");
                    chars.next();
                }
            }
            ']' if in_class => {
                in_class = false;
                out.push(']');
            }
            '$' if !in_class => out.push_str("(?:\\z|(?=\\n\\z))"),
            _ => out.push(c),
        }
    }
    out
}

fn field<'a>(data: &'a Value, name: &str) -> Result<&'a Value, String> {
    data.get(name).ok_or_else(|| format!("spaCy data: no `{name}`"))
}

fn text_field<'a>(data: &'a Value, name: &str) -> Result<&'a str, String> {
    field(data, name)?.as_str().ok_or_else(|| format!("spaCy data: `{name}` is not text"))
}

impl Tokenizer {
    /// The tokenizer of `data/spacy_en.json` (see `tools/export_spacy.py`).
    pub fn from_json(data: &str) -> Result<Tokenizer, String> {
        let data: Value = serde_json::from_str(data).map_err(|e| format!("spaCy data: {e}"))?;
        let not_space = not_space_class();
        let word = word_class();
        let compile = |name: &'static str| -> Result<LazyPattern, String> {
            Ok(LazyPattern::new(
                name,
                Cow::Owned(convert(text_field(&data, name)?, not_space, word)),
            ))
        };
        let (prefix, suffix, infix, url) =
            (compile("prefix")?, compile("suffix")?, compile("infix")?, compile("url")?);
        let faster_heuristics = field(&data, "faster_heuristics")?
            .as_bool()
            .ok_or("spaCy data: `faster_heuristics` is not a bool")?;
        let mut rules = HashMap::new();
        for (text, tokens) in
            field(&data, "rules")?.as_object().ok_or("spaCy data: `rules` is not an object")?
        {
            let tokens = tokens.as_array().ok_or("spaCy data: a rule is not a list")?;
            let mut out = Vec::with_capacity(tokens.len());
            for token in tokens {
                let orth = token
                    .get(0)
                    .and_then(Value::as_str)
                    .ok_or("spaCy data: a rule token has no text")?;
                let norm = token.get(1).and_then(Value::as_str).map(str::to_string);
                out.push((orth.to_string(), norm));
            }
            rules.insert(text.clone(), out);
        }
        let mut norms = HashMap::new();
        for pair in field(&data, "norms")?.as_array().ok_or("spaCy data: `norms` is not a list")? {
            let key = pair
                .get(0)
                .and_then(Value::as_u64)
                .ok_or("spaCy data: a norm key is not a number")?;
            let norm =
                pair.get(1).and_then(Value::as_str).ok_or("spaCy data: a norm is not text")?;
            norms.insert(key, norm.to_string());
        }
        let mut base_norms = HashMap::new();
        for (text, norm) in field(&data, "base_norms")?
            .as_object()
            .ok_or("spaCy data: `base_norms` is not an object")?
        {
            base_norms.insert(
                text.clone(),
                norm.as_str().ok_or("spaCy data: a base norm is not text")?.to_string(),
            );
        }
        let mut tokenizer = Tokenizer {
            prefix,
            suffix,
            infix,
            url,
            tables: TokTables::Owned(OwnedTables {
                rules,
                patterns: HashMap::new(),
                norms,
                base_norms,
            }),
            pieces: RefCell::new(Vec::new()),
            special: RefCell::new(Vec::new()),
        };
        // `add_special_case`: the second pass looks for the special cases that the first pass
        // can split, as the first pass without special cases splits them.
        let mut patterns: HashMap<String, Vec<Vec<String>>> = HashMap::new();
        let mut texts: Vec<String> = match &tokenizer.tables {
            TokTables::Owned(t) => t.rules.keys().cloned().collect(),
            TokTables::Static(_) => unreachable!(),
        };
        texts.sort();
        let mut affix_buf = Vec::new();
        for text in &texts {
            if !faster_heuristics
                || tokenizer.find_prefix(text) != 0
                || tokenizer.find_suffix(text) != 0
                || !tokenizer.find_infix(text).is_empty()
                || text.contains(' ')
            {
                affix_buf.clear();
                tokenizer.tokenize_affixes(text, false, &mut affix_buf);
                let pattern: Vec<String> =
                    affix_buf.iter().map(|piece| piece.text.to_string()).collect();
                patterns.entry(pattern[0].clone()).or_default().push(pattern);
            }
        }
        if let TokTables::Owned(t) = &mut tokenizer.tables {
            t.patterns = patterns;
        }
        Ok(tokenizer)
    }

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
            tables: TokTables::Static(BinTables { norms, base_norms, rules, patterns }),
            pieces: RefCell::new(Vec::new()),
            special: RefCell::new(Vec::new()),
        })
    }

    /// The tokens of `text`, as `nlp.tokenizer(text)` makes them.
    pub fn tokenize(&self, text: &str) -> Vec<Token> {
        let mut pieces = self.pieces.borrow_mut();
        pieces.clear();
        self.tokenize_affixes(text, true, &mut pieces);
        self.apply_special_cases(&mut pieces);
        let mut out = Vec::with_capacity(pieces.len());
        for piece in pieces.drain(..) {
            let norm = piece.norm.unwrap_or_else(|| self.norm(piece.text.as_str()));
            out.push(Token { text: piece.text, whitespace: piece.spacy, norm });
        }
        out
    }

    /// The norm of a lexeme: the `lexeme_norm` table, else `BASE_NORMS`, else `str.lower()`.
    fn norm(&self, text: &str) -> CompactString {
        let h = hash_string(text);
        match &self.tables {
            TokTables::Owned(t) => {
                if let Some(norm) = t.norms.get(&h) {
                    return CompactString::new(norm);
                }
                match t.base_norms.get(text) {
                    Some(norm) => CompactString::new(norm),
                    None => lower_compact(text),
                }
            }
            TokTables::Static(t) => {
                if let Some(norm) = t.norms.get(h) {
                    return static_str(norm);
                }
                match t.base_norms.find_record(text).and_then(|r| std::str::from_utf8(r).ok()) {
                    Some(norm) => static_str(norm),
                    None => lower_compact(text),
                }
            }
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
        match &self.tables {
            TokTables::Owned(t) => t.rules.contains_key(text),
            TokTables::Static(t) => t.rules.find_record(text).is_some(),
        }
    }

    fn push_rule(&self, text: &str, out: &mut Vec<Piece>) -> bool {
        match &self.tables {
            TokTables::Owned(t) => {
                let Some(tokens) = t.rules.get(text) else { return false };
                out.extend(tokens.iter().map(|(orth, norm)| Piece {
                    text: CompactString::new(orth),
                    spacy: false,
                    norm: norm.as_ref().map(|n| CompactString::new(n)),
                }));
                true
            }
            TokTables::Static(t) => {
                let Some(rec) = t.rules.find_record(text) else { return false };
                let ntoks = rec[0] as usize;
                let mut p = 1;
                for _ in 0..ntoks {
                    let olen = rec[p] as usize;
                    let orth = static_str(std::str::from_utf8(&rec[p + 1..p + 1 + olen]).unwrap());
                    p += 1 + olen;
                    let nlen = rec[p] as usize;
                    p += 1;
                    let norm = if nlen == 0 {
                        None
                    } else {
                        let s = static_str(std::str::from_utf8(&rec[p..p + nlen - 1]).unwrap());
                        p += nlen - 1;
                        Some(s)
                    };
                    out.push(Piece { text: orth, spacy: false, norm });
                }
                true
            }
        }
    }

    /// `_tokenize_affixes`: the text split at whitespace, each piece split by `tokenize_span`.
    fn tokenize_affixes(&self, text: &str, special: bool, out: &mut Vec<Piece>) {
        let Some(first) = text.chars().next() else { return };
        let mut in_ws = pyunicode::char_is_space(first);
        let mut start = 0;
        for (i, c) in text.char_indices() {
            if pyunicode::char_is_space(c) != in_ws {
                if start < i {
                    self.tokenize_span(&text[start..i], special, out);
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
            self.tokenize_span(&text[start..], special, out);
            if let Some(last) = out.last_mut() {
                last.spacy = text.ends_with(' ') && !in_ws;
            }
        }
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
    fn apply_special_cases(&self, pieces: &mut Vec<Piece>) {
        // PhraseMatcher: every (start, end) whose texts equal a pattern.
        let mut matches: Vec<(usize, usize)> = Vec::new();
        for start in 0..pieces.len() {
            match &self.tables {
                TokTables::Owned(t) => {
                    let Some(candidates) = t.patterns.get(pieces[start].text.as_str()) else {
                        continue;
                    };
                    for pattern in candidates {
                        let end = start + pattern.len();
                        if end <= pieces.len()
                            && pattern
                                .iter()
                                .zip(&pieces[start..end])
                                .all(|(p, piece)| p.as_str() == piece.text.as_str())
                        {
                            matches.push((start, end));
                        }
                    }
                }
                TokTables::Static(t) => {
                    let Some(rec) = t.patterns.find_record(pieces[start].text.as_str()) else {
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
            }
        }
        if matches.is_empty() {
            return;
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
        let mut out = self.special.borrow_mut();
        out.clear();
        out.reserve(pieces.len());
        let mut i = 0;
        while i < pieces.len() {
            let Some(&end) = by_start.get(&i) else {
                out.push(pieces[i].clone());
                i += 1;
                continue;
            };
            let mut text = CompactString::const_new("");
            for (k, piece) in pieces[i..end].iter().enumerate() {
                text.push_str(piece.text.as_str());
                if piece.spacy && k + 1 < end - i {
                    text.push(' ');
                }
            }
            if !self.has_rule(text.as_str()) {
                out.extend(pieces[i..end].iter().cloned());
            } else {
                self.push_rule(text.as_str(), &mut out);
                let spacy = pieces[end - 1].spacy;
                if let Some(last) = out.last_mut() {
                    last.spacy = spacy;
                }
            }
            i = end;
        }
        std::mem::swap(pieces, &mut *out);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tokenizer() -> Tokenizer {
        Tokenizer::from_json(include_str!("../data/spacy_en.json")).unwrap()
    }

    #[test]
    fn hashes_as_spacy() {
        assert_eq!(hash_string("hello"), 5983625672228268878);
    }

    /// Hard cases, with spaCy's tokens.
    #[test]
    fn hard_cases() {
        let tokenizer = tokenizer();
        let cases: &[(&str, &[(&str, bool, &str)])] = &[
            ("", &[]),
            (" ", &[(" ", false, " ")]),
            (
                "  a  b ",
                &[("  ", false, "  "), ("a", true, "a"), (" ", false, " "), ("b", true, "b")],
            ),
            (
                "a \n b\n",
                &[("a", true, "a"), ("\n ", false, "\n "), ("b", false, "b"), ("\n", false, "\n")],
            ),
            (
                "\n\nHello\n\n",
                &[("\n\n", false, "\n\n"), ("Hello", false, "hello"), ("\n\n", false, "\n\n")],
            ),
            (
                "I can't, won't, and don't.",
                &[
                    ("I", true, "i"),
                    ("ca", false, "can"),
                    ("n't", false, "not"),
                    (",", true, ","),
                    ("wo", false, "will"),
                    ("n't", false, "not"),
                    (",", true, ","),
                    ("and", true, "and"),
                    ("do", false, "do"),
                    ("n't", false, "not"),
                    (".", false, "."),
                ],
            ),
            (
                "Y'all 'cause it's James's and Jones' rock'n'roll.",
                &[
                    ("Y'all", true, "y'all"),
                    ("'cause", true, "because"),
                    ("it", false, "it"),
                    ("'s", true, "'s"),
                    ("James", false, "james"),
                    ("'s", true, "'s"),
                    ("and", true, "and"),
                    ("Jones", false, "jones"),
                    ("'", true, "'"),
                    ("rock'n'roll", false, "rock'n'roll"),
                    (".", false, "."),
                ],
            ),
            (
                "The U.S. and U.K. (e.g. N.Y.) at 5 a.m., i.e. early.",
                &[
                    ("The", true, "the"),
                    ("U.S.", true, "u.s."),
                    ("and", true, "and"),
                    ("U.K.", true, "u.k."),
                    ("(", false, "("),
                    ("e.g.", true, "e.g."),
                    ("N.Y.", false, "New York"),
                    (")", true, ")"),
                    ("at", true, "at"),
                    ("5", true, "5"),
                    ("a.m.", false, "a.m."),
                    (",", true, ","),
                    ("i.e.", true, "i.e."),
                    ("early", false, "early"),
                    (".", false, "."),
                ],
            ),
            (
                "It costs $5.50, £20 or €3; 45% off 1,234.5 items.",
                &[
                    ("It", true, "it"),
                    ("costs", true, "costs"),
                    ("$", false, "$"),
                    ("5.50", false, "5.50"),
                    (",", true, ","),
                    ("£", false, "$"),
                    ("20", true, "20"),
                    ("or", true, "or"),
                    ("€", false, "$"),
                    ("3", false, "3"),
                    (";", true, ";"),
                    ("45", false, "45"),
                    ("%", true, "%"),
                    ("off", true, "off"),
                    ("1,234.5", true, "1,234.5"),
                    ("items", false, "items"),
                    (".", false, "."),
                ],
            ),
            (
                "The 3rd and 21st in the 1990s, v1.2.3, -7 and 10^30.",
                &[
                    ("The", true, "the"),
                    ("3rd", true, "3rd"),
                    ("and", true, "and"),
                    ("21st", true, "21st"),
                    ("in", true, "in"),
                    ("the", true, "the"),
                    ("1990s", false, "1990s"),
                    (",", true, ","),
                    ("v1.2.3", false, "v1.2.3"),
                    (",", true, ","),
                    ("-7", true, "-7"),
                    ("and", true, "and"),
                    ("10", false, "10"),
                    ("^", false, "^"),
                    ("30", false, "30"),
                    (".", false, "."),
                ],
            ),
            (
                "Go to https://example.com/a?b=c#d or www.google.co.uk now.",
                &[
                    ("Go", true, "go"),
                    ("to", true, "to"),
                    ("https://example.com/a?b=c#d", true, "https://example.com/a?b=c#d"),
                    ("or", true, "or"),
                    ("www.google.co.uk", true, "www.google.co.uk"),
                    ("now", false, "now"),
                    (".", false, "."),
                ],
            ),
            (
                "Mail user@example.com or ping http://192.168.0.1:8080/x.",
                &[
                    ("Mail", true, "mail"),
                    ("user@example.com", true, "user@example.com"),
                    ("or", true, "or"),
                    ("ping", true, "ping"),
                    ("http://192.168.0.1:8080", false, "http://192.168.0.1:8080"),
                    ("/", false, "/"),
                    ("x.", false, "x."),
                ],
            ),
            (
                "Open join.onnx and size.lock, then a.b.c.",
                &[
                    ("Open", true, "open"),
                    ("join.onnx", true, "join.onnx"),
                    ("and", true, "and"),
                    ("size.lock", false, "size.lock"),
                    (",", true, ","),
                    ("then", true, "then"),
                    ("a.b.c", false, "a.b.c"),
                    (".", false, "."),
                ],
            ),
            (
                "Smile :) or :-) but not (:) and :)) ok",
                &[
                    ("Smile", true, "smile"),
                    (":)", true, ":)"),
                    ("or", true, "or"),
                    (":-)", true, ":-)"),
                    ("but", true, "but"),
                    ("not", true, "not"),
                    ("(", false, "("),
                    (":)", true, ":)"),
                    ("and", true, "and"),
                    (":))", true, ":))"),
                    ("ok", false, "ok"),
                ],
            ),
            (
                "Well-known state-of-the-art 1-2 1–2 a--b and x---y.",
                &[
                    ("Well", false, "well"),
                    ("-", false, "-"),
                    ("known", true, "known"),
                    ("state", false, "state"),
                    ("-", false, "-"),
                    ("of", false, "of"),
                    ("-", false, "-"),
                    ("the", false, "the"),
                    ("-", false, "-"),
                    ("art", true, "art"),
                    ("1", false, "1"),
                    ("-", false, "-"),
                    ("2", true, "2"),
                    ("1–2", true, "1–2"),
                    ("a", false, "a"),
                    ("--", false, "-"),
                    ("b", true, "b"),
                    ("and", true, "and"),
                    ("x", false, "x"),
                    ("---", false, "-"),
                    ("y.", false, "y."),
                ],
            ),
            (
                "\"Quoted\" “curly” ‘single’ 'plain' ``tex'' text",
                &[
                    ("\"", false, "\""),
                    ("Quoted", false, "quoted"),
                    ("\"", true, "\""),
                    ("“", false, "\""),
                    ("curly", false, "curly"),
                    ("”", true, "\""),
                    ("‘", false, "'"),
                    ("single", false, "single"),
                    ("’", true, "'"),
                    ("'", false, "'"),
                    ("plain", false, "plain"),
                    ("'", true, "'"),
                    ("`", false, "'"),
                    ("`", false, "'"),
                    ("tex", false, "tex"),
                    ("''", true, "\""),
                    ("text", false, "text"),
                ],
            ),
            (
                "C++ and C# and .NET and F# and AT&T and Q&A.",
                &[
                    ("C++", true, "c++"),
                    ("and", true, "and"),
                    ("C", false, "c"),
                    ("#", true, "#"),
                    ("and", true, "and"),
                    (".NET", true, ".net"),
                    ("and", true, "and"),
                    ("F", false, "f"),
                    ("#", true, "#"),
                    ("and", true, "and"),
                    ("AT&T", true, "at&t"),
                    ("and", true, "and"),
                    ("Q&A.", false, "q&a."),
                ],
            ),
            (
                "It is 10:30, 30°F and -5°C; 100km in 5kg.",
                &[
                    ("It", true, "it"),
                    ("is", true, "is"),
                    ("10:30", false, "10:30"),
                    (",", true, ","),
                    ("30", false, "30"),
                    ("°", false, "°"),
                    ("F", true, "f"),
                    ("and", true, "and"),
                    ("-5", false, "-5"),
                    ("°", false, "°"),
                    ("C", false, "c"),
                    (";", true, ";"),
                    ("100", false, "100"),
                    ("km", true, "km"),
                    ("in", true, "in"),
                    ("5", false, "5"),
                    ("kg", false, "kg"),
                    (".", false, "."),
                ],
            ),
            (
                "Mr.Smith, Dr. Who, St. Paul and Ph.D. students.",
                &[
                    ("Mr.", false, "mr."),
                    ("Smith", false, "smith"),
                    (",", true, ","),
                    ("Dr.", true, "dr."),
                    ("Who", false, "who"),
                    (",", true, ","),
                    ("St.", true, "st."),
                    ("Paul", true, "paul"),
                    ("and", true, "and"),
                    ("Ph.D.", true, "ph.d."),
                    ("students", false, "students"),
                    (".", false, "."),
                ],
            ),
            (
                "iPhone McDonald's USB-C x86_64 snake_case camelCase",
                &[
                    ("iPhone", true, "iphone"),
                    ("McDonald", false, "mcdonald"),
                    ("'s", true, "'s"),
                    ("USB", false, "usb"),
                    ("-", false, "-"),
                    ("C", true, "c"),
                    ("x86_64", true, "x86_64"),
                    ("snake_case", true, "snake_case"),
                    ("camelCase", false, "camelcase"),
                ],
            ),
            (
                "naïve café Straße ΣΊΣΥΦΟΣ İstanbul ﬁne",
                &[
                    ("naïve", true, "naïve"),
                    ("café", true, "café"),
                    ("Straße", true, "straße"),
                    ("ΣΊΣΥΦΟΣ", true, "σίσυφος"),
                    ("İstanbul", true, "i̇stanbul"),
                    ("ﬁne", false, "ﬁne"),
                ],
            ),
            (
                "Wait...what?! Really…? Yes!!",
                &[
                    ("Wait", false, "wait"),
                    ("...", false, "..."),
                    ("what", false, "what"),
                    ("?", false, "?"),
                    ("!", true, "!"),
                    ("Really", false, "really"),
                    ("…", false, "..."),
                    ("?", true, "?"),
                    ("Yes", false, "yes"),
                    ("!", false, "!"),
                    ("!", false, "!"),
                ],
            ),
            (
                "¯\\_(ツ)_/¯ ಠ_ಠ 😀👍🏽 <3",
                &[
                    ("¯\\_(ツ)_/¯", true, "¯\\_(ツ)_/¯"),
                    ("ಠ_ಠ", true, "ಠ_ಠ"),
                    ("😀", false, "😀"),
                    ("👍", false, "👍"),
                    ("🏽", true, "🏽"),
                    ("<3", false, "<3"),
                ],
            ),
            (
                "(Hello) [world] {brace} <tag>",
                &[
                    ("(", false, "("),
                    ("Hello", false, "hello"),
                    (")", true, ")"),
                    ("[", false, "["),
                    ("world", false, "world"),
                    ("]", true, "]"),
                    ("{", false, "{"),
                    ("brace", false, "brace"),
                    ("}", true, "}"),
                    ("<", false, "<"),
                    ("tag", false, "tag"),
                    (">", false, ">"),
                ],
            ),
            (
                "a/b a\\b a+b a*b a=b a&b",
                &[
                    ("a", false, "a"),
                    ("/", false, "/"),
                    ("b", true, "b"),
                    ("a\\b", true, "a\\b"),
                    ("a+b", true, "a+b"),
                    ("a*b", true, "a*b"),
                    ("a", false, "a"),
                    ("=", false, "="),
                    ("b", true, "b"),
                    ("a&b", false, "a&b"),
                ],
            ),
            (
                "Let's go, let's not. Gonna gotta lemme ain't 'em ol'",
                &[
                    ("Let", false, "let"),
                    ("'s", true, "us"),
                    ("go", false, "go"),
                    (",", true, ","),
                    ("let", false, "let"),
                    ("'s", true, "us"),
                    ("not", false, "not"),
                    (".", true, "."),
                    ("Gon", false, "going"),
                    ("na", true, "to"),
                    ("got", false, "got"),
                    ("ta", true, "to"),
                    ("lemme", true, "lemme"),
                    ("ai", false, "ai"),
                    ("n't", true, "not"),
                    ("'em", true, "them"),
                    ("ol'", false, "old"),
                ],
            ),
            (
                "The end and　more",
                &[
                    ("The", false, "the"),
                    (" ", false, "  "),
                    ("end", false, "end"),
                    (" ", false, " "),
                    ("and", false, "and"),
                    ("　", false, "　"),
                    ("more", false, "more"),
                ],
            ),
            (
                "'s ’s n't '90s o'clock",
                &[
                    ("'s", true, "'s"),
                    ("’s", true, "'s"),
                    ("n't", true, "n't"),
                    ("'", false, "'"),
                    ("90s", true, "90s"),
                    ("o'clock", false, "o'clock"),
                ],
            ),
            (
                "Jan. Feb. etc. vs. No. no. e.g.) (U.S.)",
                &[
                    ("Jan.", true, "January"),
                    ("Feb.", true, "February"),
                    ("etc", false, "etc"),
                    (".", true, "."),
                    ("vs.", true, "vs."),
                    ("No", false, "no"),
                    (".", true, "."),
                    ("no", false, "no"),
                    (".", true, "."),
                    ("e.g.", false, "e.g."),
                    (")", true, ")"),
                    ("(", false, "("),
                    ("U.S.", false, "u.s."),
                    (")", false, ")"),
                ],
            ),
            (
                "123456789012 0.5 .5 5. 1st, 2nd. 3rd!",
                &[
                    ("123456789012", true, "123456789012"),
                    ("0.5", true, "0.5"),
                    (".5", true, ".5"),
                    ("5", false, "5"),
                    (".", true, "."),
                    ("1st", false, "1st"),
                    (",", true, ","),
                    ("2nd", false, "2nd"),
                    (".", true, "."),
                    ("3rd", false, "3rd"),
                    ("!", false, "!"),
                ],
            ),
        ];
        for (text, expected) in cases {
            let tokens = tokenizer.tokenize(text);
            let found: Vec<(&str, bool, &str)> =
                tokens.iter().map(|t| (t.text.as_str(), t.whitespace, t.norm.as_str())).collect();
            assert_eq!(&found[..], *expected, "{text:?}");
        }
    }

    /// Parity with spaCy on a JSONL file of `{"text", "tokens": [[text, whitespace, norm]]}`
    /// (`SPACY_TOKENS=path cargo test -p aula-g2p -- --ignored spacy_parity`).
    #[test]
    #[ignore]
    fn spacy_parity() {
        let path =
            std::env::var("SPACY_TOKENS").expect("SPACY_TOKENS: a JSONL file of spaCy's tokens");
        let tokenizer = tokenizer();
        let (mut texts, mut differ) = (0, 0);
        for line in std::fs::read_to_string(path).unwrap().lines() {
            let row: Value = serde_json::from_str(line).unwrap();
            let text = row["text"].as_str().unwrap();
            let expected: Vec<Token> = row["tokens"]
                .as_array()
                .unwrap()
                .iter()
                .map(|t| Token {
                    text: CompactString::new(t[0].as_str().unwrap()),
                    whitespace: t[1].as_bool().unwrap(),
                    norm: CompactString::new(t[2].as_str().unwrap()),
                })
                .collect();
            texts += 1;
            let found = tokenizer.tokenize(text);
            if found != expected {
                differ += 1;
                if differ <= 20 {
                    let first = found
                        .iter()
                        .zip(&expected)
                        .position(|(a, b)| a != b)
                        .unwrap_or(found.len().min(expected.len()));
                    eprintln!(
                        "{text:?}\n  rust:  {:?}\n  spacy: {:?}",
                        found.get(first),
                        expected.get(first)
                    );
                }
            }
        }
        eprintln!("{texts} texts, {differ} differ");
        assert_eq!(differ, 0);
    }
}
