//! Prebuilds `gb_gold.bin`, `gb_silver.bin`, `spacy_en.bin`, `spacy_pt.bin`, `spacy_es.bin` and
//! `symbols.bin` into zero-copy binary tables at compile time.

use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::Path;

use fancy_regex::Regex;
use serde_json::Value;

#[allow(dead_code)]
#[path = "src/pyunicode.rs"]
mod pyunicode;

const BLOCK_SIZE: usize = 32;

enum Entry {
    Plain(String),
    Tagged(BTreeMap<String, Option<String>>),
}

fn build_front_dict(json_path: &Path, out_path: &Path) {
    let json = fs::read_to_string(json_path).expect("read dictionary json");
    let value: Value = serde_json::from_str(&json).expect("parse dictionary json");
    let object = value.as_object().expect("dictionary object");

    let mut raw: BTreeMap<String, Entry> = BTreeMap::new();
    for (k, v) in object {
        let entry = match v {
            Value::String(s) => Entry::Plain(s.clone()),
            Value::Object(tags) => {
                let mut m = BTreeMap::new();
                for (tk, tv) in tags {
                    m.insert(tk.clone(), tv.as_str().map(str::to_string));
                }
                assert!(m.contains_key("DEFAULT"), "dictionary `{k}` has no DEFAULT");
                Entry::Tagged(m)
            }
            _ => panic!("unexpected value in dictionary for `{k}`"),
        };
        raw.insert(k.clone(), entry);
    }

    let mut blocks = Vec::new();
    let mut block_offs = Vec::new();
    let entries: Vec<(&String, &Entry)> = raw.iter().collect();
    for chunk in entries.chunks(BLOCK_SIZE) {
        block_offs.push(u32::try_from(blocks.len()).expect("blocks fit in u32"));
        blocks.push(u8::try_from(chunk.len()).expect("block count fits in u8"));
        let mut prev: &[u8] = b"";
        for (i, (k, v)) in chunk.iter().enumerate() {
            let kb = k.as_bytes();
            assert!(kb.len() <= 128, "key `{k}` exceeds 128 bytes");
            let lcp = if i == 0 {
                0
            } else {
                prev.iter().zip(kb).take_while(|(a, b)| a == b).count().min(255)
            };
            let suf = &kb[lcp..];
            blocks.push(u8::try_from(lcp).expect("lcp fits in u8"));
            blocks.push(u8::try_from(suf.len()).expect("suf len fits in u8"));
            blocks.extend_from_slice(suf);
            match v {
                Entry::Plain(s) => {
                    assert!(s.len() < 128, "phonemes exceed 127 bytes for `{k}`");
                    blocks.push(s.len() as u8);
                    blocks.extend_from_slice(s.as_bytes());
                }
                Entry::Tagged(m) => {
                    assert!(m.len() < 128, "tag count exceeds 127 for `{k}`");
                    blocks.push(0x80 | (m.len() as u8));
                    for (tk, tv) in m {
                        blocks.push(u8::try_from(tk.len()).expect("tag len fits in u8"));
                        blocks.extend_from_slice(tk.as_bytes());
                        match tv {
                            None => blocks.push(0),
                            Some(vs) => {
                                assert!(vs.len() < 255, "tag val exceeds 254 bytes");
                                blocks.push((vs.len() + 1) as u8);
                                blocks.extend_from_slice(vs.as_bytes());
                            }
                        }
                    }
                }
            }
            prev = kb;
        }
    }

    let mut out = Vec::with_capacity(4 + block_offs.len() * 4 + blocks.len());
    out.extend_from_slice(&(block_offs.len() as u32).to_le_bytes());
    for o in block_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&blocks);
    fs::write(out_path, out).expect("write binary dictionary");
}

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

fn convert_pattern(pattern: &str, not_space: &str, word: &str) -> String {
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

fn build_spacy_bin(json_path: &Path, out_path: &Path) {
    let json = fs::read_to_string(json_path).expect("read the spaCy json");
    let data: Value = serde_json::from_str(&json).expect("parse the spaCy json");
    let not_space = class_of(pyunicode::char_is_space, 0xFFFF, true);
    let word = class_of(
        |c| {
            c == '_' || pyunicode::char_is_alpha(c) || pyunicode::char_is_digit(c) || c.is_numeric()
        },
        0x10_FFFF,
        false,
    );
    let pre = convert_pattern(data["prefix"].as_str().unwrap(), &not_space, &word);
    let suf = convert_pattern(data["suffix"].as_str().unwrap(), &not_space, &word);
    let inf = convert_pattern(data["infix"].as_str().unwrap(), &not_space, &word);
    let url = convert_pattern(data["url"].as_str().unwrap(), &not_space, &word);
    let faster_heuristics = data["faster_heuristics"].as_bool().unwrap();

    let pre_re = Regex::new(&pre).unwrap();
    let suf_re = Regex::new(&suf).unwrap();
    let inf_re = Regex::new(&inf).unwrap();
    let url_re = Regex::new(&url).unwrap();

    let mut rules: BTreeMap<String, Vec<(String, Option<String>)>> = BTreeMap::new();
    for (k, v) in data["rules"].as_object().unwrap() {
        let toks = v
            .as_array()
            .unwrap()
            .iter()
            .map(|t| (t[0].as_str().unwrap().to_string(), t[1].as_str().map(str::to_string)))
            .collect();
        rules.insert(k.clone(), toks);
    }

    let find_prefix =
        |s: &str| -> usize { pre_re.find(s).ok().flatten().map_or(0, |m| m.end() - m.start()) };
    let find_suffix =
        |s: &str| -> usize { suf_re.find(s).ok().flatten().map_or(0, |m| m.end() - m.start()) };
    let find_infix = |s: &str| -> Vec<(usize, usize)> {
        inf_re.find_iter(s).filter_map(Result::ok).map(|m| (m.start(), m.end())).collect()
    };
    let split_infixes = |string: &str, out: &mut Vec<String>| {
        let is_url = matches!(url_re.find(string), Ok(Some(m)) if m.start() == 0);
        let matches = if is_url { Vec::new() } else { find_infix(string) };
        let mut start = 0;
        for (is, ie) in matches {
            if is == 0 {
                continue;
            }
            if is != start {
                out.push(string[start..is].to_string());
            }
            if is != ie {
                out.push(string[is..ie].to_string());
            }
            start = ie;
        }
        if start < string.len() {
            out.push(string[start..].to_string());
        }
    };
    let tokenize_span_no_special = |span: &str, out: &mut Vec<String>| {
        let mut prefixes: Vec<&str> = Vec::new();
        let mut suffixes: Vec<&str> = Vec::new();
        let mut string = span;
        let mut last_size = usize::MAX;
        while !string.is_empty() && string.len() != last_size {
            last_size = string.len();
            let pre_len = find_prefix(string);
            let minus_pre = if pre_len != 0 { &string[pre_len..] } else { string };
            let suf_len = find_suffix(&string[pre_len..]);
            let minus_suf = if suf_len != 0 { &string[..string.len() - suf_len] } else { string };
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
        for p in &prefixes {
            out.push((*p).to_string());
        }
        if !string.is_empty() {
            split_infixes(string, out);
        }
        for s in suffixes.iter().rev() {
            out.push((*s).to_string());
        }
    };
    let tokenize_affixes_no_special = |text: &str| -> Vec<String> {
        let mut out = Vec::new();
        let Some(first) = text.chars().next() else { return out };
        let mut in_ws = pyunicode::char_is_space(first);
        let mut start = 0;
        for (i, c) in text.char_indices() {
            if pyunicode::char_is_space(c) != in_ws {
                if start < i {
                    tokenize_span_no_special(&text[start..i], &mut out);
                }
                start = if c == ' ' { i + 1 } else { i };
                in_ws = !in_ws;
            }
        }
        if start < text.len() {
            tokenize_span_no_special(&text[start..], &mut out);
        }
        out
    };

    let mut patterns: BTreeMap<String, Vec<Vec<String>>> = BTreeMap::new();
    for text in rules.keys() {
        if !faster_heuristics
            || find_prefix(text) != 0
            || find_suffix(text) != 0
            || !find_infix(text).is_empty()
            || text.contains(' ')
        {
            let pat = tokenize_affixes_no_special(text);
            patterns.entry(pat[0].clone()).or_default().push(pat);
        }
    }

    let mut norms: Vec<(u64, String)> = data["norms"]
        .as_array()
        .unwrap()
        .iter()
        .map(|p| (p[0].as_u64().unwrap(), p[1].as_str().unwrap().to_string()))
        .collect();
    norms.sort_by_key(|x| x.0);
    for w in norms.windows(2) {
        assert_ne!(w[0].0, w[1].0, "duplicate norm hash");
    }

    let mut base_norms: BTreeMap<String, String> = BTreeMap::new();
    for (k, v) in data["base_norms"].as_object().unwrap() {
        base_norms.insert(k.clone(), v.as_str().unwrap().to_string());
    }

    let mut out = Vec::new();
    for s in [&pre, &suf, &inf, &url] {
        out.extend_from_slice(&(s.len() as u32).to_le_bytes());
        out.extend_from_slice(s.as_bytes());
    }

    out.extend_from_slice(&(norms.len() as u32).to_le_bytes());
    for (h, _) in &norms {
        out.extend_from_slice(&h.to_le_bytes());
    }
    let mut norm_arena = Vec::new();
    let mut norm_offs = Vec::with_capacity(norms.len() + 1);
    for (_, s) in &norms {
        norm_offs.push(norm_arena.len() as u32);
        norm_arena.extend_from_slice(s.as_bytes());
    }
    norm_offs.push(norm_arena.len() as u32);
    for o in norm_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&(norm_arena.len() as u32).to_le_bytes());
    out.extend_from_slice(&norm_arena);

    out.extend_from_slice(&(base_norms.len() as u32).to_le_bytes());
    let mut base_buf = Vec::new();
    let mut base_offs = Vec::with_capacity(base_norms.len() + 1);
    for (k, v) in &base_norms {
        base_offs.push(base_buf.len() as u32);
        base_buf.push(u8::try_from(k.len()).unwrap());
        base_buf.extend_from_slice(k.as_bytes());
        base_buf.extend_from_slice(v.as_bytes());
    }
    base_offs.push(base_buf.len() as u32);
    for o in base_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&(base_buf.len() as u32).to_le_bytes());
    out.extend_from_slice(&base_buf);

    out.extend_from_slice(&(rules.len() as u32).to_le_bytes());
    let mut rules_buf = Vec::new();
    let mut rules_offs = Vec::with_capacity(rules.len() + 1);
    for (k, toks) in &rules {
        rules_offs.push(rules_buf.len() as u32);
        rules_buf.push(u8::try_from(k.len()).unwrap());
        rules_buf.extend_from_slice(k.as_bytes());
        rules_buf.push(u8::try_from(toks.len()).unwrap());
        for (orth, norm) in toks {
            rules_buf.push(u8::try_from(orth.len()).unwrap());
            rules_buf.extend_from_slice(orth.as_bytes());
            match norm {
                None => rules_buf.push(0),
                Some(ns) => {
                    rules_buf.push(u8::try_from(ns.len() + 1).unwrap());
                    rules_buf.extend_from_slice(ns.as_bytes());
                }
            }
        }
    }
    rules_offs.push(rules_buf.len() as u32);
    for o in rules_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&(rules_buf.len() as u32).to_le_bytes());
    out.extend_from_slice(&rules_buf);

    out.extend_from_slice(&(patterns.len() as u32).to_le_bytes());
    let mut pat_buf = Vec::new();
    let mut pat_offs = Vec::with_capacity(patterns.len() + 1);
    for (first, pats) in &patterns {
        pat_offs.push(pat_buf.len() as u32);
        pat_buf.push(u8::try_from(first.len()).unwrap());
        pat_buf.extend_from_slice(first.as_bytes());
        pat_buf.push(u8::try_from(pats.len()).unwrap());
        for pat in pats {
            pat_buf.push(u8::try_from(pat.len()).unwrap());
            for tok in pat {
                pat_buf.push(u8::try_from(tok.len()).unwrap());
                pat_buf.extend_from_slice(tok.as_bytes());
            }
        }
    }
    pat_offs.push(pat_buf.len() as u32);
    for o in pat_offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&(pat_buf.len() as u32).to_le_bytes());
    out.extend_from_slice(&pat_buf);

    fs::write(out_path, out).expect("write the spaCy bin");
}

fn build_symbols_bin(txt_path: &Path, out_path: &Path) {
    let txt = fs::read_to_string(txt_path).expect("read symbols.txt");
    let mut entries: BTreeMap<&str, u32> = BTreeMap::new();
    for (i, s) in txt.lines().enumerate() {
        entries.insert(s, u32::try_from(i).expect("symbol index fits in u32"));
    }
    let mut buf = Vec::new();
    let mut offs = Vec::with_capacity(entries.len() + 1);
    for (s, id) in &entries {
        offs.push(buf.len() as u32);
        buf.extend_from_slice(&id.to_le_bytes());
        buf.extend_from_slice(s.as_bytes());
    }
    offs.push(buf.len() as u32);
    let mut out = Vec::with_capacity(4 + offs.len() * 4 + buf.len());
    out.extend_from_slice(&(entries.len() as u32).to_le_bytes());
    for o in offs {
        out.extend_from_slice(&o.to_le_bytes());
    }
    out.extend_from_slice(&buf);
    fs::write(out_path, out).expect("write symbols.bin");
}

fn main() {
    let data_dir = Path::new("data");
    let out_dir = Path::new(&env::var("OUT_DIR").unwrap()).to_path_buf();
    for f in [
        "gb_gold.json",
        "gb_silver.json",
        "spacy_en.json",
        "spacy_pt.json",
        "spacy_es.json",
        "symbols.txt",
    ] {
        println!("cargo:rerun-if-changed=data/{f}");
    }
    println!("cargo:rerun-if-changed=src/pyunicode.rs");
    println!("cargo:rerun-if-changed=src/pyunicode_tables.rs");
    println!("cargo:rerun-if-env-changed=AULA_G2P_DATA_OUT");
    build_front_dict(&data_dir.join("gb_gold.json"), &out_dir.join("gb_gold.bin"));
    build_front_dict(&data_dir.join("gb_silver.json"), &out_dir.join("gb_silver.bin"));
    build_spacy_bin(&data_dir.join("spacy_en.json"), &out_dir.join("spacy_en.bin"));
    build_spacy_bin(&data_dir.join("spacy_pt.json"), &out_dir.join("spacy_pt.bin"));
    build_spacy_bin(&data_dir.join("spacy_es.json"), &out_dir.join("spacy_es.bin"));
    build_symbols_bin(&data_dir.join("symbols.txt"), &out_dir.join("symbols.bin"));
    // The engine build (`packages/aula-engine/scripts/engine-build.ts`) places a copy of the data
    // files in `generated/` for the host to download (#600): the data is not compiled into
    // `aula.core5.wasm` any more. The weights and labels of the Portuguese and Spanish taggers are
    // not copied: the asset host serves them (`packages/aula-voice/src/tagger-files.ts`).
    if let Ok(dir) = env::var("AULA_G2P_DATA_OUT") {
        let dir = Path::new(&dir);
        fs::create_dir_all(dir).expect("create the data download directory");
        for f in [
            "gb_gold.bin",
            "gb_silver.bin",
            "spacy_en.bin",
            "spacy_pt.bin",
            "spacy_es.bin",
            "symbols.bin",
        ] {
            fs::copy(out_dir.join(f), dir.join(f))
                .expect("copy the data to the download directory");
        }
        fs::copy(data_dir.join("tagger.bin"), dir.join("tagger.bin"))
            .expect("copy the data to the download directory");
    }
}
