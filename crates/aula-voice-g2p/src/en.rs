//! misaki 0.9.4's English G2P (`misaki/en.py`), British: `G2P(trf=False, british=True,
//! fallback=EspeakFallback(british=True), unk="")`, as Kokoro's `KPipeline(lang_code="b")` makes it.
//!
//! The code follows misaki's functions one by one, with their names. Where misaki raises an
//! exception, this port returns an [`Error`]: Python misaki gives no phonemes for such a text.
//! The ratings of misaki are left out: they never change the phonemes.

use std::cell::RefCell;
use std::collections::{BTreeMap, BTreeSet, HashMap};
use std::sync::OnceLock;

use fancy_regex::Regex;
use serde_json::Value;

use crate::numbers;
use crate::pyunicode as py;

/// Python misaki would raise an exception on this text.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Error(pub String);

type Res<T> = Result<T, Error>;

fn err<T>(message: &str) -> Res<T> {
    Err(Error(message.to_string()))
}

/// A text of more than [`crate::tagger::SCRATCH_TOKENS`] tagger tokens does not fit the work
/// space of the tagger. It is an error, not a panic: in WebAssembly a panic is a trap.
fn fits_tagger(tokens: usize) -> Res<()> {
    let limit = crate::tagger::SCRATCH_TOKENS;
    if tokens > limit {
        return Err(Error(format!("the text has {tokens} tokens; the limit is {limit}")));
    }
    Ok(())
}

const PRIMARY: char = 'ˈ';
const SECONDARY: char = 'ˌ';
const VOWELS: &str = "AIOQWYaiuæɑɒɔəɛɜɪʊʌᵻ";
const CONSONANTS: &str = "bdfhjklmnpstvwzðŋɡɹɾʃʒʤʧθ";
const DIPHTHONGS: &str = "AIOQWYʤʧ";
const SUBTOKEN_JUNKS: &str = "',-._‘’/";
const PUNCTS: &str = ";:,.!?—…\"“”";
const NON_QUOTE_PUNCTS: &str = ";:,.!?—…";
const PUNCT_TAGS: [&str; 11] =
    [".", ",", "-LRB-", "-RRB-", "``", "\"\"", "''", ":", "$", "#", "NFP"];
const CURRENCY_SIGNS: [&str; 3] = ["$", "£", "€"];
const ORDINALS: [&str; 4] = ["st", "nd", "rd", "th"];

fn is_vowel(c: char) -> bool {
    VOWELS.contains(c)
}

fn currency_units(sign: &str) -> Option<(&'static str, &'static str)> {
    match sign {
        "$" => Some(("dollar", "cent")),
        "£" => Some(("pound", "pence")),
        "€" => Some(("euro", "cent")),
        _ => None,
    }
}

fn symbol_word(word: &str) -> Option<&'static str> {
    match word {
        "%" => Some("percent"),
        "&" => Some("and"),
        "+" => Some("plus"),
        "@" => Some("at"),
        _ => None,
    }
}

/// `re.match(r'^[0-9]+$', text)`.
fn is_ascii_digits(text: &str) -> bool {
    !text.is_empty() && text.bytes().all(|b| b.is_ascii_digit())
}

fn char_len(text: &str) -> usize {
    text.chars().count()
}

/// `text[start:]` by characters.
fn tail(text: &str, start: usize) -> &str {
    match text.char_indices().nth(start) {
        Some((at, _)) => &text[at..],
        None => "",
    }
}

/// `text[:len(text) - count]` by characters.
fn drop_last(text: &str, count: usize) -> &str {
    let n = char_len(text);
    if count >= n {
        return "";
    }
    match text.char_indices().nth(n - count) {
        Some((at, _)) => &text[..at],
        None => text,
    }
}

fn last_char(text: &str) -> Option<char> {
    text.chars().next_back()
}

/// `apply_stress`.
fn apply_stress(ps: Option<String>, stress: Option<f64>) -> Res<Option<String>> {
    let Some(stress) = stress else { return Ok(ps) };
    let Some(ps) = ps else { return err("apply_stress: phonemes are None") };
    let has = |c: char| ps.contains(c);
    let no_stress = !has(PRIMARY) && !has(SECONDARY);
    let restress = |ps: &str, mark: char| -> String {
        // The mark moves to just before the first vowel.
        let chars: Vec<char> = ps.chars().collect();
        let j = chars.iter().position(|&c| is_vowel(c)).unwrap_or(0);
        let mut out = String::new();
        for (i, &c) in chars.iter().enumerate() {
            if i == j {
                out.push(mark);
            }
            out.push(c);
        }
        out
    };
    let out = if stress < -1.0 {
        ps.replace([PRIMARY, SECONDARY], "")
    } else if stress == -1.0 || ((stress == 0.0 || stress == -0.5) && has(PRIMARY)) {
        ps.replace(SECONDARY, "").replace(PRIMARY, &SECONDARY.to_string())
    } else if (stress == 0.0 || stress == 0.5 || stress == 1.0) && no_stress {
        if !ps.chars().any(is_vowel) { ps } else { restress(&ps, SECONDARY) }
    } else if stress >= 1.0 && !has(PRIMARY) && has(SECONDARY) {
        ps.replace(SECONDARY, &PRIMARY.to_string())
    } else if stress > 1.0 && no_stress {
        if !ps.chars().any(is_vowel) { ps } else { restress(&ps, PRIMARY) }
    } else {
        ps
    };
    Ok(Some(out))
}

fn stress_weight(ps: &str) -> usize {
    ps.chars().map(|c| if DIPHTHONGS.contains(c) { 2 } else { 1 }).sum()
}

/// A dictionary entry: phonemes, or phonemes by tag (`DEFAULT` and others; a tag may have none).
#[derive(Debug, Clone)]
enum Entry {
    Plain(String),
    Tagged(HashMap<String, Option<String>>),
}

enum EntryRef<'a> {
    Plain(&'a str),
    Tagged(&'a HashMap<String, Option<String>>),
    BinTagged(&'a [u8]),
}

impl EntryRef<'_> {
    fn tag(&self, key: &str) -> Option<Option<&str>> {
        match self {
            EntryRef::Plain(_) => None,
            EntryRef::Tagged(map) => map.get(key).map(|v| v.as_deref()),
            EntryRef::BinTagged(rec) => bin_tagged_get(rec, key),
        }
    }
    fn has_tag(&self, key: &str) -> bool {
        self.tag(key).is_some()
    }
}

fn bin_tagged_get<'a>(rec: &'a [u8], key: &str) -> Option<Option<&'a str>> {
    let count = (rec[0] & 0x7f) as usize;
    let mut pos = 1;
    for _ in 0..count {
        let tlen = rec[pos] as usize;
        pos += 1;
        let tk = std::str::from_utf8(&rec[pos..pos + tlen]).ok()?;
        pos += tlen;
        let vlen = rec[pos] as usize;
        pos += 1;
        let tv = if vlen == 0 {
            None
        } else {
            let s = std::str::from_utf8(&rec[pos..pos + vlen - 1]).ok()?;
            pos += vlen - 1;
            Some(s)
        };
        if tk == key {
            return Some(tv);
        }
    }
    None
}

#[inline]
fn u32_le(b: &[u8], i: usize) -> usize {
    let p = i * 4;
    u32::from_le_bytes([b[p], b[p + 1], b[p + 2], b[p + 3]]) as usize
}

struct FrontDict<'a> {
    n_blocks: usize,
    block_offs: &'a [u8],
    blocks: &'a [u8],
}

impl<'a> FrontDict<'a> {
    fn from_bytes(b: &'a [u8]) -> Result<Self, String> {
        if b.len() < 4 {
            return Err("binary dictionary: truncated header".into());
        }
        let n_blocks = u32_le(b, 0);
        let offs_end = 4 + n_blocks * 4;
        if b.len() < offs_end {
            return Err("binary dictionary: truncated offsets".into());
        }
        Ok(Self { n_blocks, block_offs: &b[4..offs_end], blocks: &b[offs_end..] })
    }

    #[inline]
    fn first_key(&self, blk: usize) -> &'a [u8] {
        let p = u32_le(self.block_offs, blk);
        let klen = self.blocks[p + 2] as usize;
        &self.blocks[p + 3..p + 3 + klen]
    }

    #[inline]
    fn get_exact(&self, key: &str) -> Option<EntryRef<'a>> {
        let kb = key.as_bytes();
        let (mut lo, mut hi) = (0usize, self.n_blocks);
        while lo < hi {
            let mid = (lo + hi) >> 1;
            if self.first_key(mid) <= kb {
                lo = mid + 1;
            } else {
                hi = mid;
            }
        }
        if lo == 0 {
            return None;
        }
        let mut p = u32_le(self.block_offs, lo - 1);
        let count = self.blocks[p] as usize;
        p += 1;
        let mut cur_buf = [0u8; 128];
        for _ in 0..count {
            let lcp = self.blocks[p] as usize;
            let suf_len = self.blocks[p + 1] as usize;
            p += 2;
            cur_buf[lcp..lcp + suf_len].copy_from_slice(&self.blocks[p..p + suf_len]);
            let cur_len = lcp + suf_len;
            p += suf_len;
            let vtag = self.blocks[p];
            let v_start = p;
            if vtag & 0x80 == 0 {
                let vlen = vtag as usize;
                let vs = &self.blocks[p + 1..p + 1 + vlen];
                p += 1 + vlen;
                match cur_buf[..cur_len].cmp(kb) {
                    std::cmp::Ordering::Equal => {
                        return Some(EntryRef::Plain(std::str::from_utf8(vs).ok()?));
                    }
                    std::cmp::Ordering::Greater => return None,
                    std::cmp::Ordering::Less => {}
                }
            } else {
                let n_tags = (vtag & 0x7f) as usize;
                let mut q = p + 1;
                for _ in 0..n_tags {
                    let tlen = self.blocks[q] as usize;
                    q += 1 + tlen;
                    let vlen = self.blocks[q] as usize;
                    q += 1 + if vlen == 0 { 0 } else { vlen - 1 };
                }
                p = q;
                match cur_buf[..cur_len].cmp(kb) {
                    std::cmp::Ordering::Equal => {
                        return Some(EntryRef::BinTagged(&self.blocks[v_start..p]));
                    }
                    std::cmp::Ordering::Greater => return None,
                    std::cmp::Ordering::Less => {}
                }
            }
        }
        None
    }

    fn get(&self, key: &str) -> Option<EntryRef<'a>> {
        if let Some(v) = self.get_exact(key) {
            return Some(v);
        }
        if char_len(key) < 2 {
            return None;
        }
        let lower = py::lower(key);
        if key == lower {
            let cap = py::capitalize(key);
            if key != cap {
                return self.get_exact(&cap);
            }
        } else if key == py::capitalize(&lower) {
            return self.get_exact(&lower);
        }
        None
    }
}

enum Dictionary {
    Owned(HashMap<String, Entry>),
    Static(FrontDict<'static>),
}

impl Dictionary {
    fn get(&self, key: &str) -> Option<EntryRef<'_>> {
        match self {
            Dictionary::Owned(map) => map.get(key).map(|e| match e {
                Entry::Plain(s) => EntryRef::Plain(s),
                Entry::Tagged(m) => EntryRef::Tagged(m),
            }),
            Dictionary::Static(front) => front.get(key),
        }
    }
    fn contains_key(&self, key: &str) -> bool {
        self.get(key).is_some()
    }
}

/// misaki's `TokenContext`.
#[derive(Debug, Clone, Copy, Default)]
struct Ctx {
    future_vowel: Option<bool>,
    future_to: bool,
}

/// misaki's `MToken` (the parts that change the phonemes).
#[derive(Debug, Clone)]
struct Tok {
    text: String,
    tag: String,
    whitespace: String,
    phonemes: Option<String>,
    is_head: bool,
    alias: Option<String>,
    stress: Option<f64>,
    currency: Option<String>,
    num_flags: String,
    prespace: bool,
}

impl Tok {
    fn new(text: &str, tag: &str, whitespace: &str) -> Tok {
        Tok {
            text: text.to_string(),
            tag: tag.to_string(),
            whitespace: whitespace.to_string(),
            phonemes: None,
            is_head: true,
            alias: None,
            stress: None,
            currency: None,
            num_flags: String::new(),
            prespace: false,
        }
    }
}

/// `merge_tokens`.
fn merge_tokens(tokens: &[Tok], unk: Option<&str>) -> Res<Tok> {
    let mut stresses: Vec<f64> = Vec::new();
    for tk in tokens {
        if let Some(s) = tk.stress
            && !stresses.contains(&s)
        {
            stresses.push(s);
        }
    }
    let currencies: BTreeSet<&str> =
        tokens.iter().filter_map(|tk| tk.currency.as_deref()).collect();
    let phonemes = match unk {
        None => None,
        Some(unk) => {
            let mut ps = String::new();
            for tk in tokens {
                if tk.prespace
                    && !ps.is_empty()
                    && !last_char(&ps).is_some_and(py::char_is_space)
                    && tk.phonemes.as_deref().is_some_and(|p| !p.is_empty())
                {
                    ps.push(' ');
                }
                ps.push_str(tk.phonemes.as_deref().unwrap_or(unk));
            }
            Some(ps)
        }
    };
    let mut text = String::new();
    for tk in &tokens[..tokens.len() - 1] {
        text.push_str(&tk.text);
        text.push_str(&tk.whitespace);
    }
    let last = &tokens[tokens.len() - 1];
    text.push_str(&last.text);
    let weight = |tk: &Tok| -> usize {
        tk.text
            .chars()
            .map(|c| {
                let mut buf = [0u8; 4];
                if py::lower(c.encode_utf8(&mut buf)) == c.to_string() { 1 } else { 2 }
            })
            .sum()
    };
    let mut best = &tokens[0];
    let mut best_weight = weight(best);
    for tk in &tokens[1..] {
        let w = weight(tk);
        if w > best_weight {
            best = tk;
            best_weight = w;
        }
    }
    let mut flags: BTreeSet<char> = BTreeSet::new();
    for tk in tokens {
        flags.extend(tk.num_flags.chars());
    }
    Ok(Tok {
        text,
        tag: best.tag.clone(),
        whitespace: last.whitespace.clone(),
        phonemes,
        is_head: tokens[0].is_head,
        alias: None,
        stress: if stresses.len() == 1 { Some(stresses[0]) } else { None },
        currency: currencies.iter().next_back().map(|s| s.to_string()),
        num_flags: flags.into_iter().collect(),
        prespace: tokens[0].prespace,
    })
}

/// misaki's `Lexicon` (British).
pub struct Lexicon {
    golds: Dictionary,
    silvers: Dictionary,
}

fn parse_dictionary(json: &str) -> Result<HashMap<String, Entry>, String> {
    let value: Value = serde_json::from_str(json).map_err(|e| format!("dictionary: {e}"))?;
    let object = value.as_object().ok_or("dictionary: not an object")?;
    let mut d = HashMap::with_capacity(object.len());
    for (key, value) in object {
        let entry = match value {
            Value::String(s) => Entry::Plain(s.clone()),
            Value::Object(tags) => {
                let mut map = HashMap::new();
                for (tag, ps) in tags {
                    map.insert(tag.clone(), ps.as_str().map(str::to_string));
                }
                if !map.contains_key("DEFAULT") {
                    return Err(format!("dictionary: `{key}` has no DEFAULT"));
                }
                Entry::Tagged(map)
            }
            _ => return Err(format!("dictionary: `{key}` is not text or an object")),
        };
        d.insert(key.clone(), entry);
    }
    Ok(grow_dictionary(d))
}

/// `Lexicon.grow_dictionary`: each lower case word also in capitals, and the other way round.
fn grow_dictionary(d: HashMap<String, Entry>) -> HashMap<String, Entry> {
    let mut grown = HashMap::with_capacity(d.len() * 2);
    for (k, v) in &d {
        if char_len(k) < 2 {
            continue;
        }
        let lower = py::lower(k);
        if *k == lower {
            let cap = py::capitalize(k);
            if *k != cap {
                grown.insert(cap, v.clone());
            }
        } else if *k == py::capitalize(&lower) {
            grown.insert(lower, v.clone());
        }
    }
    grown.extend(d);
    grown
}

fn parent_tag(tag: Option<&str>) -> Option<String> {
    let tag = tag?;
    Some(
        if tag.starts_with("VB") {
            "VERB"
        } else if tag.starts_with("NN") {
            "NOUN"
        } else if tag.starts_with("ADV") || tag.starts_with("RB") {
            "ADV"
        } else if tag.starts_with("ADJ") || tag.starts_with("JJ") {
            "ADJ"
        } else {
            tag
        }
        .to_string(),
    )
}

type Found = Option<String>;

impl Lexicon {
    /// The lexicon from misaki's `gb_gold.json` and `gb_silver.json`.
    pub fn new(gold: &str, silver: &str) -> Result<Lexicon, String> {
        Ok(Lexicon {
            golds: Dictionary::Owned(parse_dictionary(gold)?),
            silvers: Dictionary::Owned(parse_dictionary(silver)?),
        })
    }

    /// The lexicon from prebuilt front-coded binary tables.
    pub fn from_bin(gold: &'static [u8], silver: &'static [u8]) -> Result<Lexicon, String> {
        Ok(Lexicon {
            golds: Dictionary::Static(FrontDict::from_bytes(gold)?),
            silvers: Dictionary::Static(FrontDict::from_bytes(silver)?),
        })
    }

    fn gold_plain(&self, word: &str) -> String {
        match self.golds.get(word) {
            Some(EntryRef::Plain(s)) => s.to_string(),
            _ => String::new(),
        }
    }

    fn get_nnp(&self, word: &str) -> Res<Found> {
        let mut ps = String::new();
        for c in word.chars().filter(|&c| py::char_is_alpha(c)) {
            let mut buf = [0u8; 4];
            match self.golds.get(&py::upper(c.encode_utf8(&mut buf))) {
                Some(EntryRef::Plain(s)) => ps.push_str(s),
                Some(EntryRef::Tagged(_) | EntryRef::BinTagged(_)) => {
                    return err("get_NNP: join of a dict");
                }
                None => return Ok(None),
            }
        }
        let ps = apply_stress(Some(ps), Some(0.0))?.unwrap_or_default();
        Ok(Some(match ps.rfind(SECONDARY) {
            Some(at) => format!("{}{}{}", &ps[..at], PRIMARY, &ps[at + SECONDARY.len_utf8()..]),
            None => ps,
        }))
    }

    fn get_special_case(
        &self,
        word: &str,
        tag: &str,
        stress: Option<f64>,
        ctx: Ctx,
    ) -> Res<Option<Found>> {
        // Some(x): a special case, with its phonemes x. None: not a special case.
        if tag == "ADD" && (word == "." || word == "/") {
            let name = if word == "." { "dot" } else { "slash" };
            return Ok(Some(self.lookup(name, None, Some(-0.5), Some(ctx))?));
        }
        if let Some(name) = symbol_word(word) {
            return Ok(Some(self.lookup(name, None, None, Some(ctx))?));
        }
        let stripped = word.trim_matches('.');
        if stripped.contains('.') && py::is_alpha(&word.replace('.', "")) {
            let longest = word.split('.').map(char_len).max().unwrap_or(0);
            if longest < 3 {
                return Ok(Some(self.get_nnp(word)?));
            }
        }
        if word == "a" || word == "A" {
            return Ok(Some(Some(if tag == "DT" { "ɐ".into() } else { "ˈA".into() })));
        }
        if word == "am" || word == "Am" || word == "AM" {
            if tag.starts_with("NN") {
                return Ok(Some(self.get_nnp(word)?));
            } else if ctx.future_vowel.is_none()
                || word != "am"
                || stress.is_some_and(|s| s != 0.0 && s > 0.0)
            {
                return Ok(Some(Some(self.gold_plain("am"))));
            }
            return Ok(Some(Some("ɐm".into())));
        }
        if word == "an" || word == "An" || word == "AN" {
            if word == "AN" && tag.starts_with("NN") {
                return Ok(Some(self.get_nnp(word)?));
            }
            return Ok(Some(Some("ɐn".into())));
        }
        if word == "I" && tag == "PRP" {
            return Ok(Some(Some(format!("{SECONDARY}I"))));
        }
        if (word == "by" || word == "By" || word == "BY")
            && parent_tag(Some(tag)).as_deref() == Some("ADV")
        {
            return Ok(Some(Some("bˈI".into())));
        }
        if word == "to" || word == "To" || (word == "TO" && (tag == "TO" || tag == "IN")) {
            return Ok(Some(Some(match ctx.future_vowel {
                None => self.gold_plain("to"),
                Some(false) => "tə".into(),
                Some(true) => "tʊ".into(),
            })));
        }
        if word == "in" || word == "In" || (word == "IN" && tag != "NNP") {
            let stress = if ctx.future_vowel.is_none() || tag != "IN" { "ˈ" } else { "" };
            return Ok(Some(Some(format!("{stress}ɪn"))));
        }
        if word == "the" || word == "The" || (word == "THE" && tag == "DT") {
            return Ok(Some(Some(if ctx.future_vowel == Some(true) {
                "ði".into()
            } else {
                "ðə".into()
            })));
        }
        if tag == "IN" && is_vs(word) {
            return Ok(Some(self.lookup("versus", None, None, Some(ctx))?));
        }
        if word == "used" || word == "Used" || word == "USED" {
            let key =
                if (tag == "VBD" || tag == "JJ") && ctx.future_to { "VBD" } else { "DEFAULT" };
            if let Some(entry @ (EntryRef::Tagged(_) | EntryRef::BinTagged(_))) =
                self.golds.get("used")
            {
                return Ok(Some(entry.tag(key).flatten().map(str::to_string)));
            }
        }
        Ok(None)
    }

    fn is_known(&self, word: &str) -> bool {
        if self.golds.contains_key(word)
            || symbol_word(word).is_some()
            || self.silvers.contains_key(word)
        {
            return true;
        }
        if !py::is_alpha(word)
            || !word.chars().all(|c| c == '\'' || c == '-' || c.is_ascii_alphabetic())
        {
            return false;
        }
        if char_len(word) == 1 {
            return true;
        }
        if word == py::upper(word) && self.golds.contains_key(&py::lower(word)) {
            return true;
        }
        let rest = tail(word, 1);
        rest == py::upper(rest)
    }

    fn lookup(
        &self,
        word: &str,
        tag: Option<&str>,
        stress: Option<f64>,
        ctx: Option<Ctx>,
    ) -> Res<Found> {
        let mut word = word.to_string();
        let mut is_nnp = false;
        if word == py::upper(&word) && !self.golds.contains_key(&word) {
            word = py::lower(&word);
            is_nnp = tag == Some("NNP");
        }
        let mut entry = self.golds.get(&word);
        if entry.is_none() && !is_nnp {
            entry = self.silvers.get(&word);
        }
        let ps: Found = match entry {
            None => None,
            Some(EntryRef::Plain(s)) => Some(s.to_string()),
            Some(ref tagged @ (EntryRef::Tagged(_) | EntryRef::BinTagged(_))) => {
                let key: Option<String> =
                    if ctx.is_some_and(|c| c.future_vowel.is_none()) && tagged.has_tag("None") {
                        Some("None".into())
                    } else if tag.is_some_and(|t| tagged.has_tag(t)) {
                        tag.map(str::to_string)
                    } else {
                        parent_tag(tag)
                    };
                match key.as_deref().and_then(|k| tagged.tag(k)) {
                    Some(found) => found.map(str::to_string),
                    None => tagged.tag("DEFAULT").flatten().map(str::to_string),
                }
            }
        };
        if ps.is_none() || (is_nnp && !ps.as_deref().is_some_and(|p| p.contains(PRIMARY))) {
            let nnp = self.get_nnp(&word)?;
            if nnp.is_some() {
                return Ok(nnp);
            }
        }
        apply_stress(ps, stress)
    }

    fn suffix_s(&self, stem: Option<String>) -> Found {
        let stem = stem?;
        let last = last_char(&stem)?;
        Some(if "ptkfθ".contains(last) {
            stem + "s"
        } else if "szʃʒʧʤ".contains(last) {
            stem + "ɪz"
        } else {
            stem + "z"
        })
    }

    fn stem_s(
        &self,
        word: &str,
        tag: Option<&str>,
        stress: Option<f64>,
        ctx: Option<Ctx>,
    ) -> Res<Found> {
        let n = char_len(word);
        if n < 3 || !word.ends_with('s') {
            return Ok(None);
        }
        let stem = if !word.ends_with("ss") && self.is_known(drop_last(word, 1)) {
            drop_last(word, 1).to_string()
        } else if (word.ends_with("'s")
            || (n > 4 && word.ends_with("es") && !word.ends_with("ies")))
            && self.is_known(drop_last(word, 2))
        {
            drop_last(word, 2).to_string()
        } else if n > 4
            && word.ends_with("ies")
            && self.is_known(&format!("{}y", drop_last(word, 3)))
        {
            format!("{}y", drop_last(word, 3))
        } else {
            return Ok(None);
        };
        let _ = tag;
        let stem = self.lookup(&stem, tag, stress, ctx)?;
        Ok(self.suffix_s(stem))
    }

    fn suffix_ed(&self, stem: Option<String>) -> Found {
        let stem = stem?;
        let last = last_char(&stem)?;
        Some(if "pkfθʃsʧ".contains(last) {
            stem + "t"
        } else if last == 'd' {
            stem + "ɪd"
        } else if last != 't' {
            stem + "d"
        } else {
            stem + "ɪd"
        })
    }

    fn stem_ed(
        &self,
        word: &str,
        tag: Option<&str>,
        stress: Option<f64>,
        ctx: Option<Ctx>,
    ) -> Res<Found> {
        let n = char_len(word);
        if n < 4 || !word.ends_with('d') {
            return Ok(None);
        }
        let stem = if !word.ends_with("dd") && self.is_known(drop_last(word, 1)) {
            drop_last(word, 1).to_string()
        } else if n > 4
            && word.ends_with("ed")
            && !word.ends_with("eed")
            && self.is_known(drop_last(word, 2))
        {
            drop_last(word, 2).to_string()
        } else if n > 5 && doubled_ed(word) && self.is_known(drop_last(word, 3)) {
            // aula: `capped`, `dropped`, `planned`. misaki gives these to eSpeak NG.
            drop_last(word, 3).to_string()
        } else if n > 4
            && word.ends_with("ied")
            && self.is_known(&format!("{}y", drop_last(word, 3)))
        {
            // aula: `carried`, `copied`, `applied`. misaki gives these to eSpeak NG.
            format!("{}y", drop_last(word, 3))
        } else {
            return Ok(None);
        };
        let stem = self.lookup(&stem, tag, stress, ctx)?;
        Ok(self.suffix_ed(stem))
    }

    fn suffix_ing(&self, stem: Option<String>) -> Found {
        let stem = stem?;
        let last = last_char(&stem)?;
        if last == 'ə' || last == 'ː' {
            return None;
        }
        Some(stem + "ɪŋ")
    }

    fn stem_ing(
        &self,
        word: &str,
        tag: Option<&str>,
        stress: Option<f64>,
        ctx: Option<Ctx>,
    ) -> Res<Found> {
        let n = char_len(word);
        if n < 5 || !word.ends_with("ing") {
            return Ok(None);
        }
        let base = drop_last(word, 3);
        let stem = if n > 5 && self.is_known(base) {
            base.to_string()
        } else if self.is_known(&format!("{base}e")) {
            format!("{base}e")
        } else if n > 5 && doubled_ing(word) && self.is_known(drop_last(word, 4)) {
            drop_last(word, 4).to_string()
        } else {
            return Ok(None);
        };
        let stem = self.lookup(&stem, tag, stress, ctx)?;
        Ok(self.suffix_ing(stem))
    }

    fn get_word(&self, word: &str, tag: &str, stress: Option<f64>, ctx: Ctx) -> Res<Found> {
        if let Some(found) = self.get_special_case(word, tag, stress, ctx)?
            && found.is_some()
        {
            return Ok(found);
        }
        let mut word = word.to_string();
        let wl = py::lower(&word);
        let n = char_len(&word);
        if n > 1
            && py::is_alpha(&word.replace('\'', ""))
            && word != wl
            && (tag != "NNP" || n > 7)
            && !self.golds.contains_key(&word)
            && !self.silvers.contains_key(&word)
            && (word == py::upper(&word) || tail(&word, 1) == py::lower(tail(&word, 1)))
            && (self.golds.contains_key(&wl)
                || self.silvers.contains_key(&wl)
                || self.stem_s(&wl, Some(tag), stress, Some(ctx))?.is_some()
                || self.stem_ed(&wl, Some(tag), stress, Some(ctx))?.is_some()
                || self.stem_ing(&wl, Some(tag), stress, Some(ctx))?.is_some())
        {
            word = wl;
        }
        if self.is_known(&word) {
            return self.lookup(&word, Some(tag), stress, Some(ctx));
        }
        if word.ends_with("s'") {
            let possessive = format!("{}'s", drop_last(&word, 2));
            if self.is_known(&possessive) {
                return self.lookup(&possessive, Some(tag), stress, Some(ctx));
            }
        }
        if word.ends_with('\'') && self.is_known(drop_last(&word, 1)) {
            return self.lookup(drop_last(&word, 1), Some(tag), stress, Some(ctx));
        }
        if let Some(ps) = self.stem_s(&word, Some(tag), stress, Some(ctx))? {
            return Ok(Some(ps));
        }
        if let Some(ps) = self.stem_ed(&word, Some(tag), stress, Some(ctx))? {
            return Ok(Some(ps));
        }
        let ing_stress = Some(stress.unwrap_or(0.5));
        if let Some(ps) = self.stem_ing(&word, Some(tag), ing_stress, Some(ctx))? {
            return Ok(Some(ps));
        }
        Ok(None)
    }

    fn get_number(
        &self,
        word: &str,
        currency: Option<&str>,
        is_head: bool,
        num_flags: &str,
    ) -> Res<Found> {
        // suffix = re.search(r"[a-z']+$", word)
        let suffix_start = word
            .char_indices()
            .rev()
            .take_while(|&(_, c)| c.is_ascii_lowercase() || c == '\'')
            .last()
            .map(|(at, _)| at);
        let suffix: Option<&str> = suffix_start.map(|at| &word[at..]);
        let mut word: &str = match suffix_start {
            Some(at) => &word[..at],
            None => word,
        };
        let mut result: Vec<Found> = Vec::new();
        if word.starts_with('-') {
            result.push(self.lookup("minus", None, None, None)?);
            word = &word[1..];
        }
        let extend = |result: &mut Vec<Found>, num: &str, first: bool, escape: bool| -> Res<()> {
            let words = if escape { num.to_string() } else { cardinal(num)? };
            let splits = split_non_letters(&words);
            let count = splits.len();
            for (i, w) in splits.iter().enumerate() {
                if w != "and" || num_flags.contains('&') {
                    if first && i == 0 && count > 1 && w == "one" && num_flags.contains('a') {
                        result.push(Some("ə".into()));
                    } else {
                        let stress = if w == "point" { Some(-2.0) } else { None };
                        result.push(self.lookup(w, None, stress, None)?);
                    }
                } else if w == "and" && num_flags.contains('n') && !result.is_empty() {
                    let last = result.pop().unwrap_or_default();
                    match last {
                        Some(p) => result.push(Some(p + "ən")),
                        None => return err("get_number: None + str"),
                    }
                }
            }
            Ok(())
        };
        let is_ordinal = suffix.is_some_and(|s| ORDINALS.contains(&s));
        if is_ascii_digits(word) && is_ordinal {
            let words = numbers::ordinal(&int_digits(word)?).ok_or(Error("num2words".into()))?;
            extend(&mut result, &words, true, true)?;
        } else if result.is_empty()
            && char_len(word) == 4
            && currency.and_then(currency_units).is_none()
            && is_ascii_digits(word)
        {
            let words = numbers::year(&int_digits(word)?).ok_or(Error("num2words".into()))?;
            extend(&mut result, &words, true, true)?;
        } else if !is_head && !word.contains('.') {
            let num = word.replace(',', "");
            let chars: Vec<char> = num.chars().collect();
            if chars.is_empty() {
                return err("get_number: num[0] of an empty string");
            }
            if chars[0] == '0' || chars.len() > 3 {
                for c in &chars {
                    extend(&mut result, &c.to_string(), false, false)?;
                }
            } else if chars.len() == 3 && !num.ends_with("00") {
                extend(&mut result, &chars[0].to_string(), true, false)?;
                if chars[1] == '0' {
                    result.push(self.lookup("O", None, Some(-2.0), None)?);
                    extend(&mut result, &chars[2].to_string(), false, false)?;
                } else {
                    extend(&mut result, &chars[1..].iter().collect::<String>(), false, false)?;
                }
            } else {
                extend(&mut result, &num, true, false)?;
            }
        } else if word.matches('.').count() > 1 || !is_head {
            let mut first = true;
            let cleaned = word.replace(',', "");
            for num in cleaned.split('.') {
                let chars: Vec<char> = num.chars().collect();
                if chars.is_empty() {
                } else if chars[0] == '0'
                    || (chars.len() != 2 && chars[1..].iter().any(|&c| c != '0'))
                {
                    for c in &chars {
                        extend(&mut result, &c.to_string(), false, false)?;
                    }
                } else {
                    extend(&mut result, num, first, false)?;
                }
                first = false;
            }
        } else if let Some(units) = currency.and_then(currency_units).filter(|_| is_currency(word))
        {
            let cleaned = word.replace(',', "");
            let mut pairs: Vec<(String, &str)> = Vec::new();
            for (num, unit) in cleaned.split('.').zip([units.0, units.1]) {
                let value = if num.is_empty() { "0".to_string() } else { int_digits(num)? };
                let trimmed = value.trim_start_matches('0');
                pairs.push((
                    if trimmed.is_empty() { "0".to_string() } else { trimmed.to_string() },
                    unit,
                ));
            }
            if pairs.len() > 1 {
                if pairs[1].0 == "0" {
                    pairs.truncate(1);
                } else if pairs[0].0 == "0" {
                    pairs.remove(0);
                }
            }
            for (i, (num, unit)) in pairs.iter().enumerate() {
                if i > 0 {
                    result.push(self.lookup("and", None, None, None)?);
                }
                extend(&mut result, num, i == 0, false)?;
                if num != "1" && *unit != "pence" {
                    result.push(self.stem_s(&format!("{unit}s"), None, None, None)?);
                } else {
                    result.push(self.lookup(unit, None, None, None)?);
                }
            }
        } else {
            let words = if is_ascii_digits(word) {
                numbers::cardinal(&int_digits(word)?)
            } else if !word.contains('.') {
                let digits = int_digits(&word.replace(',', ""))?;
                if is_ordinal { numbers::ordinal(&digits) } else { numbers::cardinal(&digits) }
            } else {
                let cleaned = word.replace(',', "");
                if let Some(rest) = cleaned.strip_prefix('.') {
                    let mut parts = vec!["point".to_string()];
                    for c in rest.chars() {
                        parts.push(cardinal(&c.to_string())?);
                    }
                    Some(parts.join(" "))
                } else {
                    numbers::float(&cleaned)
                }
            };
            let words = words.ok_or(Error("num2words".into()))?;
            extend(&mut result, &words, true, true)?;
        }
        if result.is_empty() {
            return Ok(None);
        }
        let mut parts = Vec::with_capacity(result.len());
        for p in result {
            match p {
                Some(p) => parts.push(p),
                None => return err("get_number: join of None"),
            }
        }
        let joined = parts.join(" ");
        Ok(match suffix {
            Some("s") | Some("'s") => self.suffix_s(Some(joined)),
            Some("ed") | Some("'d") => self.suffix_ed(Some(joined)),
            Some("ing") => self.suffix_ing(Some(joined)),
            _ => Some(joined),
        })
    }

    fn append_currency(&self, ps: String, currency: Option<&str>) -> Res<String> {
        let Some(currency) = currency.filter(|c| !c.is_empty()) else { return Ok(ps) };
        let Some(units) = currency_units(currency) else { return Ok(ps) };
        Ok(match self.stem_s(&format!("{}s", units.0), None, None, None)? {
            Some(name) if !name.is_empty() => format!("{ps} {name}"),
            _ => ps,
        })
    }

    fn is_number(word: &str, is_head: bool) -> bool {
        if !word.chars().any(|c| c.is_ascii_digit()) {
            return false;
        }
        let mut word = word;
        for s in ["ing", "'d", "ed", "'s", "st", "nd", "rd", "th", "s"] {
            if let Some(stripped) = word.strip_suffix(s) {
                word = stripped;
                break;
            }
        }
        word.chars().enumerate().all(|(i, c)| {
            c.is_ascii_digit() || c == ',' || c == '.' || (is_head && i == 0 && c == '-')
        })
    }

    /// `Lexicon.__call__`.
    fn call(&self, tk: &Tok, ctx: Ctx) -> Res<Found> {
        let source = tk.alias.as_deref().unwrap_or(&tk.text).replace(['\u{2018}', '\u{2019}'], "'");
        let mut word = String::with_capacity(source.len());
        for c in source.chars() {
            match py::nfkc_ascii(c) {
                Some(n) => word.push_str(n),
                None => word.push(c),
            }
        }
        let word: String = word
            .chars()
            .map(|c| match py::digit_value(c) {
                Some(v) => v.to_string(),
                None => c.to_string(),
            })
            .collect();
        let stress = if word == py::lower(&word) {
            None
        } else if word == py::upper(&word) {
            Some(2.0)
        } else {
            Some(0.5)
        };
        if let Some(ps) = self.get_word(&word, &tk.tag, stress, ctx)? {
            let ps = self.append_currency(ps, tk.currency.as_deref())?;
            return apply_stress(Some(ps), tk.stress);
        }
        if Lexicon::is_number(&word, tk.is_head) {
            let ps = self.get_number(&word, tk.currency.as_deref(), tk.is_head, &tk.num_flags)?;
            return apply_stress(ps, tk.stress);
        }
        Ok(None)
    }
}

fn is_vs(word: &str) -> bool {
    let lower = word.to_ascii_lowercase();
    lower == "vs" || lower == "vs."
}

/// `re.search(r'([bcdgklmnprstvxz])\1ing$|cking$', word)`.
fn doubled_ing(word: &str) -> bool {
    if word.ends_with("cking") {
        return true;
    }
    let Some(stem) = word.strip_suffix("ing") else { return false };
    let mut chars = stem.chars().rev();
    match (chars.next(), chars.next()) {
        (Some(a), Some(b)) => a == b && "bcdgklmnprstvxz".contains(a),
        _ => false,
    }
}

/// A doubled consonant before `ed` (`capped`, `planned`): the same letters as `doubled_ing`.
fn doubled_ed(word: &str) -> bool {
    let Some(stem) = word.strip_suffix("ed") else { return false };
    let mut chars = stem.chars().rev();
    match (chars.next(), chars.next()) {
        (Some(a), Some(b)) => a == b && "bcdgklmnprstvxz".contains(a),
        _ => false,
    }
}

/// `Lexicon.is_currency`.
fn is_currency(word: &str) -> bool {
    if !word.contains('.') {
        return true;
    }
    if word.matches('.').count() > 1 {
        return false;
    }
    let cents = word.split('.').nth(1).unwrap_or("");
    char_len(cents) < 3
}

/// Python's `int(text)` of a digit string, as its digits: at most 4300 digits.
fn int_digits(text: &str) -> Res<String> {
    if text.is_empty() || !text.chars().all(|c| c.is_ascii_digit()) {
        return err("int(): not a number");
    }
    if text.len() > 4300 {
        return err("int(): more than 4300 digits");
    }
    Ok(text.to_string())
}

fn cardinal(num: &str) -> Res<String> {
    numbers::cardinal(&int_digits(num)?).ok_or(Error("num2words: overflow".into()))
}

/// `re.split(r'[^a-z]+', text)`.
fn split_non_letters(text: &str) -> Vec<String> {
    let mut out = vec![String::new()];
    let mut in_gap = false;
    for c in text.chars() {
        if c.is_ascii_lowercase() {
            if in_gap {
                out.push(String::new());
                in_gap = false;
            }
            if let Some(last) = out.last_mut() {
                last.push(c);
            }
        } else {
            in_gap = true;
        }
    }
    if in_gap {
        out.push(String::new());
    }
    out
}

/// A word: one token, or tokens with no space between them.
#[derive(Debug, Clone)]
enum Word {
    One(Tok),
    Many(Vec<Tok>),
}

/// The eSpeak fallback: misaki's `EspeakFallback(british=True)` output for a text, or none yet.
pub trait Fallback {
    /// The phonemes of `text`, or `None` when they are not known yet.
    fn phonemes(&mut self, text: &str) -> Option<String>;
}

/// misaki's `G2P`, with spaCy's tokenizer and tagger.
pub struct G2p {
    lexicon: Lexicon,
    tokenizer: crate::tokenizer::Tokenizer,
    tagger: crate::tagger::Tagger,
    tag_scratch: RefCell<crate::tagger::TaggerScratch>,
    link: &'static Regex,
    subtoken: &'static Regex,
}

/// The markdown-link pattern, compiled once for the process: the pattern is fixed, and every
/// `G2p::new()` would otherwise recompile it per construction.
fn link_regex() -> &'static Regex {
    static LINK: OnceLock<Regex> = OnceLock::new();
    LINK.get_or_init(|| {
        Regex::new(r"\[([^\]]+)\]\(([^\)]*)\)")
            .unwrap_or_else(|e| panic!("aula-voice-g2p: a fixed pattern does not compile: {e}"))
    })
}

/// The subtokens pattern, compiled once for the process (like [`link_regex`]).
fn subtoken_regex() -> &'static Regex {
    static SUBTOKEN: OnceLock<Regex> = OnceLock::new();
    SUBTOKEN.get_or_init(|| {
        Regex::new(concat!(
            r"^['‘’]+|\p{Lu}(?=\p{Lu}\p{Ll})|(?:^-)?(?:\d?[,.]?\d)+|[-_]+|['‘’]{2,}",
            r"|\p{L}*?(?:['‘’]\p{L})*?\p{Ll}(?=\p{Lu})|\p{L}+(?:['‘’]\p{L})*|[^-_\p{L}'‘’\d]|['‘’]+(?:\z|(?=\n\z))"
        ))
        .unwrap_or_else(|e| panic!("aula-voice-g2p: a fixed pattern does not compile: {e}"))
    })
}

/// A link of misaki's markdown syntax, `[text](feature)`, and its feature.
#[derive(Debug, Clone, PartialEq)]
enum Feature {
    Stress(f64),
    Phonemes(String),
    Flags(String),
}

impl G2p {
    /// The G2P from its parts.
    pub fn new(
        lexicon: Lexicon,
        tokenizer: crate::tokenizer::Tokenizer,
        tagger: crate::tagger::Tagger,
    ) -> G2p {
        let tag_scratch = crate::tagger::TaggerScratch::with_limits(
            &tagger,
            crate::tagger::SCRATCH_DOCS,
            crate::tagger::SCRATCH_TOKENS,
        );
        G2p {
            lexicon,
            tokenizer,
            tagger,
            tag_scratch: RefCell::new(tag_scratch),
            link: link_regex(),
            subtoken: subtoken_regex(),
        }
    }

    fn preprocess(&self, text: &str) -> Res<(String, Vec<String>, BTreeMap<usize, Feature>)> {
        let text = text.trim_start_matches(py::char_is_space);
        let mut result = String::new();
        let mut tokens: Vec<String> = Vec::new();
        let mut features = BTreeMap::new();
        let mut last_end = 0;
        for m in self.link.captures_iter(text) {
            let m = m.map_err(|e| Error(e.to_string()))?;
            let (Some(all), Some(label), Some(f)) = (m.get(0), m.get(1), m.get(2)) else {
                continue;
            };
            let before = &text[last_end..all.start()];
            result.push_str(before);
            tokens.extend(
                before.split(py::char_is_space).filter(|s| !s.is_empty()).map(str::to_string),
            );
            let f = f.as_str();
            let unsigned = f.strip_prefix(['-', '+']).unwrap_or(f);
            let feature = if is_ascii_digits(unsigned) {
                if unsigned.len() > 4300 {
                    return err("int(): more than 4300 digits");
                }
                let value: f64 = unsigned.parse().unwrap_or(f64::INFINITY);
                Some(Feature::Stress(if f.starts_with('-') { -value } else { value }))
            } else if f == "0.5" || f == "+0.5" {
                Some(Feature::Stress(0.5))
            } else if f == "-0.5" {
                Some(Feature::Stress(-0.5))
            } else if char_len(f) > 1 && f.starts_with('/') && f.ends_with('/') {
                Some(Feature::Phonemes(format!("/{}", f[1..].trim_end_matches('/'))))
            } else if char_len(f) > 1 && f.starts_with('#') && f.ends_with('#') {
                Some(Feature::Flags(format!("#{}", f[1..].trim_end_matches('#'))))
            } else {
                None
            };
            if let Some(feature) = feature {
                features.insert(tokens.len(), feature);
            }
            result.push_str(label.as_str());
            tokens.push(label.as_str().to_string());
            last_end = all.end();
        }
        if last_end < text.len() {
            let rest = &text[last_end..];
            result.push_str(rest);
            tokens.extend(
                rest.split(py::char_is_space).filter(|s| !s.is_empty()).map(str::to_string),
            );
        }
        Ok((result, tokens, features))
    }

    /// The number of tagger tokens of `text`: the tokens that [`G2p::call`] gives to the
    /// tagger. A text of more than [`crate::tagger::SCRATCH_TOKENS`] is an error.
    pub fn token_count(&self, text: &str) -> Res<usize> {
        let (text, _, _) = self.preprocess(text)?;
        Ok(self.tokenizer.tokenize(&text).len())
    }

    /// The tagger's tokens of each word of `words` (the text and the tag of each token, in order),
    /// the words tagged as one text with one space between them. A word is split as spaCy splits
    /// the run of a text with no space, so each token belongs to one word.
    pub fn word_tags(&self, words: &[&str]) -> Res<Vec<Vec<(String, &'static str)>>> {
        let mut spacy = Vec::new();
        let mut owner = Vec::new();
        for (i, word) in words.iter().enumerate() {
            let mut tokens = self.tokenizer.tokenize(word);
            if let Some(last) = tokens.last_mut() {
                last.whitespace = i + 1 < words.len();
            }
            owner.extend(std::iter::repeat_n(i, tokens.len()));
            spacy.extend(tokens);
        }
        fits_tagger(spacy.len())?;
        let inputs: Vec<crate::tagger::TagInput> = spacy
            .iter()
            .map(|t| crate::tagger::TagInput {
                text: &t.text,
                norm: &t.norm,
                whitespace: t.whitespace,
            })
            .collect();
        let tags = {
            let mut scratch = self.tag_scratch.borrow_mut();
            self.tagger.tag(&inputs, &mut scratch).to_vec()
        };
        let mut out = vec![Vec::new(); words.len()];
        for ((token, tag), i) in spacy.into_iter().zip(tags).zip(owner) {
            out[i].push((token.text, tag));
        }
        Ok(out)
    }

    fn tokenize(
        &self,
        text: &str,
        words: &[String],
        features: &BTreeMap<usize, Feature>,
    ) -> Res<Vec<Tok>> {
        let spacy = self.tokenizer.tokenize(text);
        fits_tagger(spacy.len())?;
        let inputs: Vec<crate::tagger::TagInput> = spacy
            .iter()
            .map(|t| crate::tagger::TagInput {
                text: &t.text,
                norm: &t.norm,
                whitespace: t.whitespace,
            })
            .collect();
        let tags = {
            let mut scratch = self.tag_scratch.borrow_mut();
            self.tagger.tag(&inputs, &mut scratch).to_vec()
        };
        self.tokens_from_spacy(&spacy, &tags, words, features)
    }

    /// Build misaki tokens from spaCy tokens and their tags (from a lone `tag` or a batch).
    fn tokens_from_spacy(
        &self,
        spacy: &[crate::tokenizer::Token],
        tags: &[&'static str],
        words: &[String],
        features: &BTreeMap<usize, Feature>,
    ) -> Res<Vec<Tok>> {
        debug_assert_eq!(spacy.len(), tags.len());
        let mut tokens: Vec<Tok> = spacy
            .iter()
            .zip(tags.iter())
            .map(|(t, tag)| Tok::new(&t.text, tag, if t.whitespace { " " } else { "" }))
            .collect();
        if features.is_empty() {
            return Ok(tokens);
        }
        let texts: Vec<String> = tokens.iter().map(|t| t.text.clone()).collect();
        let y2x = alignment_y2x(words, &texts)?;
        for (&k, v) in features {
            let hits: Vec<usize> =
                y2x.iter().enumerate().filter(|&(_, &x)| x == k).map(|(j, _)| j).collect();
            for (i, &j) in hits.iter().enumerate() {
                if j >= tokens.len() {
                    continue;
                }
                match v {
                    Feature::Stress(s) => tokens[j].stress = Some(*s),
                    Feature::Phonemes(p) => {
                        tokens[j].is_head = i == 0;
                        tokens[j].phonemes = Some(if i == 0 {
                            p.trim_start_matches('/').to_string()
                        } else {
                            String::new()
                        });
                    }
                    Feature::Flags(f) => {
                        tokens[j].num_flags = f.trim_start_matches('#').to_string()
                    }
                }
            }
        }
        Ok(tokens)
    }

    fn fold_left(tokens: Vec<Tok>) -> Res<Vec<Tok>> {
        let mut result: Vec<Tok> = Vec::new();
        for tk in tokens {
            let tk = match result.pop() {
                Some(previous) if !tk.is_head => merge_tokens(&[previous, tk], Some(""))?,
                Some(previous) => {
                    result.push(previous);
                    tk
                }
                None => tk,
            };
            result.push(tk);
        }
        Ok(result)
    }

    fn subtokenize(&self, word: &str) -> Res<Vec<String>> {
        let mut out = Vec::new();
        for m in self.subtoken.find_iter(word) {
            out.push(m.map_err(|e| Error(e.to_string()))?.as_str().to_string());
        }
        Ok(out)
    }

    fn retokenize(&self, tokens: &[Tok]) -> Res<Vec<Word>> {
        let mut words: Vec<Word> = Vec::new();
        let mut currency: Option<String> = None;
        for (i, token) in tokens.iter().enumerate() {
            let mut tks: Vec<Tok> = if token.alias.is_none() && token.phonemes.is_none() {
                self.subtokenize(&token.text)?
                    .into_iter()
                    .map(|t| Tok {
                        text: t,
                        whitespace: String::new(),
                        is_head: true,
                        alias: None,
                        stress: token.stress,
                        currency: None,
                        num_flags: token.num_flags.clone(),
                        prespace: false,
                        ..token.clone()
                    })
                    .collect()
            } else {
                vec![token.clone()]
            };
            let Some(last) = tks.last_mut() else { return err("retokenize: no subtokens") };
            last.whitespace = token.whitespace.clone();
            let count = tks.len();
            for j in 0..count {
                let next_first = tks.get(j + 1).and_then(|t| t.text.chars().next());
                let prev_last = if j > 0 { last_char(&tks[j - 1].text) } else { None };
                let tk = &mut tks[j];
                if tk.alias.is_some() || tk.phonemes.is_some() {
                } else if tk.tag == "$" && CURRENCY_SIGNS.contains(&tk.text.as_str()) {
                    currency = Some(tk.text.clone());
                    tk.phonemes = Some(String::new());
                } else if tk.tag == ":" && (tk.text == "-" || tk.text == "–") {
                    tk.phonemes = Some("—".into());
                } else if PUNCT_TAGS.contains(&tk.tag.as_str()) && !all_ascii_letters(&tk.text)? {
                    tk.phonemes = Some(match tk.tag.as_str() {
                        "-LRB-" => "(".into(),
                        "-RRB-" => ")".into(),
                        "``" => "“".into(),
                        "\"\"" | "''" => "”".into(),
                        _ => tk.text.chars().filter(|&c| PUNCTS.contains(c)).collect(),
                    });
                } else if currency.is_some() {
                    if tk.tag != "CD" {
                        currency = None;
                    } else if j + 1 == count && (i + 1 == tokens.len() || tokens[i + 1].tag != "CD")
                    {
                        tk.currency = currency.clone();
                    }
                } else if 0 < j
                    && j + 1 < count
                    && tk.text == "2"
                    && let (Some(a), Some(b)) = (prev_last, next_first)
                    && py::is_alpha(&format!("{a}{b}"))
                {
                    tk.alias = Some("to".into());
                }
                let tk = tks[j].clone();
                if tk.alias.is_some() || tk.phonemes.is_some() {
                    words.push(Word::One(tk));
                } else if let Some(Word::Many(list)) = words.last_mut()
                    && list.last().is_some_and(|t| t.whitespace.is_empty())
                {
                    let mut tk = tk;
                    tk.is_head = false;
                    list.push(tk);
                } else if !tk.whitespace.is_empty() {
                    words.push(Word::One(tk));
                } else {
                    words.push(Word::Many(vec![tk]));
                }
            }
        }
        Ok(words
            .into_iter()
            .map(|w| match w {
                Word::Many(mut list) if list.len() == 1 => Word::One(list.remove(0)),
                w => w,
            })
            .collect())
    }

    fn token_context(ctx: Ctx, ps: Option<&str>, token: &Tok) -> Ctx {
        let mut vowel = ctx.future_vowel;
        if let Some(ps) = ps.filter(|p| !p.is_empty()) {
            for c in ps.chars() {
                if VOWELS.contains(c) || CONSONANTS.contains(c) || NON_QUOTE_PUNCTS.contains(c) {
                    vowel =
                        if NON_QUOTE_PUNCTS.contains(c) { None } else { Some(VOWELS.contains(c)) };
                    break;
                }
            }
        }
        let future_to = token.text == "to"
            || token.text == "To"
            || (token.text == "TO" && (token.tag == "TO" || token.tag == "IN"));
        Ctx { future_vowel: vowel, future_to }
    }

    fn resolve_tokens(tokens: &mut [Tok]) -> Res<()> {
        let mut text = String::new();
        for tk in &tokens[..tokens.len() - 1] {
            text.push_str(&tk.text);
            text.push_str(&tk.whitespace);
        }
        text.push_str(&tokens[tokens.len() - 1].text);
        let mut kinds = BTreeSet::new();
        for c in text.chars().filter(|&c| !SUBTOKEN_JUNKS.contains(c)) {
            kinds.insert(if py::char_is_alpha(c) {
                0
            } else if c.is_ascii_digit() {
                1
            } else {
                2
            });
        }
        let prespace = text.contains(' ') || text.contains('/') || kinds.len() > 1;
        let n = tokens.len();
        for (i, tk) in tokens.iter_mut().enumerate() {
            if tk.phonemes.is_none() {
                if i == n - 1
                    && char_len(&tk.text) == 1
                    && NON_QUOTE_PUNCTS.contains(tk.text.as_str())
                {
                    tk.phonemes = Some(tk.text.clone());
                } else if tk.text.chars().all(|c| SUBTOKEN_JUNKS.contains(c)) {
                    tk.phonemes = Some(String::new());
                }
            } else if i > 0 {
                tk.prespace = prespace;
            }
        }
        if prespace {
            return Ok(());
        }
        let mut indices: Vec<(bool, usize, usize)> = tokens
            .iter()
            .enumerate()
            .filter_map(|(i, tk)| {
                let p = tk.phonemes.as_deref().filter(|p| !p.is_empty())?;
                Some((p.contains(PRIMARY), stress_weight(p), i))
            })
            .collect();
        if indices.len() == 2 && char_len(&tokens[indices[0].2].text) == 1 {
            let i = indices[1].2;
            tokens[i].phonemes = apply_stress(tokens[i].phonemes.take(), Some(-0.5))?;
            return Ok(());
        }
        let primaries = indices.iter().filter(|x| x.0).count();
        if indices.len() < 2 || primaries <= indices.len().div_ceil(2) {
            return Ok(());
        }
        indices.sort();
        let half = indices.len() / 2;
        for &(_, _, i) in &indices[..half] {
            tokens[i].phonemes = apply_stress(tokens[i].phonemes.take(), Some(-0.5))?;
        }
        Ok(())
    }

    /// misaki's `G2P.__call__(text)`: the phonemes of `text`. The fallback is asked for the
    /// words that the lexicon cannot read; when it has no answer for one, its phonemes are
    /// empty, and the caller gives them and calls again ([`crate::G2p::phonemize`] does this).
    pub fn call(&self, text: &str, fallback: &mut dyn Fallback) -> Res<String> {
        let (text, words_of_text, features) = self.preprocess(text)?;
        let tokens = self.tokenize(&text, &words_of_text, &features)?;
        self.phonemes_from_tokens(tokens, fallback)
    }

    /// Phonemes of many independent texts. The tagger runs one batched matrix product across
    /// each group of texts that fits its work space. Lexicon and eSpeak steps stay per text. Each result equals `call` of that
    /// text alone.
    pub fn call_many(&self, texts: &[&str], fallback: &mut dyn Fallback) -> Res<Vec<String>> {
        if texts.is_empty() {
            return Ok(Vec::new());
        }
        // Own the spaCy tokens so TagInput can borrow them for the batch.
        let mut prepared: Vec<(
            String,
            Vec<String>,
            BTreeMap<usize, Feature>,
            Vec<crate::tokenizer::Token>,
        )> = Vec::with_capacity(texts.len());
        for text in texts {
            let (text, words_of_text, features) = self.preprocess(text)?;
            let spacy = self.tokenizer.tokenize(&text);
            fits_tagger(spacy.len())?;
            prepared.push((text, words_of_text, features, spacy));
        }
        let mut all_tags: Vec<Vec<&'static str>> = Vec::with_capacity(texts.len());
        {
            let inputs: Vec<Vec<crate::tagger::TagInput>> = prepared
                .iter()
                .map(|(_, _, _, spacy)| {
                    spacy
                        .iter()
                        .map(|t| crate::tagger::TagInput {
                            text: &t.text,
                            norm: &t.norm,
                            whitespace: t.whitespace,
                        })
                        .collect()
                })
                .collect();
            let refs: Vec<&[crate::tagger::TagInput]> =
                inputs.iter().map(|d| d.as_slice()).collect();
            let mut scratch = self.tag_scratch.borrow_mut();
            // One batch holds at most SCRATCH_DOCS texts and SCRATCH_TOKENS tokens. Each text
            // fits alone (`fits_tagger`), so each batch has at least one text.
            let mut first = 0;
            while first < refs.len() {
                let (mut end, mut tokens) = (first, 0);
                while end < refs.len()
                    && end - first < crate::tagger::SCRATCH_DOCS
                    && tokens + refs[end].len() <= crate::tagger::SCRATCH_TOKENS
                {
                    tokens += refs[end].len();
                    end += 1;
                }
                let docs = self.tagger.tag_documents(&refs[first..end], &mut scratch);
                all_tags.extend((0..docs.len()).map(|i| docs.get(i).to_vec()));
                first = end;
            }
        }
        let mut out = Vec::with_capacity(texts.len());
        for ((_, words_of_text, features, spacy), tags) in prepared.into_iter().zip(all_tags) {
            let tokens = self.tokens_from_spacy(&spacy, &tags, &words_of_text, &features)?;
            out.push(self.phonemes_from_tokens(tokens, fallback)?);
        }
        Ok(out)
    }

    fn phonemes_from_tokens(&self, tokens: Vec<Tok>, fallback: &mut dyn Fallback) -> Res<String> {
        let tokens = G2p::fold_left(tokens)?;
        let mut words = self.retokenize(&tokens)?;
        let mut ctx = Ctx::default();
        for w in words.iter_mut().rev() {
            match w {
                Word::One(w) => {
                    if w.phonemes.is_none() {
                        w.phonemes = self.lexicon.call(w, ctx)?;
                    }
                    if w.phonemes.is_none() {
                        w.phonemes = Some(fallback.phonemes(&w.text).unwrap_or_default());
                    }
                    ctx = G2p::token_context(ctx, w.phonemes.as_deref(), w);
                }
                Word::Many(w) => {
                    let (mut left, mut right) = (0, w.len());
                    let mut should_fallback = false;
                    while left < right {
                        let busy = w[left..right]
                            .iter()
                            .any(|t| t.alias.is_some() || t.phonemes.is_some());
                        let merged =
                            if busy { None } else { Some(merge_tokens(&w[left..right], None)?) };
                        let ps = match &merged {
                            None => None,
                            Some(tk) => self.lexicon.call(tk, ctx)?,
                        };
                        if let (Some(ps), Some(tk)) = (ps, merged) {
                            ctx = G2p::token_context(ctx, Some(&ps), &tk);
                            w[left].phonemes = Some(ps);
                            for x in &mut w[left + 1..right] {
                                x.phonemes = Some(String::new());
                            }
                            right = left;
                            left = 0;
                        } else if left + 1 < right {
                            left += 1;
                        } else {
                            right -= 1;
                            let tk = &mut w[right];
                            if tk.phonemes.is_none() {
                                if tk.text.chars().all(|c| SUBTOKEN_JUNKS.contains(c)) {
                                    tk.phonemes = Some(String::new());
                                } else {
                                    should_fallback = true;
                                    break;
                                }
                            }
                            left = 0;
                        }
                    }
                    if should_fallback {
                        let tk = merge_tokens(w, None)?;
                        w[0].phonemes = Some(fallback.phonemes(&tk.text).unwrap_or_default());
                        for x in &mut w[1..] {
                            x.phonemes = Some(String::new());
                        }
                    } else {
                        G2p::resolve_tokens(w)?;
                    }
                }
            }
        }
        let mut out = String::new();
        for w in &words {
            let tk = match w {
                Word::One(tk) => tk.clone(),
                Word::Many(list) => merge_tokens(list, Some(""))?,
            };
            let ps = tk.phonemes.unwrap_or_default().replace('ɾ', "T").replace('ʔ', "t");
            out.push_str(&ps);
            out.push_str(&tk.whitespace);
        }
        Ok(out)
    }
}

/// `not all(97 <= ord(c.lower()) <= 122 for c in text)` as Python runs it: `ord` raises on a
/// lower case of more than one character.
fn all_ascii_letters(text: &str) -> Res<bool> {
    for c in text.chars() {
        let mut buf = [0u8; 4];
        let lower = py::lower(c.encode_utf8(&mut buf));
        let mut chars = lower.chars();
        let (Some(l), None) = (chars.next(), chars.next()) else { return err("ord() of a string") };
        if !l.is_ascii_lowercase() {
            return Ok(false);
        }
    }
    Ok(true)
}

/// spaCy's `Alignment.from_strings(a, b).y2x.data`: for each token of `b`, the tokens of `a`
/// it overlaps, flattened.
fn alignment_y2x(a: &[String], b: &[String]) -> Res<Vec<usize>> {
    let lowered = |tokens: &[String]| -> (Vec<usize>, Vec<char>) {
        let mut owner = Vec::new();
        let mut chars = Vec::new();
        for (i, t) in tokens.iter().enumerate() {
            let l = py::lower(t);
            owner.extend(std::iter::repeat_n(i, char_len(&l)));
            chars.extend(l.chars());
        }
        (owner, chars)
    };
    let (owner_a, str_a) = lowered(a);
    let (owner_b, str_b) = lowered(b);
    let squeeze = |s: &[char]| -> String { s.iter().filter(|&&c| !py::char_is_space(c)).collect() };
    // `re.sub(r"\s+", "", ...)`: Python's \s is str.isspace for these strings.
    if squeeze(&str_a) != squeeze(&str_b) {
        return err("alignment: texts differ");
    }
    let (mut ca, mut cb) = (0usize, 0usize);
    let (mut prev_a, mut prev_b): (Option<usize>, Option<usize>) = (None, None);
    let mut b2a: Vec<BTreeSet<usize>> = Vec::new();
    while ca < str_a.len() && cb < str_b.len() {
        let ta = owner_a[ca];
        let tb = owner_b[cb];
        if prev_b != Some(tb) {
            b2a.push(BTreeSet::new());
        }
        let starts_a = ca == 0 || owner_a[ca - 1] < ta;
        let starts_b = cb == 0 || owner_b[cb - 1] < tb;
        if a[ta] == b[tb] && starts_a && starts_b {
            if let Some(set) = b2a.last_mut() {
                set.insert(ta);
            }
            ca += char_len(&a[ta]);
            cb += char_len(&b[tb]);
        } else if str_a[ca] == str_b[cb] {
            if let Some(set) = b2a.last_mut() {
                set.insert(ta);
            }
            ca += 1;
            cb += 1;
        } else if py::char_is_space(str_a[ca]) {
            ca += 1;
        } else if py::char_is_space(str_b[cb]) {
            cb += 1;
        } else {
            return err("alignment: texts differ");
        }
        prev_a = Some(ta);
        prev_b = Some(tb);
    }
    let _ = prev_a;
    Ok(b2a.into_iter().flatten().collect())
}
